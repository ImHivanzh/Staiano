"use client";
import { useMemo, useEffect } from "react";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { YuccaSection } from "@/domain/catalogs/zehnder-sections";
import { Parts } from "./Parts";

/** Unisce le mesh del GLB intero Yucca/Yucca Asym (nessuna rimappa: taglia esatta). */
export function yuccaWholeGeometry(scene: Object3D): BufferGeometry {
  const geometries: BufferGeometry[] = [];
  scene.traverse((child) => {
    if (child instanceof Mesh) {
      child.updateWorldMatrix(true, false);
      geometries.push(child.geometry.clone().applyMatrix4(child.matrixWorld));
    }
  });
  if (!geometries.length) throw new Error("Modello Yucca privo di geometria.");
  const geometry = mergeGeometries(geometries) ?? geometries[0];
  geometries.forEach((part) => {
    if (part !== geometry) part.dispose();
  });
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Zehnder Yucca / Yucca Asym: modello intero AEC-DATA della taglia esatta
 * (fronte a Z=0, corpo 45 mm contro i 47 mm di ingombro catalogo: il fronte
 * è allineato alla profondità di catalogo, retro a −2 mm).
 */
export default function YuccaBody({
  section,
  depthMm,
  material,
}: {
  section: YuccaSection;
  depthMm: number;
  material: Material;
}) {
  const gltf = useLoader(GLTFLoader, section.url);
  const geometry = useMemo(() => yuccaWholeGeometry(gltf.scene), [gltf]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const parts = useMemo(
    () => [
      {
        position: [0, 0, depthMm / 2000] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      },
    ],
    [depthMm],
  );
  return <Parts parts={parts} geometry={geometry} material={material} />;
}
