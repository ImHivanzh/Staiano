"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Room } from "@/schemas/project";

type Resources = {
  trunk: THREE.CylinderGeometry;
  leaf: THREE.BufferGeometry;
  trunkMaterial: THREE.MeshStandardMaterial;
  leafMaterials: THREE.MeshStandardMaterial[];
};

type Spot = {
  x: number;
  z: number;
  scale: number;
  tone: number;
  kind: "round" | "cypress";
};

function createLeaf() {
  // Chioma di raggio 1 fatta di ciuffi: un profilo frastagliato e ombre fra le
  // foglie invece di una palla liscia. Sequenza fissa, stessa chioma ogni volta.
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const tufts = Array.from({ length: 260 }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / 260;
    const angle = i * 2.39996;
    const ring = Math.sqrt(1 - y * y);
    const depth = 0.66 + random() * 0.34;
    const tuft = new THREE.TetrahedronGeometry(0.1 + random() * 0.09);
    tuft.rotateX(random() * 6.28);
    tuft.rotateY(random() * 6.28);
    tuft.translate(
      Math.cos(angle) * ring * depth,
      y * depth,
      Math.sin(angle) * ring * depth,
    );
    return tuft;
  });
  tufts.push(new THREE.IcosahedronGeometry(0.62, 1));
  const leaf = mergeGeometries(tufts);
  for (const tuft of tufts) tuft.dispose();
  return leaf;
}

function useResources() {
  const resources = useMemo<Resources>(
    () => ({
      trunk: new THREE.CylinderGeometry(0.34, 0.5, 1, 8),
      leaf: createLeaf(),
      trunkMaterial: new THREE.MeshStandardMaterial({
        color: "#7a644e",
        roughness: 1,
        metalness: 0,
      }),
      leafMaterials: ["#64785a", "#728562", "#5a6d50"].map(
        (color) =>
          new THREE.MeshStandardMaterial({
            color,
            roughness: 1,
            metalness: 0,
            flatShading: true,
          }),
      ),
    }),
    [],
  );
  useEffect(
    () => () => {
      resources.trunk.dispose();
      resources.leaf.dispose();
      resources.trunkMaterial.dispose();
      for (const material of resources.leafMaterials) material.dispose();
    },
    [resources],
  );
  return resources;
}

function roundTree(spot: Spot, baseY: number, res: Resources) {
  const s = spot.scale;
  const height = 2.35 * s;
  return (
    <group
      position={[spot.x, baseY, spot.z]}
      rotation={[0, spot.tone * 1.7, 0]}
    >
      <mesh
        geometry={res.trunk}
        material={res.trunkMaterial}
        position={[0, height / 2, 0]}
        scale={[0.32 * s, height, 0.32 * s]}
        castShadow
      />
      <mesh
        geometry={res.leaf}
        material={res.leafMaterials[spot.tone % res.leafMaterials.length]}
        position={[0, height + 0.6 * s, 0]}
        scale={[0.92 * s, 0.7 * s, 0.92 * s]}
        castShadow
      />
      <mesh
        geometry={res.leaf}
        material={res.leafMaterials[(spot.tone + 1) % res.leafMaterials.length]}
        position={[0.42 * s, height + 0.42 * s, 0.18 * s]}
        scale={[0.55 * s, 0.48 * s, 0.55 * s]}
        castShadow
      />
      <mesh
        geometry={res.leaf}
        material={res.leafMaterials[(spot.tone + 2) % res.leafMaterials.length]}
        position={[-0.4 * s, height + 0.46 * s, -0.16 * s]}
        scale={[0.5 * s, 0.44 * s, 0.5 * s]}
        castShadow
      />
    </group>
  );
}

function cypress(spot: Spot, baseY: number, res: Resources) {
  const s = spot.scale;
  const trunkHeight = 0.8 * s;
  return (
    <group position={[spot.x, baseY, spot.z]}>
      <mesh
        geometry={res.trunk}
        material={res.trunkMaterial}
        position={[0, trunkHeight / 2, 0]}
        scale={[0.22 * s, trunkHeight, 0.22 * s]}
        castShadow
      />
      <mesh
        geometry={res.leaf}
        material={res.leafMaterials[spot.tone % res.leafMaterials.length]}
        position={[0, trunkHeight + 1.45 * s, 0]}
        scale={[0.4 * s, 1.75 * s, 0.4 * s]}
        castShadow
      />
    </group>
  );
}

function bush(
  x: number,
  z: number,
  scale: number,
  tone: number,
  baseY: number,
  res: Resources,
) {
  return (
    <group position={[x, baseY, z]} rotation={[0, tone * 0.9, 0]}>
      {[
        [0, 0, 0.42],
        [0.32, 0.08, 0.26],
        [-0.27, -0.1, 0.22],
      ].map(([dx, dz, radius], index) => (
        <mesh
          key={index}
          geometry={res.leaf}
          material={
            res.leafMaterials[(tone + index) % res.leafMaterials.length]
          }
          position={[dx * scale, radius * scale * 0.55, dz * scale]}
          scale={[radius * scale, radius * scale * 0.7, radius * scale]}
          castShadow
        />
      ))}
    </group>
  );
}

export function SitePlanting({
  rooms,
  span,
  baseY = -0.34,
}: {
  rooms: readonly Room[];
  span: number;
  baseY?: number;
}) {
  const resources = useResources();
  const layout = useMemo(() => {
    const closed = rooms.filter(
      (room) => room.geometryStatus === "closed" && room.polygon.length >= 3,
    );
    if (!closed.length) return null;
    const xs = closed.flatMap((room) => room.polygon.map((point) => point.x));
    const zs = closed.flatMap((room) => room.polygon.map((point) => point.y));
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    const width = maxX - minX;
    const depth = maxZ - minZ;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const margin = Math.max(1.2, span * 0.15);
    const spots: Spot[] = [
      {
        x: minX - margin * 1.2,
        z: minZ + depth * 0.25,
        scale: 1.15,
        tone: 0,
        kind: "round",
      },
      {
        x: minX - margin * 1.05,
        z: maxZ - depth * 0.25,
        scale: 0.95,
        tone: 1,
        kind: "round",
      },
      {
        x: cx - width * 0.3,
        z: minZ - margin * 1.25,
        scale: 1.2,
        tone: 2,
        kind: "round",
      },
      {
        x: cx + width * 0.3,
        z: minZ - margin * 1.1,
        scale: 1.05,
        tone: 0,
        kind: "round",
      },
      {
        x: maxX + margin * 1.4,
        z: minZ + depth * 0.25,
        scale: 1,
        tone: 1,
        kind: "round",
      },
      {
        x: minX - margin * 1.7,
        z: cz + depth * 0.1,
        scale: 1,
        tone: 0,
        kind: "cypress",
      },
      {
        x: maxX + margin * 1.7,
        z: cz - depth * 0.12,
        scale: 0.92,
        tone: 1,
        kind: "cypress",
      },
    ];
    const bushes: [number, number, number, number][] = [
      [minX - margin * 0.6, minZ + depth * 0.1, 0.9, 0],
      [minX - margin * 0.5, maxZ - depth * 0.1, 0.8, 1],
      [maxX + margin * 0.55, minZ + depth * 0.1, 0.85, 2],
      [cx - width * 0.12, minZ - margin * 0.7, 0.9, 1],
    ];
    return { spots, bushes };
  }, [rooms, span]);
  if (!layout) return null;
  return (
    <group>
      {layout.spots.map((spot, index) =>
        spot.kind === "cypress" ? (
          <group key={index}>{cypress(spot, baseY, resources)}</group>
        ) : (
          <group key={index}>{roundTree(spot, baseY, resources)}</group>
        ),
      )}
      {layout.bushes.map(([x, z, scale, tone], index) => (
        <group key={`bush-${index}`}>
          {bush(x, z, scale, tone, baseY, resources)}
        </group>
      ))}
    </group>
  );
}
