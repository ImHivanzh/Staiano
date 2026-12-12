"use client";
import { useMemo, useEffect } from "react";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Mesh, type BufferGeometry, type Material, type Object3D } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  zehnderSectionVertexY,
  type ZehnderSection,
} from "@/domain/catalogs/zehnder-sections";
import { Parts } from "./Parts";

/** Unisce tutte le mesh del GLB (colonne + collettori) nell'elemento completo e rimappa in Y. */
export function zehnderElementGeometry(
  scene: Object3D,
  heightMm: number,
  section: ZehnderSection,
): BufferGeometry {
  const geometries: BufferGeometry[] = [];
  scene.traverse((child) => {
    if (child instanceof Mesh) {
      child.updateWorldMatrix(true, false);
      geometries.push(child.geometry.clone().applyMatrix4(child.matrixWorld));
    }
  });
  if (!geometries.length) throw new Error("Elemento Charleston privo di geometria.");
  // mergeGeometries può restituire null (attributi incoerenti tra le parti):
  // si ripiega sulla prima geometria invece di crashare sul `!`.
  const geometry = mergeGeometries(geometries) ?? geometries[0];
  geometries.forEach((part) => {
    if (part !== geometry) part.dispose();
  });
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++)
    position.setY(i, zehnderSectionVertexY(position.getY(i), heightMm, section));
  position.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Zehnder Charleston: elemento Blender da 46 mm, ripetuto al passo di catalogo. */
export default function ZehnderBody({
  section,
  heightMm,
  elements,
  material,
}: {
  section: ZehnderSection;
  heightMm: number;
  elements: number;
  material: Material;
}) {
  const gltf = useLoader(GLTFLoader, section.url);
  const geometry = useMemo(
    () => zehnderElementGeometry(gltf.scene, heightMm, section),
    [gltf, section, heightMm],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  const parts = useMemo(
    () =>
      Array.from({ length: elements }, (_, i) => ({
        position: [(i - (elements - 1) / 2) * 0.046, 0, 0] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      })),
    [elements],
  );
  return <Parts parts={parts} geometry={geometry} material={material} />;
}
