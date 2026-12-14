"use client";

import { useEffect, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";

type Materials = THREE.Material | THREE.Material[];
type Entry = { original: Materials; override: Materials; color: string };

/** Colora copie per evitare modifiche ai materiali condivisi tra componenti. */
export class ComponentColorOverrides {
  private readonly entries = new Map<THREE.Mesh, Entry>();

  private restore(mesh: THREE.Mesh, entry: Entry) {
    if (mesh.material === entry.override) mesh.material = entry.original;
    const copies = Array.isArray(entry.override) ? entry.override : [entry.override];
    copies.forEach((material) => material.dispose());
    this.entries.delete(mesh);
  }

  clear() {
    for (const [mesh, entry] of this.entries) this.restore(mesh, entry);
  }

  update(scene: THREE.Object3D, colors: Readonly<Record<string, string>>) {
    if (!this.entries.size && !Object.keys(colors).length) return;
    const seen = new Set<THREE.Mesh>();
    const visit = (object: THREE.Object3D, inherited?: string, parentDisabled = false) => {
      const id: unknown = object.userData.sketchupId;
      const disabled = parentDisabled || object.userData.componentColorDisabled === true;
      // Un gruppo figlio con una propria identità è un componente distinto.
      const color = disabled ? undefined : typeof id === "string" ? colors[id] : inherited;
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) {
        seen.add(mesh);
        let entry = this.entries.get(mesh);
        if (entry && mesh.material !== entry.override) {
          this.restore(mesh, entry);
          entry = undefined;
        }
        if (!color && entry) this.restore(mesh, entry);
        else if (color) {
          if (!entry) {
            const original = mesh.material;
            const copy = (material: THREE.Material) => material.clone();
            const override = Array.isArray(original) ? original.map(copy) : copy(original);
            entry = { original, override, color: "" };
            mesh.material = override;
            this.entries.set(mesh, entry);
          }
          if (entry.color !== color) {
            const list = Array.isArray(entry.override) ? entry.override : [entry.override];
            for (const material of list) {
              const colored = material as THREE.Material & { color?: THREE.Color };
              if (colored.color?.isColor) colored.color.set(color);
            }
            entry.color = color;
          }
        }
      }
      object.children.forEach((child) => visit(child, color, disabled));
    };
    visit(scene);
    for (const [mesh, entry] of this.entries) {
      if (!seen.has(mesh)) this.restore(mesh, entry);
    }
  }
}

/** Include modelli caricati asincronamente senza alterare i materiali originali. */
export function ComponentColorController({ colors }: { colors?: Readonly<Record<string, string>> }) {
  const { scene, invalidate } = useThree();
  const [overrides] = useState(() => new ComponentColorOverrides());
  useFrame(() => {
    // Il canvas usa frameloop="demand": il caricamento di un GLB può
    // provocare un unico frame, quindi non bisogna saltarlo con un throttle.
    overrides.update(scene, colors ?? {});
  });
  useEffect(() => {
    overrides.update(scene, colors ?? {});
    invalidate();
  }, [colors, invalidate, overrides, scene]);
  useEffect(() => {
    return () => overrides.clear();
  }, [overrides]);
  return null;
}
