"use client";
import { useMemo, useEffect } from "react";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Mesh, type Material } from "three";
import {
  tandemStackFactor,
  tandemSectionVertexY,
  type TandemSection,
} from "@/domain/catalogs/tandem-sections";
import { Parts } from "./Parts";

/** Cordivari living (Rosy, Tamara Tandem, Arianna Tandem, Alice, Karin, …): un elemento Blender ripetuto a passo fisso. */
export default function TandemBody({
  section,
  material,
}: {
  section: TandemSection;
  material: Material;
}) {
  const { url, lengthMm, referenceMm, fixedEndMm, horizontal, count, pitchMm } =
    section;
  const gltf = useLoader(GLTFLoader, url);
  const geometry = useMemo(() => {
    let mesh: Mesh | undefined;
    gltf.scene.traverse((child) => {
      if (!mesh && child instanceof Mesh) mesh = child;
    });
    if (!mesh) throw new Error("Elemento Cordivari privo di geometria.");
    mesh.updateWorldMatrix(true, false);
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld),
      position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++)
      position.setY(
        i,
        tandemSectionVertexY(position.getY(i), lengthMm, {
          referenceMm,
          fixedEndMm,
        }),
      );
    position.needsUpdate = true;
    // Tubi orizzontali: stesso elemento girato di 90° attorno alla profondità.
    if (horizontal) geometry.rotateZ(Math.PI / 2);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }, [gltf, lengthMm, referenceMm, fixedEndMm, horizontal]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const parts = useMemo(() => {
    // Scala l'intero corpo sull'ingombro di catalogo senza aprire vuoti tra i collettori.
    const factor = tandemStackFactor(section);
    return Array.from({ length: count }, (_, i) => {
      const offset = (i - (count - 1) / 2) * ((pitchMm * factor) / 1000);
      return {
        position: (horizontal ? [0, offset, 0] : [offset, 0, 0]) as [
          number,
          number,
          number,
        ],
        scale: (horizontal ? [1, factor, 1] : [factor, 1, 1]) as [
          number,
          number,
          number,
        ],
      };
    });
  }, [section, count, pitchMm, horizontal]);
  return <Parts parts={parts} geometry={geometry} material={material} />;
}
