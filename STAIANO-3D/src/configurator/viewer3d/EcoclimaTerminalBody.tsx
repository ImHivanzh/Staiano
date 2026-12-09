"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import * as THREE from "three";
import { grilleHinge } from "./EcoclimaGrille";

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
  const { scene, center, size, front, hinge } = useMemo(() => {
    const copy = gltf.scene.clone(true);
    const tinted = /^#[0-9a-f]{6}$/i.test(color)
      ? color
      : color === "RAL9005"
        ? "#171819"
        : color === "RAL9016"
          ? "#f4f4f0"
          : null;
    const finish = tinted ?? (natural ? "#b5bdbf" : "#f4f4f0");
    const tintedFilter = new Map<string, THREE.MeshStandardMaterial>();
    copy.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const material = Array.isArray(object.material)
        ? object.material[0]
        : object.material;
      if (material.name.startsWith("Profile"))
        object.material = new THREE.MeshStandardMaterial({
          color: finish,
          map: material.map,
          flatShading: material.flatShading,
          metalness: natural && !tinted ? 0.95 : 0,
          roughness: natural && !tinted ? 0.36 : 0.4,
          side: THREE.DoubleSide,
        });
      // Tessuto quasi bianco: scurito perché si legga dentro la griglia.
      else if (/^Filtro/.test(object.name) && material instanceof THREE.MeshStandardMaterial) {
        if (!tintedFilter.has(material.uuid)) {
          const clone = material.clone();
          clone.color.multiplyScalar(0.72);
          tintedFilter.set(material.uuid, clone);
        }
        object.material = tintedFilter.get(material.uuid);
      }
      object.castShadow = true;
      object.receiveShadow = true;
    });
    const bounds = new THREE.Box3().setFromObject(copy);
    // Chiusura PUSH: cornice e maglia sono l'anta, ritorno e filtro restano fissi.
    const hinge = openable ? grilleHinge(copy) : null;
    return {
      scene: copy,
      center: bounds.getCenter(new THREE.Vector3()),
      size: bounds.getSize(new THREE.Vector3()),
      front: bounds.max.z,
      hinge,
    };
  }, [gltf, color, natural, openable]);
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
  return (
    <group
      scale={[sx, sy, depth ? depth / size.z : (sx + sy) / 2]}
      dispose={null}
    >
      <primitive object={scene} position={[-center.x, -center.y, -front + frontOffsetMm / 1000]} />
    </group>
  );
}
