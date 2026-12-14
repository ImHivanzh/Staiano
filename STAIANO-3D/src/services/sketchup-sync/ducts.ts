import type { Project } from "@/schemas/project";
import { scenarioProject } from "@/domain/scenarios";
import { ductRoute, moveDuctWaypoint } from "@/domain/ducted/routes";
import { ductScenePaths, findDuctCollisions } from "@/domain/ducted/collisions";

/** Coordinates in project metres: x/y in plan, z is elevation. */
export type DuctPoint = { x: number; y: number; z: number };
export type DuctSyncSnapshot = {
  id: string;
  name: string;
  points: DuctPoint[];
  waypoints: DuctPoint[];
  revision: string;
  scenarioIds: string[];
  kind: "rigid" | "flexible";
  shape: "circle" | "rectangle";
  diameterM: number;
  widthM: number;
  heightM: number;
  locked: boolean;
  color: string;
};
export type DuctWaypointEdit = {
  id: string;
  index: number;
  baseRevision: string;
  baseWaypoints: DuctPoint[];
  /** First and last points from the corresponding snapshot. */
  baseEndpoints: [DuctPoint, DuctPoint];
  position: DuctPoint;
};
export type DuctColorEdit = { id: string; baseColor: string; color: string };

const fromRoute = (point: { x: number; y: number; elevationM: number }): DuctPoint =>
  ({ x: point.x, y: point.y, z: point.elevationM });
const same = (a: DuctPoint, b: DuctPoint) =>
  !!a && !!b && ["x", "y", "z"].every((key) => {
    const k = key as keyof DuctPoint;
    return Number.isFinite(a[k]) && Number.isFinite(b[k]) && Math.abs(a[k] - b[k]) < 0.00001;
  });

/** Each duct occurs once; scenarioIds records all of its memberships. */
export function ductSnapshot(project: Project): DuctSyncSnapshot[] {
  const membership = new Map<string, string[]>();
  for (const scenario of project.scenarios) {
    for (const duct of scenarioProject(project, scenario.id).ducts ?? []) {
      const ids = membership.get(duct.id) ?? [];
      ids.push(scenario.id);
      membership.set(duct.id, ids);
    }
  }
  return (project.ducts ?? []).flatMap((duct) => {
    const floorId = project.plenums.find((item) => item.id === duct.plenumId)?.floorId;
    const floor = project.floors.find((item) => item.id === floorId);
    if (!floor) return [];
    const worldPoint = (point: { x: number; y: number; elevationM: number }) =>
      ({ ...fromRoute(point), z: point.elevationM + floor.elevationM });
    const points = ductRoute(project, duct).map(worldPoint);
    if (points.length < 2) return [];
    return [{
      id: duct.id,
      name: `${duct.kind === "flexible" ? "Flessibile" : "Canale"} ${duct.id}`,
      points,
      waypoints: duct.waypoints.map(worldPoint),
      revision: JSON.stringify([duct.systemId, duct.plenumId, duct.terminalId, duct.branchId,
        duct.kind, duct.shape, duct.diameterMm, duct.widthMm, duct.heightMm, duct.locked,
        duct.routing, duct.decisionOrigin, floor.id, floor.elevationM]),
      scenarioIds: (membership.get(duct.id) ?? []).sort(),
      kind: duct.kind,
      shape: duct.shape,
      diameterM: (duct.diameterMm ?? 160) / 1000,
      widthM: (duct.widthMm ?? duct.diameterMm ?? 160) / 1000,
      heightM: (duct.heightMm ?? duct.diameterMm ?? 160) / 1000,
      locked: duct.locked,
      color: project.componentColors?.[duct.id]?.toLowerCase() ?? "#dcdcd7",
    }];
  });
}

/** Move an existing control point only; connected endpoints cannot be detached. */
export function applyDuctWaypointEdit(project: Project, edit: DuctWaypointEdit): Project {
  const duct = project.ducts?.find((item) => item.id === edit.id);
  const current = ductSnapshot(project).find((item) => item.id === edit.id);
  if (!duct || !current) throw Error("Canale eliminato o percorso non disponibile.");
  const floorId = project.plenums.find((item) => item.id === duct.plenumId)?.floorId;
  const floor = project.floors.find((item) => item.id === floorId);
  if (!floor) throw Error("Piano del canale non disponibile.");
  const localElevation = edit.position?.z - floor.elevationM;
  if (!Array.isArray(edit.baseWaypoints) || !Array.isArray(edit.baseEndpoints) ||
      edit.baseEndpoints.length !== 2 || !Number.isInteger(edit.index) ||
      edit.index < 0 || edit.index >= current.waypoints.length ||
      edit.baseWaypoints.length !== current.waypoints.length || !edit.position ||
      ![edit.position.x, edit.position.y, edit.position.z].every(Number.isFinite) ||
      Math.abs(edit.position.x) > 10000 || Math.abs(edit.position.y) > 10000 ||
      localElevation < 0 || localElevation > 30)
    throw Error("Punto del canale non valido.");
  if (!same(current.points[0], edit.baseEndpoints[0]) ||
      !same(current.points[current.points.length - 1], edit.baseEndpoints[1]))
    throw Error("Conflitto: gli estremi del canale sono cambiati.");
  for (let i = 0; i < current.waypoints.length; i++) {
    if (!same(current.waypoints[i], edit.baseWaypoints[i]) &&
        !(i === edit.index && same(current.waypoints[i], edit.position)))
      throw Error("Conflitto: il percorso è stato modificato anche in Staiano.");
  }
  if (same(current.waypoints[edit.index], edit.position)) return project;
  if (current.revision !== edit.baseRevision) throw Error("Conflitto: il canale è cambiato in Staiano.");
  if (duct.locked) throw Error("Sblocca il canale prima di modificarlo.");
  const before = findDuctCollisions(project, ductScenePaths(project));
  const next = moveDuctWaypoint(project, duct.id, edit.index,
    { x: edit.position.x, y: edit.position.y, elevationM: localElevation });
  const afterDuct = next.ducts!.find((item) => item.id === duct.id)!;
  const route = ductRoute(next, afterDuct);
  if (route.length < 2 || !route.some((point) => same(fromRoute(point), { ...edit.position, z: localElevation })))
    throw Error("Percorso non realizzabile: sposta il punto o i plenum.");
  const after = findDuctCollisions(next, ductScenePaths(next));
  for (const [id, collision] of after) {
    const old = before.get(id);
    if (!old || collision.withIds.some((other) => !old.withIds.includes(other)))
      throw Error("Percorso non realizzabile: nuova collisione.");
  }
  return next;
}

/** A duct's display tint is independent of route edits and catalogue finish. */
export function applyDuctColorEdit(project: Project, edit: DuctColorEdit): Project {
  const duct = ductSnapshot(project).find((item) => item.id === edit.id);
  if (!duct) throw Error("Canale eliminato o percorso non disponibile.");
  if (!/^#[0-9a-f]{6}$/i.test(edit.color ?? "") || !/^#[0-9a-f]{6}$/i.test(edit.baseColor ?? ""))
    throw Error("Colore non valido.");
  const color = edit.color.toLowerCase();
  const base = edit.baseColor.toLowerCase();
  if (color === base || duct.color === color) return project;
  if (duct.color !== base) throw Error("Conflitto: il colore del canale è cambiato in Staiano.");
  if (duct.locked) throw Error("Sblocca il canale prima di cambiarne il colore.");
  return { ...project, componentColors: { ...project.componentColors, [edit.id]: color } };
}
