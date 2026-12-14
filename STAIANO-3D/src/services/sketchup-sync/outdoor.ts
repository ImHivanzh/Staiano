import type { Project } from "@/schemas/project";
import { scenarioProject } from "@/domain/scenarios";
import { moveHvacOutdoorUnit } from "@/domain/air-conditioning/outdoor";
import { moveHydronicOutdoorUnit } from "@/domain/hydronic/apply";
import { movePlacedDevice } from "@/domain/geometry/move-device";
import { componentSnapshot } from "./components";

/** Experimental protocol: only existing HVAC outdoor units; all lengths in metres. */
export type Pose = { x: number; y: number; z: number; rotation: number };
export type SyncUnit = {
  id: string;
  name: string;
  pose: Pose;
  width: number;
  depth: number;
  height: number;
  revision: string;
  scenarioIds: string[];
  color: string;
  locked: boolean;
  kind?: "device" | "hydronic";
  floorOffset?: number;
};
export type SyncEdit = {
  id: string;
  base: Pose;
  pose: Pose;
  baseRevision: string;
  baseColor?: string;
  color?: string;
};

export function outdoorSnapshot(project: Project): SyncUnit[] {
  const membership = new Map<string, string[]>();
  for (const scenario of project.scenarios) {
    const scoped = scenarioProject(project, scenario.id);
    for (const system of scoped.hvacSystems) {
      if (!system.outdoorUnit) continue;
      const ids = membership.get(system.outdoorUnit.id) ?? [];
      ids.push(scenario.id);
      membership.set(system.outdoorUnit.id, ids);
    }
    for (const system of scoped.hydronicSystems ?? []) {
      const ids = membership.get(system.outdoorUnit.id) ?? [];
      ids.push(scenario.id);
      membership.set(system.outdoorUnit.id, ids);
    }
  }
  const outdoor: SyncUnit[] = project.hvacSystems.flatMap((system) => {
    const u = system.outdoorUnit;
    return u
      ? [
          {
            id: u.id,
            name: system.name || system.productId,
            pose: {
              x: u.position.x,
              y: u.position.y,
              z: u.elevationM + (project.floors.find(f => f.id === u.floorId)?.elevationM ?? 0),
              rotation: u.rotation,
            },
            floorOffset: project.floors.find(f => f.id === u.floorId)?.elevationM ?? 0,
            locked: u.locked,
            width: u.widthMm / 1000,
            depth: u.depthMm / 1000,
            height: u.heightMm / 1000,
            revision: JSON.stringify([
              system.id,
              system.type,
              system.productId,
              system.manufacturer,
              u.floorId,
              u.locked,
              u.mounting,
              u.widthMm,
              u.depthMm,
              u.heightMm,
            ]),
            scenarioIds: (membership.get(u.id) ?? []).sort(),
            color: project.componentColors?.[u.id]?.toLowerCase() ?? "#dcdcd7",
          },
        ]
      : [];
  });
  for (const system of project.hydronicSystems ?? []) {
    const u = system.outdoorUnit;
    outdoor.push({ id: u.id, name: system.name, kind: "hydronic",
      pose: { x: u.position.x, y: u.position.y, z: u.elevationM + (project.floors.find(f => f.id === u.floorId)?.elevationM ?? 0), rotation: u.rotation },
      floorOffset: project.floors.find(f => f.id === u.floorId)?.elevationM ?? 0,
      locked: u.locked,
      width: u.widthMm / 1000, depth: u.depthMm / 1000, height: u.heightMm / 1000,
      revision: JSON.stringify([system.id, system.productId, u.floorId, u.locked, u.mounting, u.widthMm, u.depthMm, u.heightMm]),
      scenarioIds: (membership.get(u.id) ?? []).sort(), color: project.componentColors?.[u.id]?.toLowerCase() ?? "#dcdcd7" });
  }
  const all = [...outdoor, ...componentSnapshot(project)];
  if (new Set(all.map(u => u.id)).size !== all.length) throw Error("Componenti con ID duplicati: sincronizzazione interrotta.");
  return all;
}

function same(a: Pose, b: Pose): boolean {
  return ["x", "y", "z", "rotation"].every((key) => {
    const k = key as keyof Pose;
    const difference = a[k] - b[k];
    const delta =
      k === "rotation"
        ? Math.atan2(Math.sin(difference), Math.cos(difference))
        : difference;
    return (
      Number.isFinite(a[k]) &&
      Number.isFinite(b[k]) &&
      Math.abs(delta) < 0.00001
    );
  });
}

/** Three-way merge: concurrent edits are never silently overwritten. */
export function applyOutdoorEdit(project: Project, edit: SyncEdit): Project {
  const unit = outdoorSnapshot(project).find((u) => u.id === edit.id);
  if (!unit) throw Error("Unità esterna eliminata o non trovata.");
  if (unit.revision !== edit.baseRevision)
    throw Error("Conflitto: il componente è cambiato in Staiano.");
  if (!edit.base || !edit.pose) throw Error("Modifica non valida.");
  const poseChanged = !same(edit.base, edit.pose);
  if (poseChanged && !same(unit.pose, edit.base) && !same(unit.pose, edit.pose))
    throw Error("Conflitto: l'unità è stata modificata anche in Staiano.");
  let colorChanged = false;
  if (edit.color !== undefined || edit.baseColor !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(edit.color ?? "") || !/^#[0-9a-f]{6}$/i.test(edit.baseColor ?? ""))
      throw Error("Colore non valido.");
    const color = edit.color!.toLowerCase();
    const base = edit.baseColor!.toLowerCase();
    colorChanged = color !== base && unit.color !== color;
    if (colorChanged && unit.color !== base)
      throw Error("Conflitto: il colore è stato modificato anche in Staiano.");
  }
  if (colorChanged && unit.locked) throw Error("Sbloccare il componente prima di cambiarne il colore.");
  if (!poseChanged && !colorChanged) return project;
  if (
    ![edit.pose.x, edit.pose.y, edit.pose.z, edit.pose.rotation].every(
      Number.isFinite,
    ) ||
    edit.pose.z < -100 ||
    edit.pose.z > 1100 ||
    (unit.kind !== "device" && (edit.pose.z - (unit.floorOffset ?? 0) < 0 || edit.pose.z - (unit.floorOffset ?? 0) > 100)) ||
    Math.abs(edit.pose.x) > 1e6 ||
    Math.abs(edit.pose.y) > 1e6 ||
    Math.abs(edit.pose.rotation) > 1e6
  )
    throw Error("Posizione o rotazione non valida.");
  let next = project;
  if (poseChanged && !same(unit.pose, edit.pose)) {
    if (unit.kind === "device") {
      if (Math.abs(edit.pose.z - edit.base.z) > 0.00001 || Math.abs(edit.pose.rotation - edit.base.rotation) > 0.00001)
        throw Error("Per questo componente spostare solo in pianta: quota e rotazione seguono i vincoli di Staiano.");
      next = movePlacedDevice(project, edit.id, { x: edit.pose.x, y: edit.pose.y });
      const moved = outdoorSnapshot(next).find(item => item.id === edit.id);
      if (!moved || !same(moved.pose, edit.pose))
        throw Error("Posizione rifiutata dai vincoli del progetto: spostare il componente da Staiano.");
    } else {
      const move = unit.kind === "hydronic" ? moveHydronicOutdoorUnit : moveHvacOutdoorUnit;
      next = move(project, edit.id, {
        position: { x: edit.pose.x, y: edit.pose.y },
        elevationM: edit.pose.z - (unit.floorOffset ?? 0),
        rotation: edit.pose.rotation,
      });
    }
  }
  if (colorChanged)
    next = { ...next, componentColors: { ...next.componentColors, [edit.id]: edit.color!.toLowerCase() } };
  return next;
}
