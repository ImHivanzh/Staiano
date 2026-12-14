"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "three";
import { RAL9016 } from "./use-surface-materials";

/** Anta nei modelli realistici (EGF-PUSH) e nei GLB per misura (EGQ-PUSH, EGA6 per-variante: Profile_lamella). */
export const grilleDoorPattern = /^(Cornice_mobile|Pannello_forato|Aletta|Profile_cornice|Profile_maglia|Profile_lamella)/;

export function grilleHinge(
  scene: THREE.Object3D,
  doorPattern = grilleDoorPattern,
): THREE.Object3D | null {
  const door = scene.children.filter((child) => doorPattern.test(child.name));
  // Anta non apribile: null invece di un throw che finirebbe nel boundary
  // senza resetKey e lascerebbe la griglia appesa al fallback.
  if (!door.length) return null;
  scene.updateMatrixWorld(true);
  let hinge = scene.getObjectByName("Asse_botola");
  if (!hinge) {
    // Chiusura PUSH: l'export non ha un asse, l'anta è la cornice mobile con il
    // frontale. Cerniera sul bordo superiore, davanti alla cornice fissa.
    const box = new THREE.Box3();
    for (const child of door) box.expandByObject(child);
    hinge = new THREE.Group();
    hinge.name = "Asse_botola";
    hinge.position.set(0, box.max.y, box.max.z);
    scene.add(hinge);
  }
  for (const child of door) {
    hinge.updateMatrixWorld(true);
    hinge.attach(child);
  }
  return hinge;
}

/** Chiusura PUSH: la griglia si apre dall'anta, altrimenti resta fissa. */
export function grilleOpens(item: { family: string; style?: string | null }) {
  return (
    item.family === "EGF-PUSH" ||
    item.family === "EGFR-PUSH" ||
    item.family === "EGQ-PUSH" ||
    item.family === "EGQR-PUSH" ||
    (item.family === "EGA6" && /push/i.test(item.style ?? ""))
  );
}

/** Per-variant GLB (public/models/ecoclima/<family>/<productId>.glb, scripts/blender/ecoclima-grilles-realistic.py):
 * built at the catalog face, so width/height scales stay ~1 instead of stretching one 600x400 file. */
export function EcoclimaGrille({ url, family, width, height, open, color }: {
  url: string; family: string;
  width: number; height: number; open: boolean; color: string;
}) {
  const gltf = useLoader(GLTFLoader, url);
  const progress = useRef(0);
  const { scene, hinge, finish, filterMaterials, perfMaterials, profileMaterials, size } = useMemo(() => {
    const scene = gltf.scene.clone(true);
    const size = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3());
    let hinge: THREE.Object3D = new THREE.Group();
    const natural = family === "EBL" && !color;
    const tint = /^#[0-9a-f]{6}$/i.test(color) ? color : color === "RAL9005" ? "#171819" : color === "RAL9016" ? RAL9016 : natural ? "#b5bdbf" : "#efefed";
    // polygonOffset sui fronti cornice/profilo (pattern EDLS): complanari
    // con le facce adiacenti del generatore, vincono senza z-fighting.
    const finish = new THREE.MeshStandardMaterial({ color: tint, metalness: natural ? .95 : 0, roughness: natural ? .36 : .4, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    if (grilleOpens({ family })) {
      hinge = grilleHinge(scene) ?? hinge;
    }
    const tintedFilter = new Map<string, THREE.MeshStandardMaterial>();
    const tintedPerf = new Map<string, THREE.MeshStandardMaterial>();
    const offsetProfile = new Map<string, THREE.MeshStandardMaterial>();
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        // Cartuccia filtro 29 mm avanti: nel GLB è ~31 mm dietro il piano parete
        // (tessuto a -19..-7, rete a ~-6 vs cornice fissa +19..23) e le pareti
        // piene non hanno il foro, quindi restava coperta dal muro. Dopo lo
        // spostamento: tessuto 10..22, rete 22,7..23,8 — a filo della cornice
        // fissa (23) e dietro il fronte dell'anta chiusa (mobile a 25).
        if (/^(Filtro|Interno)/.test(object.name)) object.position.z += 0.029;
        // Il pannello forato EGF è una texture tile su piastra bianca: la tinta moltiplica
        // la mappa (fori scuri preservati) invece di sostituirla con la finitura piena.
        if (/^(Cornice|Pannello_forato|Aletta)/.test(object.name)) {
          const original = object.material;
          if (original instanceof THREE.MeshStandardMaterial && original.map) {
            if (!tintedPerf.has(original.uuid)) {
              const clone = original.clone();
              clone.color.set(tint);
              tintedPerf.set(original.uuid, clone);
            }
            object.material = tintedPerf.get(original.uuid);
          } else object.material = finish;
        }
        else if (
          !Array.isArray(object.material) &&
          object.material?.name.startsWith("Profile") &&
          object.material instanceof THREE.MeshStandardMaterial
        ) {
          // Solo materiali Profile (come EDLS): clone con offset, texture
          // e finitura originali preservate; filtro/interno esclusi.
          if (!offsetProfile.has(object.material.uuid)) {
            const clone = object.material.clone();
            clone.polygonOffset = true;
            clone.polygonOffsetFactor = -2;
            clone.polygonOffsetUnits = -2;
            offsetProfile.set(object.material.uuid, clone);
          }
          object.material = offsetProfile.get(object.material.uuid);
        }
        // Il tessuto del filtro è quasi bianco: nell'app si perde sul telaio
        // chiaro, quindi lo scurisco perché si legga dentro la griglia.
        // La rete (materiale metallico ~0,19) diventa opaca: da metallica
        // riflette l'ambiente e si perde, da opaca resta scura e leggibile.
        else if (/^(Filtro|Interno)/.test(object.name) && object.material instanceof THREE.MeshStandardMaterial) {
          const original = object.material;
          if (!tintedFilter.has(original.uuid)) {
            const clone = original.clone();
            clone.color.multiplyScalar(/^Filtro(\.\d+)?$/.test(object.name) ? 0.38 : 0.72);
            if (/^Filtro_(rete|fermo)/.test(object.name) || original.name === "Cerniere e chiusura") clone.metalness = 0;
            tintedFilter.set(original.uuid, clone);
          }
          object.material = tintedFilter.get(original.uuid);
        }
        object.castShadow = true; object.receiveShadow = true;
      }
    });
    return { scene, hinge, finish, filterMaterials: [...tintedFilter.values()], perfMaterials: [...tintedPerf.values()], profileMaterials: [...offsetProfile.values()], size };
  }, [gltf, url, family, color]);
  useEffect(() => () => {
    finish.dispose();
    filterMaterials.forEach((material) => material.dispose());
    perfMaterials.forEach((material) => material.dispose());
    profileMaterials.forEach((material) => material.dispose());
  }, [finish, filterMaterials, perfMaterials, profileMaterials]);
  const hingeRef = useRef(hinge);
  useEffect(() => { hingeRef.current = hinge; }, [hinge]);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => { invalidate(); }, [open, hinge, invalidate]);
  const appliedHinge = useRef<THREE.Object3D | null>(null);
  // frameloop "demand": invalidate() a ogni passo, altrimenti il Canvas non rigenera il frame e l'anta avanza a scatti.
  useFrame(({ invalidate }, delta) => {
    const target = open ? 1 : 0;
    const current = hingeRef.current;
    if (Math.abs(progress.current - target) > 0.001) {
      progress.current = THREE.MathUtils.damp(progress.current, target, 3, delta);
      if (Math.abs(progress.current - target) <= 0.001) progress.current = target;
      current.rotation.x = -progress.current * 1.15;
      appliedHinge.current = current;
      invalidate();
    } else if (appliedHinge.current !== current) {
      progress.current = target;
      current.rotation.x = -progress.current * 1.15;
      appliedHinge.current = current;
      invalidate();
    }
  });
  return <group scale={[width / size.x, height / size.y, 1]} dispose={null}>
    <primitive object={scene} />
  </group>;
}
