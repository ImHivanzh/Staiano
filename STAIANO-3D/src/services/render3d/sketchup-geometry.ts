import * as THREE from "three";
import type { SketchupModel } from "@/services/export/sketchup-schema";

export type SketchupExportStats = {
  skippedWireframe: number;
  skippedDecals: number;
  mergedMeshes: number;
};

/** Tag SketchUp (layer) dal nome semantico del gruppo: vedi mappa nomi in B. */
export function sketchupTag(name: string): string {
  const tokens = name.split(/[^a-zA-Z0-9àèéìòù]+/).filter(Boolean);
  const head = tokens[0] ?? "";
  if (["Muro", "Pilastro", "Trave", "FintoPilastro"].includes(head))
    return "Struttura";
  if (head === "Pavimento" || head === "Soglia") return "Pavimenti";
  if (
    ["Controsoffitto", "Soffitto", "Tetto", "Fascia"].includes(head) ||
    tokens.includes("Tetto")
  )
    return "Soffitti";
  if (head === "Canal" || head === "Flessibile")
    return tokens.includes("ripresa") ? "HVAC-Ripresa" : "HVAC-Mandata";
  if (head === "Tubo") return "Idraulica";
  return "Apparecchi";
}

const averageCache = new WeakMap<THREE.Texture, [number, number, number]>();

/** Media RGB pesata per alpha su pixel RGBA: i semitrasparenti contano meno, gli alpha 0 sono esclusi. Null se nessun pixel ha alpha. */
export function weightedAverageRgba(
  data: ArrayLike<number>,
): [number, number, number] | null {
  let r = 0,
    g = 0,
    b = 0,
    a = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const w = data[i + 3];
    if (!w) continue;
    r += data[i] * w;
    g += data[i + 1] * w;
    b += data[i + 2] * w;
    a += w;
  }
  if (!a) return null;
  return [Math.round(r / a), Math.round(g / a), Math.round(b / a)];
}

/**
 * Colore medio sRGB della mappa del materiale (pavimenti con texture), o null
 * se l'immagine non è campionabile (non pronta, tainted, fuori browser):
 * in quel caso l'export torna al solo colore del materiale.
 */
function averageMapColor(
  material: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial,
): [number, number, number] | null {
  const map = material.map;
  if (!map || typeof document === "undefined") return null;
  const cached = averageCache.get(map);
  if (cached) return cached;
  try {
    const image = map.image as
      | { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number }
      | undefined;
    const w = image?.naturalWidth ?? image?.width ?? 0;
    const h = image?.naturalHeight ?? image?.height ?? 0;
    if (!image || w < 1 || h < 1) return null;
    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image as CanvasImageSource, 0, 0, size, size);
    const avg = weightedAverageRgba(
      context.getImageData(0, 0, size, size).data,
    );
    if (!avg) return null;
    averageCache.set(map, avg);
    return avg;
  } catch {
    return null; // canvas tainted (texture cross-origin): fallback al colore
  }
}

/** The same visible geometry, with SketchUp's Z-up axes; values remain in metres. */
export function sketchupMeshes(
  root: THREE.Object3D,
  stats: SketchupExportStats = {
    skippedWireframe: 0,
    skippedDecals: 0,
    mergedMeshes: 0,
  },
  /** Filtro opzionale per export del singolo oggetto: true solo per le mesh
   *  del gruppo sketchupGroup con userData.sketchupId atteso. */
  keep?: (mesh: THREE.Mesh, groupUserData: Record<string, unknown>) => boolean,
): SketchupModel["meshes"] {
  root.updateWorldMatrix(true, true);
  const meshes: SketchupModel["meshes"] = [];
  let coordinates = 0;
  // Vettori riusati: un triangolo non deve allocarne sei.
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    edge1 = new THREE.Vector3(),
    edge2 = new THREE.Vector3();
  root.traverseVisible((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    // Decal con texture (marchi, targhette): piastre inutilizzabili in SKP.
    if (object.userData.skipExport === true) {
      stats.skippedDecals++;
      return;
    }
    const geometry = object.geometry,
      index = geometry.index;
    const groups = Array.isArray(object.material)
      ? geometry.groups
      : [
          {
            start: 0,
            count: index?.count ?? geometry.attributes.position.count,
            materialIndex: 0,
          },
        ];
    const instances =
      object instanceof THREE.InstancedMesh ? object.count : 1;
    for (let instance = 0; instance < instances; instance++) {
      const matrix = object.matrixWorld.clone();
      if (object instanceof THREE.InstancedMesh) {
        const local = new THREE.Matrix4();
        object.getMatrixAt(instance, local);
        matrix.multiply(local);
      }
      for (const group of groups) {
        const material = Array.isArray(object.material)
          ? object.material[group.materialIndex ?? 0]
          : object.material;
        if (!material?.visible || material.opacity === 0) continue;
        if (
          !(material instanceof THREE.MeshStandardMaterial) &&
          !(material instanceof THREE.MeshBasicMaterial)
        )
          continue;
        // Segnaposto wireframe ("Da configurare"): in SKP sarebbero blocchi pieni.
        if (material.wireframe) {
          stats.skippedWireframe++;
          continue;
        }
        const vertices: number[] = [];
        const end = Math.min(
          group.start + group.count,
          index?.count ?? geometry.attributes.position.count,
        );
        for (let i = group.start; i + 2 < end; i += 3) {
          object.getVertexPosition(
            index ? index.getX(i) : i,
            a,
          ).applyMatrix4(matrix);
          object.getVertexPosition(
            index ? index.getX(i + 1) : i + 1,
            b,
          ).applyMatrix4(matrix);
          object.getVertexPosition(
            index ? index.getX(i + 2) : i + 2,
            c,
          ).applyMatrix4(matrix);
          if (
            edge1.subVectors(b, a).cross(edge2.subVectors(c, a)).lengthSq() <
            1e-18
          )
            continue;
          vertices.push(a.x, -a.z, a.y, b.x, -b.z, b.y, c.x, -c.z, c.y);
        }
        if (!vertices.length) continue;
        coordinates += vertices.length;
        if (coordinates > 3000000)
          throw Error(
            "Modello troppo complesso per SKP. Esporta un piano più piccolo.",
          );
        const color = material.color.clone().convertLinearToSRGB();
        const rgb: [number, number, number] = [
          Math.round(color.r * 255),
          Math.round(color.g * 255),
          Math.round(color.b * 255),
        ];
        // La mappa non viaggia in SKP: la sua tinta media sostituisce il bianco.
        const avg = averageMapColor(material);
        if (avg)
          for (let i = 0; i < 3; i++)
            rgb[i] = Math.round((rgb[i] * avg[i]) / 255);
        let parent: THREE.Object3D | null = object,
          device: THREE.Object3D | null = object,
          accessory: THREE.Object3D | null = null;
        while (parent && !parent.name) parent = parent.parent;
        // Accessori (es. valvola/detentore radiatore): gruppo SKP separato
        // <device>_Accessori; keep e tag restano quelli del device.
        while (device && device.userData.sketchupGroup !== true) {
          if (!accessory && device.userData.sketchupAccessory === true)
            accessory = device;
          device = device.parent;
        }
        if (keep && !keep(object, device?.userData ?? {})) continue;
        const baseName =
          device?.name ||
          parent?.name ||
          `Geometria ${meshes.length + 1}`;
        const name = (
          device && accessory ? `${baseName}_Accessori` : baseName
        ).slice(0, 200);
        const hex =
          "#" +
          rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
        const prefix =
          name.split(/[^a-zA-Z0-9àèéìòù]+/).filter(Boolean)[0] ?? "Mesh";
        meshes.push({
          name,
          ...(device
            ? { groupId: accessory ? accessory.uuid : device.uuid }
            : {}),
          materialName: (material.name?.trim() || `${prefix}-${hex}`).slice(
            0,
            120,
          ),
          tag: sketchupTag(name),
          vertices,
          color: [...rgb, Math.round(material.opacity * 255)],
        });
      }
    }
  });
  // Mesh sorgente oltre il cap schema (900.000 coordinate/mesh): spezza ai
  // confini dei triangoli in chunk <=900k, stessa chiave gruppo/materiale.
  const splitMeshes: SketchupModel["meshes"] = [];
  for (const mesh of meshes) {
    if (mesh.vertices.length <= 900000) {
      splitMeshes.push(mesh);
      continue;
    }
    for (let i = 0; i < mesh.vertices.length; i += 900000)
      splitMeshes.push({
        ...mesh,
        vertices: mesh.vertices.slice(i, i + 900000),
      });
  }
  // Registro nome-finale → rgba: il nome desiderato (letterale o derivato)
  // è tenuto solo se libero o già associato alla stessa rgba; altrimenti si
  // genera <base>-<hex8> e, se collide ancora con una rgba diversa (es. un
  // letterale uguale a un nome generato), contatore -2, -3, ... finché
  // univoco. Ordine deterministico = ordine di traversata della scena.
  const materialRgba = new Map<string, string>();
  for (const mesh of splitMeshes) {
    const rgba = mesh.color.join(",");
    const hex8 = mesh.color
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
    let finalName = mesh.materialName as string;
    const taken = materialRgba.get(finalName);
    if (taken !== undefined && taken !== rgba) {
      const base = finalName.slice(0, 102);
      finalName = `${base}-${hex8}`;
      let n = 2;
      while (
        materialRgba.has(finalName) &&
        materialRgba.get(finalName) !== rgba
      )
        finalName = `${base}-${hex8}-${n++}`;
    }
    materialRgba.set(finalName, rgba);
    mesh.materialName = finalName;
  }
  // Consolida le istanze espanse (Parts) e gli start gruppi omogenei: stessa
  // chiave gruppo+colore+materiale → un'unica mesh bridge (niente "parte N").
  // I muri restano con due voci (intonaco/taglio hanno colori diversi).
  const merged: SketchupModel["meshes"] = [];
  const byKey = new Map<string, number>();
  for (const mesh of splitMeshes) {
    const key = mesh.groupId
      ? `${mesh.groupId}|${mesh.color.join(",")}|${mesh.materialName ?? ""}`
      : null;
    const at = key ? byKey.get(key) : undefined;
    if (
      at !== undefined &&
      merged[at].vertices.length + mesh.vertices.length <= 900000
    ) {
      const target = merged[at].vertices;
      for (let i = 0; i < mesh.vertices.length; i++)
        target.push(mesh.vertices[i]);
      stats.mergedMeshes++;
    } else {
      if (key) byKey.set(key, merged.length);
      merged.push(mesh);
    }
  }
  if (merged.length > 10000)
    throw Error(
      "Modello troppo complesso per SKP. Esporta un piano più piccolo.",
    );
  return merged;
}
