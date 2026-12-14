import type { Project } from "@/schemas/project";
import { scenarioProject } from "@/domain/scenarios";
import { splitCenterElevationM } from "@/domain/air-conditioning/elevation";
import { machinePlenum } from "@/domain/ducted/placement";
import { ductedMachineElevationM } from "@/domain/ducted/machine";
import { fanCoilVerticalSizeMm } from "@/domain/fan-coils/placement";
import type { SyncUnit } from "./outdoor";

type Component = { locked: boolean; floorId: string; id: string; name: string; position: {x:number; y:number}; rotation: number; widthMm: number; depthMm: number; heightMm: number; z: number; identity: unknown };

/** Physical components, excluding ducts and external units. Z is the same centre used by the viewer. */
function components(project: Project): Component[] {
  const units: Component[] = [];
  for (const system of project.hvacSystems) for (const item of system.indoorUnits) {
    if (system.type === "ducted" && system.fanCoilId) continue;
    const room = project.rooms.find(r => r.id === item.roomId);
    if (!room) continue;
    const z = system.type === "ducted" ? ductedMachineElevationM(project, system, item) : splitCenterElevationM(room, item, project);
    units.push({ ...item, name: system.name || system.productId, z,
      identity: ["indoor", system.id, system.productId, item.floorId, item.locked, item.widthMm, item.depthMm, item.heightMm] });
  }
  for (const item of project.radiators) units.push({ ...item, name: item.productId, z: 0.1 + item.heightMm / 2000,
    identity: ["radiator", item.productId, item.floorId, item.locked, item.widthMm, item.depthMm, item.heightMm] });
  for (const item of project.fanCoils ?? []) units.push({ ...item, name: item.productId,
    z: item.elevationM + (item.mounting === "ceiling" ? fanCoilVerticalSizeMm(item) / 2000 : 0),
    identity: ["fanCoil", item.productId, item.floorId, item.locked, item.mounting, item.widthMm, item.depthMm, item.heightMm] });
  for (const item of project.airTerminals) {
    if (item.elevationM == null || item.depthMm == null || item.mounting === "unknown") continue;
    units.push({ ...item, depthMm: item.depthMm, name: item.productId, z: item.elevationM,
      identity: ["terminal", item.productId, item.floorId, item.locked, item.mounting, item.widthMm, item.depthMm, item.heightMm] });
  }
  for (const item of project.wallControls ?? []) units.push({ ...item, name: item.name || "Comando", z: item.elevationM,
    identity: ["control", item.floorId, item.locked, item.widthMm, item.depthMm, item.heightMm] });
  for (const item of project.plenums) {
    const pose = item.status === "proposed" && item.systemId && !project.airTerminals.some(t => t.id === item.attachmentId)
      ? machinePlenum(project, item.systemId, item.use) : null;
    units.push({ ...item, position: pose?.position ?? item.position, rotation: pose?.rotation ?? item.rotation,
      name: item.model || "Plenum", z: pose?.elevationM ?? item.elevationM ?? 2,
      identity: ["plenum", item.systemId, item.attachmentId, item.floorId, item.locked, item.widthMm, item.depthMm, item.heightMm] });
  }
  return units;
}

export function componentSnapshot(project: Project): SyncUnit[] {
  const membership = new Map<string, string[]>();
  for (const scenario of project.scenarios) for (const item of components(scenarioProject(project, scenario.id))) {
    const ids = membership.get(item.id) ?? []; ids.push(scenario.id); membership.set(item.id, ids);
  }
  return components(project).map(item => ({
    id: item.id, name: item.name, locked: item.locked, pose: { x: item.position.x, y: item.position.y, z: item.z + (project.floors.find(f => f.id === item.floorId)?.elevationM ?? 0), rotation: item.rotation },
    width: item.widthMm / 1000, depth: item.depthMm / 1000, height: item.heightMm / 1000,
    revision: JSON.stringify(item.identity), scenarioIds: (membership.get(item.id) ?? []).sort(),
    color: project.componentColors?.[item.id]?.toLowerCase() ?? "#dcdcd7", kind: "device" as const,
  }));
}
