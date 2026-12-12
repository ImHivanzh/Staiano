"use client";

import { useEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import {
  sectionInnerBox,
  type SectionBounds,
  type SectionOffsets,
} from "./section-planes";

/**
 * Tag sui soli gruppi da tagliare, messo dal Viewer3D sui mount di
 * architettura, piani di contesto, impianti e soffitti. Terreno, cielo,
 * luci, vegetazione, guide e annotazioni restano fuori per costruzione:
 * non serve escluderli a posteriori durante il traverse.
 */
export const SECTION_TARGET_TAG = "staianoSectionTarget";

export type Touched = {
  material: THREE.Material;
  clippingPlanes: THREE.Plane[] | null;
};

/** Materiali (mesh e linee, es. gli Edges dei gusci) dei gruppi taggati, dedup per uuid. */
function collectMaterials(scene: THREE.Scene): THREE.Material[] {
  const seen = new Map<string, THREE.Material>();
  scene.traverse((object) => {
    if (object.userData[SECTION_TARGET_TAG] !== true) return;
    object.traverse((child) => {
      const holder = child as THREE.Mesh;
      if (!("material" in holder) || !holder.material) return;
      const list = Array.isArray(holder.material)
        ? holder.material
        : [holder.material];
      for (const material of list)
        if (material && !seen.has(material.uuid)) seen.set(material.uuid, material);
    });
  });
  return [...seen.values()];
}

/** Ripristina i clippingPlanes originali dei materiali toccati da applySectionPlanes. */
export function restoreSectionPlanes(touched: Touched[]) {
  for (const { material, clippingPlanes } of touched) {
    material.clippingPlanes = clippingPlanes;
    material.needsUpdate = true;
  }
}

/** Applica i piani ai materiali dei gruppi taggati; restituisce lo snapshot per il ripristino. */
export function applySectionPlanes(
  scene: THREE.Scene,
  planes: THREE.Plane[],
): Touched[] {
  const touched = collectMaterials(scene).map((material) => ({
    material,
    clippingPlanes: material.clippingPlanes,
  }));
  for (const { material } of touched) {
    material.clippingPlanes = planes;
    // shortcut: clipShadows resta false (nessun pattern nel repo lo
    // imposta): l'ombra del volume tagliato può restare visibile.
    material.needsUpdate = true;
  }
  return touched;
}

/** Firma (uuid ordinati) dei materiali taggati ora in scena: cambia coi GLB caricati in async. */
export function sectionMaterialsSignature(scene: THREE.Scene): string {
  return collectMaterials(scene)
    .map((material) => material.uuid)
    .sort()
    .join("|");
}

/**
 * Ricattura dopo il mount di nuovi materiali: ripristina prima gli
 * originali nello snapshot (mai i piani correnti), poi riapplica a tutti
 * i materiali taggati presenti, così lo snapshot resta quello pre-clipping.
 */
export function recaptureSectionPlanes(
  scene: THREE.Scene,
  planes: THREE.Plane[],
  touched: Touched[],
): Touched[] {
  restoreSectionPlanes(touched);
  return applySectionPlanes(scene, planes);
}

/**
 * Applica i 6 piani ai materiali taggati e li ripristina a disattivazione.
 * Cambiando solo gli offset il traverse non si rifà: si ricattura quando
 * cambia `revision` (geometria montata nuova: piano, canali, isolamento),
 * sul pattern di XrayController, e quando la firma dei materiali taggati
 * cambia a GLB caricati in async (effect senza deps sotto).
 */
export function SectionController({
  active,
  planes,
  revision = "",
}: {
  active: boolean;
  planes: THREE.Plane[] | null;
  revision?: string;
}) {
  const { scene, invalidate } = useThree();
  const touched = useRef<Touched[]>([]);
  const collectedRevision = useRef<string | null>(null);
  const collectedSignature = useRef<string | null>(null);

  useEffect(() => {
    if (!active || !planes) {
      if (touched.current.length) {
        restoreSectionPlanes(touched.current);
        touched.current = [];
        collectedRevision.current = null;
        collectedSignature.current = null;
      }
      invalidate();
      return;
    }
    if (collectedRevision.current !== revision || !touched.current.length) {
      if (touched.current.length) restoreSectionPlanes(touched.current);
      touched.current = applySectionPlanes(scene, planes);
      collectedRevision.current = revision;
      collectedSignature.current = touched.current
        .map(({ material }) => material.uuid)
        .sort()
        .join("|");
    } else {
      for (const { material } of touched.current) {
        const changedLength = material.clippingPlanes?.length !== planes.length;
        material.clippingPlanes = planes;
        if (changedLength) material.needsUpdate = true;
      }
    }
    invalidate();
  }, [active, planes, revision, scene, invalidate]);

  // Ricattura a ogni render se l'insieme dei materiali taggati è cambiato
  // (GLB caricati in async dopo la cattura per `revision`): senza deps,
  // gira a ogni render del controller e confronta la firma; riapplica
  // solo se cambia. Dichiarata DOPO l'effect per revision così, a
  // revision cambiata, la firma è già aggiornata e non ricattura due volte.
  useEffect(() => {
    if (!active || !planes) return;
    const signature = sectionMaterialsSignature(scene);
    if (signature === collectedSignature.current) return;
    touched.current = recaptureSectionPlanes(scene, planes, touched.current);
    collectedSignature.current = signature;
    invalidate();
  });

  useEffect(
    () => () => {
      if (touched.current.length) restoreSectionPlanes(touched.current);
      touched.current = [];
      collectedRevision.current = null;
      collectedSignature.current = null;
    },
    [],
  );

  return null;
}

/** Rettangoli tratteggiati dei 6 piani correnti (la scatola interna tagliata). */
export function SectionPlaneGuides({
  bounds,
  offsets,
}: {
  bounds: SectionBounds;
  offsets: SectionOffsets;
}) {
  const rects = useMemo(() => {
    const { minX, maxX, minY, maxY, minZ, maxZ } = sectionInnerBox(
      bounds,
      offsets,
    );
    const faces: [number, number, number][][] = [
      // minX, maxX
      [
        [minX, minY, minZ],
        [minX, minY, maxZ],
        [minX, maxY, maxZ],
        [minX, maxY, minZ],
      ],
      [
        [maxX, minY, minZ],
        [maxX, minY, maxZ],
        [maxX, maxY, maxZ],
        [maxX, maxY, minZ],
      ],
      // minZ, maxZ
      [
        [minX, minY, minZ],
        [maxX, minY, minZ],
        [maxX, maxY, minZ],
        [minX, maxY, minZ],
      ],
      [
        [minX, minY, maxZ],
        [maxX, minY, maxZ],
        [maxX, maxY, maxZ],
        [minX, maxY, maxZ],
      ],
      // minY, maxY
      [
        [minX, minY, minZ],
        [maxX, minY, minZ],
        [maxX, minY, maxZ],
        [minX, minY, maxZ],
      ],
      [
        [minX, maxY, minZ],
        [maxX, maxY, minZ],
        [maxX, maxY, maxZ],
        [minX, maxY, maxZ],
      ],
    ];
    return faces.map((face) => [...face, face[0]]);
  }, [bounds, offsets]);
  return (
    <group>
      {rects.map((points, index) => (
        <Line
          key={index}
          points={points}
          color="#0b7ea8"
          transparent
          opacity={0.75}
          lineWidth={1.1}
          dashed
          dashSize={0.12}
          gapSize={0.06}
          raycast={() => undefined}
        />
      ))}
    </group>
  );
}
