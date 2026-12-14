"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Project } from "@/schemas/project";
import { resolveInstalledRadiatorFinish } from "@/domain/catalogs/radiator-finishes";
import { radiatorProductAtVersion } from "@/domain/catalogs/radiators";
import { globalSectionFor } from "@/domain/catalogs/global-sections";
import {
  hasAxialRadiatorConnections,
  radiatorHardwareStubs,
  type RadiatorHardwareStub,
} from "./device-detail";
import { ModelAssetBoundary } from "./ModelAssetBoundary";

/**
 * Valvola termostatizzabile a squadra (materialIndex 0) e detentore (1) come GLB
 * Caleffi 338/342 normalizzati in scripts/blender/valve-caleffi.py: origine sulla
 * faccia di attacco lato radiatore, +X verso l'esterno, uscita verso il basso.
 * Le posizioni restano gli anchor di radiatorHardwareStubs (device-detail.ts):
 * qui si derivano solo faccia/asse dai segmenti stub esistenti.
 */
type Placement = {
  key: string;
  model: "valve" | "lockshield";
  position: [number, number, number];
  rotation: [number, number, number];
  stubs: RadiatorHardwareStub[];
};

function StubGroup({
  stubs,
  materials,
}: {
  stubs: RadiatorHardwareStub[];
  materials: THREE.Material[];
}) {
  return (
    <group>
      {stubs.map((stub, index) => (
        <mesh
          key={index}
          position={[stub.x, stub.y, stub.z]}
          rotation={
            stub.axis === "x"
              ? [0, 0, Math.PI / 2]
              : stub.axis === "z"
                ? [Math.PI / 2, 0, 0]
                : [0, 0, 0]
          }
          material={materials[stub.materialIndex]}
          castShadow={stub.castShadow}
        >
          <cylinderGeometry
            args={[stub.radius, stub.radius, stub.length, stub.segments]}
          />
        </mesh>
      ))}
    </group>
  );
}

function ValveInstance({
  url,
  model,
  position,
  rotation,
  bodyMaterial,
}: {
  url: string;
  model: Placement["model"];
  position: [number, number, number];
  rotation: [number, number, number];
  bodyMaterial: THREE.Material;
}) {
  const gltf = useLoader(GLTFLoader, url);
  const scene = useMemo(() => {
    const clone = gltf.scene.clone(true);
    clone.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const name = (object.material as THREE.Material | undefined)?.name;
        // Decisione operatore: cappuccio/manopola dello stesso colore del corpo
        // valvola (stessa finitura risolta del ruolo, fallback incluso).
        object.material = bodyMaterial;
        object.castShadow = true;
        // Nel GLB valvola lo skirt del cappuccio duplica esattamente 237
        // triangoli del corpo (cilindro r=19,7 mm sull'asse x=30,6 mm,
        // y -17,9..-11,3): allarga il cappuccio di ~0,8 mm attorno al suo asse.
        if (name === "cap" && model === "valve") {
          object.geometry = object.geometry.clone();
          const pos = object.geometry.getAttribute("position");
          for (let i = 0; i < pos.count; i++) {
            pos.setX(i, 0.0306 + (pos.getX(i) - 0.0306) * 1.04);
            pos.setZ(i, pos.getZ(i) * 1.04);
          }
          pos.needsUpdate = true;
        }
      }
    });
    return clone;
  }, [gltf, bodyMaterial, model]);
  return <primitive object={scene} position={position} rotation={rotation} />;
}

/** Decorative installation details; colour choices remain independent of thermal sizing. Nessun tubo o supporto scende fino a terra. */
export function RadiatorHardware({
  item,
}: {
  item: Project["radiators"][number];
}) {
  const variant = radiatorProductAtVersion(
    item.productId,
    item.catalogVersion,
  );
  const isGlobal = Boolean(globalSectionFor(item, variant));
  const finishes = useMemo(
    () => [
      resolveInstalledRadiatorFinish(item, "valve"),
      resolveInstalledRadiatorFinish(item, "lockshield"),
      resolveInstalledRadiatorFinish(item, "pipeCover"),
    ],
    [item],
  );
  const materials = useMemo(
    () =>
      finishes.map((f, index) =>
        // Global: kit valvola/detentore dritto bianco RAL 9010 da scheda, sempre.
        isGlobal && index < 2
          ? new THREE.MeshStandardMaterial({
              color: "#f2efe6",
              metalness: 0.05,
              roughness: 0.35,
            })
          : new THREE.MeshStandardMaterial({
              color: f?.colorHex ?? "#c6cbd0",
              metalness: f && f.kind !== "metal" ? 0.08 : 0.75,
              roughness: f && f.kind !== "metal" ? 0.3 : 0.2,
            }),
      ),
    [finishes, isGlobal],
  );
  useEffect(
    () => () => materials.forEach((m) => m.dispose()),
    [materials],
  );
  const stubs = radiatorHardwareStubs(item, variant);

  const { placements, extraStubs } = useMemo(() => {
    // Global: niente GLB Caleffi a squadra (cappuccio a disco = "pallino");
    // restano gli stub assiali bianchi del kit dritto da scheda.
    if (isGlobal) return { placements: [], extraStubs: stubs };
    const consumed = new Set<RadiatorHardwareStub>();
    const placements: Placement[] = [];
    const axial = hasAxialRadiatorConnections(item, variant);
    for (const materialIndex of [0, 1] as const) {
      const model = materialIndex === 0 ? "valve" : "lockshield";
      if (axial) {
        // Faccia corpo = centro del primo segmento assiale meno meta' lunghezza (offset 6 mm).
        const sideStubs = stubs.filter(
          (s) => s.axis === "x" && s.materialIndex === materialIndex,
        );
        if (!sideStubs.length) continue;
        const side = materialIndex === 0 ? -1 : 1;
        const face =
          Math.min(...sideStubs.map((s) => Math.abs(s.x))) - 0.006;
        sideStubs.forEach((s) => consumed.add(s));
        // +2 mm verso l'esterno: il disco posteriore del codolo (x=0 nel GLB)
        // sarebbe complanare con la faccia di testata del collettore.
        placements.push({
          key: `${model}-axial`,
          model,
          position: [side * (face + 0.002), sideStubs[0].y, sideStubs[0].z],
          rotation: [0, side > 0 ? 0 : Math.PI, 0],
          stubs: sideStubs,
        });
      } else {
        // Generico/towel: coppia verticale (in basso) + orizzontale degli stub correnti.
        const vertical = stubs.find(
          (s) => s.axis === "y" && s.materialIndex === materialIndex && s.y < 0,
        );
        const horizontal = stubs.find(
          (s) =>
            s.axis === "x" && s.materialIndex === materialIndex && s.y < 0,
        );
        if (!vertical || !horizontal) continue;
        const side = vertical.x >= 0 ? 1 : -1;
        consumed.add(vertical);
        consumed.add(horizontal);
        placements.push({
          key: `${model}-generic`,
          model,
          position: [vertical.x, horizontal.y, vertical.z],
          // Towel (es. Federica int.50, attacchi sotto i collettori): corpo in
          // basso sotto il collettore, manopola frontale, uscita verso il retro
          // (Euler XYZ [0,-90,-90]: +X locale -> -Y scena, +Y locale -> +Z scena).
          // Gli altri generici seguono lo stub orizzontale esistente.
          rotation:
            variant?.visualShape === "towel"
              ? [0, -Math.PI / 2, -Math.PI / 2]
              : [0, side > 0 ? 0 : Math.PI, 0],
          stubs: [vertical, horizontal],
        });
      }
    }
    return {
      placements,
      extraStubs: stubs.filter((s) => !consumed.has(s)),
    };
  }, [item, variant, stubs, isGlobal]);

  const urlOf = (model: Placement["model"]) =>
    model === "valve"
      ? "/models/hvac/valve-angled.glb"
      : "/models/hvac/lockshield-angled.glb";

  return (
    <group userData={{ sketchupAccessory: true }}>
      {placements.map((placement) => (
        <ModelAssetBoundary
          key={placement.key}
          fallback={
            <StubGroup stubs={placement.stubs} materials={materials} />
          }
        >
          <ValveInstance
            url={urlOf(placement.model)}
            model={placement.model}
            position={placement.position}
            rotation={placement.rotation}
            bodyMaterial={materials[placement.model === "valve" ? 0 : 1]}
          />
        </ModelAssetBoundary>
      ))}
      <StubGroup stubs={extraStubs} materials={materials} />
    </group>
  );
}
