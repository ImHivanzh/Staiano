"use client";

import { useMemo } from "react";
import { useLoader } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "three";
import { RAL9016 } from "./use-surface-materials";
import { linearTerminalFinish } from "./ecoclima-linear-finish";

export default function EcoclimaLinearBody({ family, count, width, height, depth, color, whiteModel, supply, slotWidthMm, profileCode }: {
  family: "edls" | "edfl"; count: number; width: number; height: number; depth: number;
  color: string; whiteModel: boolean; supply: boolean; slotWidthMm?: number | null; profileCode?: string | null;
}) {
  const section = slotWidthMm === 30 ? 30 : 20;
  const url = family === "edls" && count <= 3 ? `/models/ecoclima/edls-${section}-${count}.glb` : family === "edfl" ? `/models/ecoclima/edfl-realistic-${count}.glb` : `/models/ecoclima/${family}-${count}.glb`;
  const model = useLoader(GLTFLoader, url);
  const { scene, center, size } = useMemo(() => {
    const copy = model.scene.clone(true);
    const { profileColor: finish, natural, deflectorColor, gypsumPlaster } =
      linearTerminalFinish({ family, color, whiteModel, profileCode });
    copy.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const material = Array.isArray(object.material) ? object.material[0] : object.material;
      // polygonOffset su Profile per EDLS ed EDFL: nel generatore condiviso
      // i fronti Gypsum/Profile_outer sono complanari (z-fighting sui bordi).
      if (material.name.startsWith("Profile")) object.material = new THREE.MeshStandardMaterial({ color: finish, metalness: natural ? 0.95 : 0, roughness: natural ? 0.36 : 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      // Flangia cartongesso solo EDLS: in posa è stuccata a filo, tinta
      // intonaco RAL9016. EDFL invariata (niente ricolorazione Gypsum*).
      if (gypsumPlaster && material.name.startsWith("Gypsum")) object.material = new THREE.MeshStandardMaterial({ color: RAL9016, metalness: 0, roughness: 0.92 });
      if (material.name.startsWith("Deflector")) {
        object.visible = supply;
        // Deflettori in tinta profilo (scheda rev.03-2025); backing e interno
        // feritoia restano il materiale scuro del modello, incassato.
        if (deflectorColor) object.material = new THREE.MeshStandardMaterial({ color: deflectorColor, metalness: 0, roughness: 0.4 });
      }
      object.castShadow = true;
      object.receiveShadow = true;
    });
    const bounds = new THREE.Box3().setFromObject(copy);
    return { scene: copy, center: bounds.getCenter(new THREE.Vector3()), size: bounds.getSize(new THREE.Vector3()) };
  }, [model, color, family, whiteModel, supply, profileCode]);
  return <group scale={[width / size.x, height / size.y, depth / size.z]} dispose={null}>
    <primitive object={scene} position={[-center.x, -center.y, -center.z]} />
  </group>;
}
