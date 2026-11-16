"use client";
import { useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

/** Bocchette, apparecchi e macchine: i gruppi che DeviceMeshes nomina così (stessi nomi dell'esportazione SketchUp). */
const EQUIPMENT_NAME =
  /^(Bocchetta|Radiatore|Unità|Ventilconvettore|Plenum|Pompa di calore)/;
/** Oltre questa soglia si usa solo il parallelepipedo: gli spigoli di un modello pesante sarebbero rumore. */
const MAX_EDGE_VERTICES = 20000;

const material = new THREE.LineBasicMaterial({
  color: "#3d5a80",
  transparent: true,
  opacity: 0.85,
  toneMapped: false,
});

function outline(mesh: THREE.Mesh) {
  const geometry = mesh.geometry as THREE.BufferGeometry;
  let edges: THREE.BufferGeometry;
  if ((geometry.getAttribute("position")?.count ?? 0) > MAX_EDGE_VERTICES) {
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new THREE.Vector3());
    const box = new THREE.BoxGeometry(size.x, size.y, size.z);
    box.translate(...geometry.boundingBox!.getCenter(new THREE.Vector3()).toArray());
    edges = new THREE.EdgesGeometry(box);
  } else edges = new THREE.EdgesGeometry(geometry, 30);
  const lines = new THREE.LineSegments(edges, material);
  lines.userData.equipmentOutline = true;
  lines.raycast = () => {};
  lines.renderOrder = 4;
  return lines;
}

/** Render: contorno sottile attorno agli apparecchi, senza colorarli né coprirli. */
export function EquipmentOutline() {
  const { scene } = useThree();
  const frame = useRef(0);
  useFrame(() => {
    // I modelli GLB arrivano a render già avviato: si ricontrolla qualche volta al secondo.
    if (frame.current++ % 5) return;
    scene.traverse((group) => {
      if (
        !group.userData.sketchupGroup ||
        group.userData.outlined ||
        !EQUIPMENT_NAME.test(group.name)
      )
        return;
      const meshes: THREE.Mesh[] = [];
      group.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || child.userData.equipmentOutline) return;
        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        if (materials.some((m) => m.transparent && m.opacity < 0.5)) return;
        meshes.push(mesh);
      });
      if (!meshes.length) return;
      group.userData.outlined = true;
      for (const mesh of meshes) mesh.add(outline(mesh));
    });
  });
  return null;
}
