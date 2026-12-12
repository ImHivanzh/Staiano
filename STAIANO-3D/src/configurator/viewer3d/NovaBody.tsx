"use client";
import { useMemo, useEffect } from "react";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  novaSectionVertexY,
  type NovaSection,
} from "@/domain/catalogs/zehnder-sections";
import { Parts } from "./Parts";

/** Unisce le mesh del GLB nell'elemento-profilo e rimappa in Y (1800 -> altezza catalogo). */
export function novaElementGeometry(
  scene: Object3D,
  heightMm: number,
  section: NovaSection,
): BufferGeometry {
  const geometries: BufferGeometry[] = [];
  scene.traverse((child) => {
    if (child instanceof Mesh) {
      child.updateWorldMatrix(true, false);
      geometries.push(child.geometry.clone().applyMatrix4(child.matrixWorld));
    }
  });
  if (!geometries.length) throw new Error("Elemento Nova privo di geometria.");
  const geometry = mergeGeometries(geometries) ?? geometries[0];
  geometries.forEach((part) => {
    if (part !== geometry) part.dispose();
  });
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++)
    position.setY(i, novaSectionVertexY(position.getY(i), heightMm, section));
  position.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Zehnder Nova Easy: elemento-profilo AEC-DATA (cella 70,9 mm, fronte a Z=0)
 * ripetuto per il numero di profili del codice; i centri sono spaziati per
 * riprodurre esattamente la larghezza totale di catalogo e il fronte è
 * allineato alla profondità d'ingombro (corpo AEC 2 mm più sottile).
 */
export default function NovaBody({
  section,
  heightMm,
  widthMm,
  depthMm,
  material,
}: {
  section: NovaSection;
  heightMm: number;
  widthMm: number;
  depthMm: number;
  material: Material;
}) {
  const gltf = useLoader(GLTFLoader, section.url);
  const geometry = useMemo(
    () => novaElementGeometry(gltf.scene, heightMm, section),
    [gltf, section, heightMm],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  const parts = useMemo(() => {
    const profiles = section.profiles;
    const spacingMm =
      profiles > 1 ? (widthMm - section.cellMm) / (profiles - 1) : 0;
    return Array.from({ length: profiles }, (_, i) => ({
      position: [
        ((i - (profiles - 1) / 2) * spacingMm) / 1000,
        0,
        depthMm / 2000,
      ] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    }));
  }, [section, widthMm, depthMm]);
  return <Parts parts={parts} geometry={geometry} material={material} />;
}
