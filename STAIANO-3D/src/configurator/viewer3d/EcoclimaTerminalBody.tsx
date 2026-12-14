"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "three";
import { grilleHinge } from "./EcoclimaGrille";
import { RAL9016 } from "./use-surface-materials";

/** Blender terminal model: face scaled to width x height, front plane on local z 0, body behind it. */
export default function EcoclimaTerminalBody({
  url,
  width,
  height,
  depth,
  color,
  natural,
  open = false,
  openable = false,
  frontOffsetMm = 0,
}: {
  url: string;
  width: number;
  height: number;
  depth: number | null;
  color: string;
  natural: boolean;
  /** Chiusura PUSH: anta aperta. */
  open?: boolean;
  openable?: boolean;
  /** Part of the model protruding beyond the frame plane (EAMV-V hood): the frame plane, not the tip, sits on the wall. */
  frontOffsetMm?: number;
}) {
  const gltf = useLoader(GLTFLoader, url);
  const { scene, center, size, front, hinge, profileMaterials: createdProfileMaterials, filterMaterials } = useMemo(() => {
    const copy = gltf.scene.clone(true);
    const tinted = /^#[0-9a-f]{6}$/i.test(color)
      ? color
      : color === "RAL9005"
        ? "#171819"
        : color === "RAL9016"
          ? RAL9016
          : null;
    const finish = tinted ?? (natural ? "#b5bdbf" : "#f4f4f0");
    // Griglie (url da ecoclimaGrilleUrl) vs diffusori (/diffusers/): solo le
    // griglie portano la cartuccia avanti; EDFLB-FL esclusa (filtro arretrato
    // da progetto dietro le feritoie, vedi ecoclima-diffuser-model.test.ts).
    const isGrille = !url.includes("/diffusers/") && !url.includes("edflb-fl");
    const tintedFilter = new Map<string, THREE.MeshStandardMaterial>();
    const profileMaterials = new Map<string, THREE.MeshStandardMaterial>();
    copy.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const material = Array.isArray(object.material)
        ? object.material[0]
        : object.material;
      if (material.name.startsWith("Profile")) {
        // Cache per uuid del materiale sorgente (come EcoclimaGrille):
        // un solo materiale creato per Profile, dispose nel cleanup.
        if (!profileMaterials.has(material.uuid)) {
          // polygonOffset: fronte Profile complanare con le facce adiacenti
          // del generatore (stesso pattern EDLS in EcoclimaLinearBody).
          profileMaterials.set(
            material.uuid,
            new THREE.MeshStandardMaterial({
              color: finish,
              map: material.map,
              flatShading: material.flatShading,
              metalness: natural && !tinted ? 0.95 : 0,
              roughness: natural && !tinted ? 0.36 : 0.4,
              side: THREE.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
            }),
          );
        }
        object.material = profileMaterials.get(material.uuid);
      }
      // Tessuto quasi bianco: scurito perché si legga dentro la griglia.
      // La rete metallica diventa opaca (stesso motivo di EcoclimaGrille).
      else if (
        (/^Filtro/.test(object.name) || (isGrille && /^Interno/.test(object.name))) &&
        material instanceof THREE.MeshStandardMaterial
      ) {
        if (!tintedFilter.has(material.uuid)) {
          const clone = material.clone();
          clone.color.multiplyScalar(isGrille && /^Filtro(\.\d+)?$/.test(object.name) ? 0.38 : 0.72);
          if (isGrille && (/^Filtro_(rete|fermo)/.test(object.name) || material.name === "Cerniere e chiusura")) clone.metalness = 0;
          tintedFilter.set(material.uuid, clone);
        }
        object.material = tintedFilter.get(material.uuid);
      }
      object.castShadow = true;
      object.receiveShadow = true;
    });
    if (isGrille) {
      // Cartuccia filtro (EGQ-PUSH) avanti, subito dietro il fronte cornice
      // (bounds.max.z): nei GLB è ~22 mm dietro il piano parete e le pareti
      // piene non hanno foro (rete a -22,4..-21,8 vs fronte a 0). Spostamento
      // calcolato sulle quote reali del modello, non fisso.
      // Solo la cartuccia dei modelli a maglia: con le lamelle inclinate
      // (EGA, EGA6) la cartuccia/piastra resta dietro le lamelle com'è nel
      // GLB, altrimenti la piastra piena portata al fronte le coprirebbe.
      copy.updateMatrixWorld(true);
      const front0 = new THREE.Box3().setFromObject(copy).max.z;
      const filterMeshes: THREE.Mesh[] = [];
      let cartridge = false;
      let slats = false;
      copy.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        if (/^Filtro_telaio/.test(object.name)) cartridge = true;
        if (/^Profile_lamella/.test(object.name)) slats = true;
        if (/^Filtro/.test(object.name)) filterMeshes.push(object);
      });
      if (cartridge && !slats && filterMeshes.length) {
        const filterFront = Math.max(
          ...filterMeshes.map((mesh) => new THREE.Box3().setFromObject(mesh).max.z),
        );
        const shift = front0 - 0.0005 - filterFront;
        if (shift > 0) for (const mesh of filterMeshes) mesh.position.z += shift;
      }
    }
    const bounds = new THREE.Box3().setFromObject(copy);
    // Chiusura PUSH: cornice e maglia sono l'anta, ritorno e filtro restano fissi.
    const hinge = openable ? grilleHinge(copy) : null;
    return {
      scene: copy,
      center: bounds.getCenter(new THREE.Vector3()),
      size: bounds.getSize(new THREE.Vector3()),
      front: bounds.max.z,
      hinge,
      profileMaterials: [...profileMaterials.values()],
      filterMaterials: [...tintedFilter.values()],
    };
  }, [gltf, url, color, natural, openable]);
  // Dispose dei materiali creati/clonati qui: le texture restano quelle
  // condivise del GLTF in cache, mai dispose (stesso pattern EcoclimaGrille).
  useEffect(() => () => {
    createdProfileMaterials.forEach((material) => material.dispose());
    filterMaterials.forEach((material) => material.dispose());
  }, [createdProfileMaterials, filterMaterials]);
  const progress = useRef(0);
  const hingeRef = useRef(hinge);
  useEffect(() => {
    hingeRef.current = hinge;
  }, [hinge]);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    invalidate();
  }, [open, hinge, invalidate]);
  const appliedHinge = useRef<THREE.Object3D | null>(null);
  // frameloop "demand": invalidate() a ogni passo, altrimenti il Canvas non rigenera il frame e l'anta avanza a scatti.
  useFrame(({ invalidate }, delta) => {
    if (!hingeRef.current) return;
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
  const sx = width / size.x,
    sy = height / size.y;
  // Guardia profondità: una depthMm manuale lontana dalla quota del GLB
  // stirerebbe lamelle e spessori (sz a 3-8×). Oltre 2× dalla scala media
  // della faccia si ignora e si usa la media, come senza depth.
  const rawSz = depth ? depth / size.z : null;
  const avgS = (sx + sy) / 2;
  const sz = rawSz !== null && rawSz >= avgS / 2 && rawSz <= avgS * 2 ? rawSz : avgS;
  return (
    <group
      scale={[sx, sy, sz]}
      dispose={null}
    >
      <primitive object={scene} position={[-center.x, -center.y, -front + frontOffsetMm / 1000]} />
    </group>
  );
}
