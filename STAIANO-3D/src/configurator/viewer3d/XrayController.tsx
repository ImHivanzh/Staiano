"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  XRAY_DURATION_MS,
  XRAY_EXIT_MS,
  XRAY_STEP_MS,
  XRAY_TAG,
  XRAY_TARGET,
  easeOutCubic,
  staggerDelayMs,
  xrayOpacity,
  xrayStageProgress,
  type XrayKind,
} from "./xray";

const SYSTEM_EMISSIVE = 0x1e6d86;
const SYSTEM_EMISSIVE_INTENSITY = 0.18;
/** Oltre questa pausa il frame non deve far saltare la dissolvenza. */
const MAX_STEP_MS = 100;
const ENTER_MS = XRAY_STEP_MS + XRAY_DURATION_MS;

type MaterialSnapshot = {
  material: THREE.MeshStandardMaterial;
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
  emissive: number;
  emissiveIntensity: number;
};

type Entry = {
  mesh: THREE.Mesh;
  kind: XrayKind;
  delayMs: number;
  center: THREE.Vector3;
  materials: MaterialSnapshot[];
  castShadow: boolean;
};

type Phase = { mode: "on" | "off"; elapsedMs: number };

type State = { entries: Entry[]; phase: Phase | null; revision: string };

function isKind(value: unknown): value is XrayKind {
  return value === "wall" || value === "ceiling" || value === "system";
}

export function collect(scene: THREE.Scene): Entry[] {
  scene.updateMatrixWorld();
  // Un materiale usato da più mesh (corpi macchina condivisi a livello di
  // modulo) non ha uno snapshot per istanza: resta fuori dalla radiografia.
  const uses = new Map<THREE.Material, number>();
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of list)
      uses.set(material, (uses.get(material) ?? 0) + 1);
  });
  const tagged: { object: THREE.Object3D; kind: XrayKind }[] = [];
  scene.traverse((object) => {
    const kind: unknown = object.userData[XRAY_TAG];
    if (isKind(kind)) tagged.push({ object, kind });
  });
  const box = new THREE.Box3();
  const seen = new Set<THREE.Mesh>();
  const entries: Entry[] = [];
  // Al contrario (i tag più interni prima): un tag annidato (pannelli cassa
  // "ceiling" dentro il gruppo impianto "system") vince sul contenitore.
  for (const { object, kind } of tagged.toReversed()) {
    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || seen.has(mesh)) return;
      seen.add(mesh);
      const list = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      const materials: MaterialSnapshot[] = [];
      for (const candidate of list) {
        const material = candidate as THREE.MeshStandardMaterial;
        // Solo PBR: shader dei flussi, linee e materiali basici restano intatti.
        if (material.isMeshStandardMaterial !== true) continue;
        if ((uses.get(candidate) ?? 0) > 1) continue;
        materials.push({
          material,
          opacity: material.opacity,
          transparent: material.transparent,
          depthWrite: material.depthWrite,
          emissive: material.emissive.getHex(),
          emissiveIntensity: material.emissiveIntensity,
        });
      }
      if (!materials.length) return;
      const center = box.setFromObject(mesh).getCenter(new THREE.Vector3());
      entries.push({
        mesh,
        kind,
        delayMs: 0,
        center: center.clone(),
        materials,
        castShadow: mesh.castShadow,
      });
    });
  }
  // Cascata: i muri partono dall'alto, l'impianto da sinistra.
  for (const kind of ["wall", "system"] as const) {
    const ranked = entries
      .filter((entry) => entry.kind === kind)
      .sort((a, b) =>
        kind === "wall" ? b.center.y - a.center.y : a.center.x - b.center.x,
      );
    ranked.forEach((entry, index) => {
      entry.delayMs = staggerDelayMs(kind, index, ranked.length);
    });
  }
  return entries;
}

function prepare(entries: Entry[]) {
  for (const entry of entries) {
    const target = XRAY_TARGET[entry.kind];
    entry.mesh.castShadow = target.castShadow;
    for (const { material } of entry.materials) {
      if (entry.kind === "system") material.emissive.setHex(SYSTEM_EMISSIVE);
      material.transparent = true;
      material.depthWrite = target.depthWrite;
      material.needsUpdate = true;
    }
  }
}

function applyOn(entries: Entry[], elapsedMs: number) {
  for (const entry of entries) {
    const target = XRAY_TARGET[entry.kind];
    const progress = easeOutCubic(
      xrayStageProgress(elapsedMs, entry.delayMs, XRAY_DURATION_MS),
    );
    for (const snapshot of entry.materials) {
      snapshot.material.opacity = xrayOpacity(
        snapshot.opacity,
        target.opacity,
        progress,
      );
      // L'impianto si accende: il resto resta al suo colore.
      if (entry.kind === "system")
        snapshot.material.emissiveIntensity = xrayOpacity(
          snapshot.emissiveIntensity,
          SYSTEM_EMISSIVE_INTENSITY,
          progress,
        );
    }
  }
}

function applyOff(entries: Entry[], elapsedMs: number) {
  const progress = easeOutCubic(xrayStageProgress(elapsedMs, 0, XRAY_EXIT_MS));
  for (const entry of entries) {
    for (const snapshot of entry.materials) {
      // Si riparte dall'opacità corrente: interrompere l'ingresso non fa saltare
      // il materiale al valore pieno prima di tornare indietro.
      snapshot.material.opacity = xrayOpacity(
        snapshot.material.opacity,
        snapshot.opacity,
        progress,
      );
      if (entry.kind === "system")
        snapshot.material.emissiveIntensity = xrayOpacity(
          snapshot.material.emissiveIntensity,
          snapshot.emissiveIntensity,
          progress,
        );
    }
  }
}

/** Ripristino esatto: nessun residuo della radiografia nei materiali. */
function restore(entries: Entry[]) {
  for (const entry of entries) {
    entry.mesh.castShadow = entry.castShadow;
    for (const snapshot of entry.materials) {
      const { material } = snapshot;
      material.opacity = snapshot.opacity;
      material.transparent = snapshot.transparent;
      material.depthWrite = snapshot.depthWrite;
      material.emissive.setHex(snapshot.emissive);
      material.emissiveIntensity = snapshot.emissiveIntensity;
      material.needsUpdate = true;
    }
  }
}

function XrayTicker({
  step,
  invalidate,
}: {
  step: (deltaMs: number) => void;
  invalidate: () => void;
}) {
  useFrame((_, delta) => {
    step(delta * 1000);
    invalidate();
  });
  return null;
}

export function XrayController({
  active,
  reducedMotion = false,
  instantRestore = false,
  revision = "",
}: {
  active: boolean;
  reducedMotion?: boolean;
  /** F4: lo spegnimento ripristina subito, senza dissolvenza nei campioni. */
  instantRestore?: boolean;
  /** Cambia quando cambia la geometria (piano, sezione): lo snapshot si rifà. */
  revision?: string;
}) {
  const { scene, gl, invalidate } = useThree();
  const state = useRef<State>({ entries: [], phase: null, revision: "" });
  const reduced = useRef(reducedMotion);
  const instant = useRef(instantRestore);
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    reduced.current = reducedMotion;
  }, [reducedMotion]);
  useEffect(() => {
    instant.current = instantRestore;
  }, [instantRestore]);

  const step = useCallback(
    (deltaMs: number) => {
      const current = state.current;
      const phase = current.phase;
      if (!phase) {
        setAnimating(false);
        return;
      }
      phase.elapsedMs += Math.min(deltaMs, MAX_STEP_MS);
      if (phase.mode === "on") {
        applyOn(current.entries, Math.min(phase.elapsedMs, ENTER_MS));
        if (phase.elapsedMs >= ENTER_MS) {
          current.phase = null;
          setAnimating(false);
        }
      } else {
        applyOff(current.entries, Math.min(phase.elapsedMs, XRAY_EXIT_MS));
        if (phase.elapsedMs >= XRAY_EXIT_MS) {
          restore(current.entries);
          current.entries = [];
          current.phase = null;
          setAnimating(false);
        }
      }
    },
    [setAnimating],
  );

  useEffect(() => {
    gl.domElement.setAttribute("data-xray", active ? "on" : "off");
    const current = state.current;
    if (active) {
      // Rientro durante l'uscita: prima si riporta la scena com'era, poi si
      // ricattura lo snapshot, così la base non è un valore a metà.
      if (current.phase?.mode === "off") {
        restore(current.entries);
        current.entries = [];
        current.phase = null;
      }
      // Geometria nuova (cambio piano, sezione): lo snapshot vecchio non
      // coprirebbe le mesh appena montate, che resterebbero opache.
      if (current.revision !== revision) {
        restore(current.entries);
        current.entries = [];
        current.phase = null;
        current.revision = revision;
      }
      if (!current.entries.length) {
        current.entries = collect(scene);
        prepare(current.entries);
      }
      if (!current.entries.length) {
        setAnimating(false);
        return;
      }
      if (reduced.current) {
        applyOn(current.entries, ENTER_MS);
        current.phase = null;
        setAnimating(false);
        invalidate();
        return;
      }
      current.phase = { mode: "on", elapsedMs: 0 };
      setAnimating(true);
      return;
    }
    if (!current.entries.length) {
      setAnimating(false);
      return;
    }
    if (reduced.current || instant.current) {
      restore(current.entries);
      current.entries = [];
      current.phase = null;
      setAnimating(false);
      invalidate();
      return;
    }
    current.phase = { mode: "off", elapsedMs: 0 };
    setAnimating(true);
  }, [active, gl, scene, invalidate, revision]);

  // Smontaggio: il ripristino è sincrono, la scena non resta in radiografia.
  useEffect(
    () => () => {
      restore(state.current.entries);
      state.current.entries = [];
      state.current.phase = null;
    },
    [],
  );

  return animating ? <XrayTicker step={step} invalidate={invalidate} /> : null;
}
