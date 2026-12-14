import type { Project } from "@/schemas/project";

/** Imposta `locked` sull'elemento con questo id, in qualsiasi collezione si trovi. */
export function withElementLocked(
  project: Project,
  id: string,
  locked: boolean,
): Project {
  return {
    ...project,
    walls: project.walls.map((o) => (o.id === id ? { ...o, locked } : o)),
    radiators: project.radiators.map((o) =>
      o.id === id ? { ...o, locked } : o,
    ),
    fanCoils: project.fanCoils?.map((o) =>
      o.id === id ? { ...o, locked } : o,
    ),
    wallControls: project.wallControls?.map((o) =>
      o.id === id ? { ...o, locked } : o,
    ),
    hydronicSystems: project.hydronicSystems?.map((s) => ({
      ...s,
      outdoorUnit:
        s.outdoorUnit.id === id ? { ...s.outdoorUnit, locked } : s.outdoorUnit,
    })),
    airTerminals: project.airTerminals.map((o) =>
      o.id === id ? { ...o, locked } : o,
    ),
    plenums: project.plenums.map((o) =>
      o.id === id ? { ...o, locked } : o,
    ),
    pillars: project.pillars?.map((o) =>
      o.id === id ? { ...o, locked } : o,
    ),
    hvacSystems: project.hvacSystems.map((s) => ({
      ...s,
      outdoorUnit:
        s.outdoorUnit?.id === id ? { ...s.outdoorUnit, locked } : s.outdoorUnit,
      indoorUnits: s.indoorUnits.map((o) =>
        o.id === id ? { ...o, locked } : o,
      ),
    })),
  };
}
