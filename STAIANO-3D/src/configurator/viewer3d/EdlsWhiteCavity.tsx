"use client";

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { slotOnlyBacking, slotOnlyCeilingWalls, type DetailPart } from "./device-detail";

// Diffuse white finish; vertex multipliers approximate the reduction of
// indirect light inside the narrow recess when the preview uses ambient light.
// envMapIntensity bassa: con il default l'ambiente appiattisce la gola e la
// cavità bianca rende come una striscia lucida senza lettura di profondità.
export const edlsWhiteCavityFinish = new THREE.MeshStandardMaterial({
  color: "#f1f0eb", roughness: 1, metalness: 0, envMapIntensity: 0.3, vertexColors: true,
});

function shadedBox(kind: "wall" | "back") {
  const geometry = kind === "wall"
    ? new THREE.BoxGeometry(1, 1, 1, 1, 1, 8)
    : new THREE.BoxGeometry(1, 1, 1, 24, 8, 1);
  const positions = geometry.getAttribute("position");
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) {
    const x = Math.abs(positions.getX(i)) * 2;
    const y = Math.abs(positions.getY(i)) * 2;
    // Walls brighten towards the mouth; backing darkens near its edges.
    const factor = kind === "wall"
      ? 0.62 + 0.38 * (positions.getZ(i) + 0.5)
      : 0.82 - 0.22 * Math.max(Math.pow(x, 8), Math.pow(y, 3));
    colors.fill(factor, i * 3, i * 3 + 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export function EdlsWhiteCavity({ slot, depth, recess }: { slot: DetailPart; depth: number; recess: number }) {
  const [wallGeometry, backGeometry] = useMemo(() => [shadedBox("wall"), shadedBox("back")], []);
  useEffect(() => () => { wallGeometry.dispose(); backGeometry.dispose(); }, [wallGeometry, backGeometry]);
  const back = slotOnlyBacking(slot, depth, true, recess);
  // The walls enclose the backing, so its edge needs only a small overlap.
  back.scale = [slot.scale[0] + 0.002, slot.scale[1] + 0.002, back.scale[2]];
  return <>
    <mesh geometry={backGeometry} material={edlsWhiteCavityFinish} position={back.position} scale={back.scale} receiveShadow />
    {slotOnlyCeilingWalls(slot, depth, recess).map((wall, index) =>
      <mesh key={index} geometry={wallGeometry} material={edlsWhiteCavityFinish} position={wall.position} scale={wall.scale} castShadow receiveShadow />,
    )}
  </>;
}
