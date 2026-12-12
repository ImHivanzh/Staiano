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
  position,
  rotation,
  bodyMaterial,
  capMaterial,
}: {
  url: string;
  position: [number, number, number];
  rotation: [number, number, number];
  bodyMaterial: THREE.Material;
  capMaterial: THREE.Material;
}) {
  const gltf = useLoader(GLTFLoader, url);
  const scene = useMemo(() => {
    const clone = gltf.scene.clone(true);
    clone.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const name = (object.material as THREE.Material | undefined)?.name;
        // Script Blender: materiale "body" = corpo/raccordi, "cap" = manopola/cappuccio.
        object.material = name === "cap" ? capMaterial : bodyMaterial;
        object.castShadow = true;
      }
    });
    return clone;
  }, [gltf, bodyMaterial, capMaterial]);
  return <primitive object={scene} position={position} rotation={rotation} />;
}

/** Decorative installation details; colour choices remain independent of thermal sizing. Nessun tubo o supporto scende fino a terra. */
export function RadiatorHardware({
  item,
}: {
  item: Project["radiators"][number];
}) {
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
      finishes.map(
        (f) =>
          new THREE.MeshStandardMaterial({
            color: f?.colorHex ?? "#c6cbd0",
            metalness: f && f.kind !== "metal" ? 0.08 : 0.75,
            roughness: f && f.kind !== "metal" ? 0.3 : 0.2,
          }),
      ),
    [finishes],
  );
  // Manopola/cappuccio dei GLB Caleffi: bianco ABS fisso (materiale "cap" separato nel modello).
  const capMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#f4f4f2",
        metalness: 0.05,
        roughness: 0.35,
      }),
    [],
  );
  useEffect(
    () => () =>
      [...materials, capMaterial].forEach((m) => m.dispose()),
    [materials, capMaterial],
  );
  const variant = radiatorProductAtVersion(
    item.productId,
    item.catalogVersion,
  );
  const stubs = radiatorHardwareStubs(item, variant);

  const { placements, extraStubs } = useMemo(() => {
    const consumed = new Set<RadiatorHardwareStub>();
    const placements: Placement[] = [];
    const axial =
      globalSectionFor(item, variant) ||
      hasAxialRadiatorConnections(item, variant);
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
        placements.push({
          key: `${model}-axial`,
          model,
          position: [side * face, sideStubs[0].y, sideStubs[0].z],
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
  }, [item, variant, stubs]);

  const urlOf = (model: Placement["model"]) =>
    model === "valve"
      ? "/models/hvac/valve-angled.glb"
      : "/models/hvac/lockshield-angled.glb";

  return (
    <group>
      {placements.map((placement) => (
        <ModelAssetBoundary
          key={placement.key}
          fallback={
            <StubGroup stubs={placement.stubs} materials={materials} />
          }
        >
          <ValveInstance
            url={urlOf(placement.model)}
            position={placement.position}
            rotation={placement.rotation}
            bodyMaterial={materials[placement.model === "valve" ? 0 : 1]}
            capMaterial={capMaterial}
          />
        </ModelAssetBoundary>
      ))}
      <StubGroup stubs={extraStubs} materials={materials} />
    </group>
  );
}
