import type { Project } from "@/schemas/project";
import { architecturalWallHeight } from "@/configurator/viewer3d/architecture-geometry";
import { setWallEndpoints } from "@/domain/geometry/wall-commands";

/** Coordinates in project metres: x/y in plan, z is world elevation (floor included). */
export type WallPoint3 = { x: number; y: number; z: number };
export type WallOpeningSnapshot = {
  id: string;
  offsetM: number;
  widthM: number;
  heightM: number;
  type: "door" | "window";
  /** Effective sill above the floor: doors always start at the floor. */
  sillHeightM: number;
};
export type WallSyncSnapshot = {
  id: string;
  floorId: string;
  start: WallPoint3;
  end: WallPoint3;
  thicknessM: number;
  type: string;
  heightM: number;
  locked: boolean;
  revision: string;
  openings: WallOpeningSnapshot[];
};
export type WallEndpointEdit = {
  id: string;
  index: 0 | 1;
  baseRevision: string;
  baseStart: { x: number; y: number };
  baseEnd: { x: number; y: number };
  position: { x: number; y: number };
};

/**
 * The sync body is limited to 1 MB, so at most this many walls are sent
 * (in array order); the project schema allows 5000. Curved walls are excluded.
 */
export const WALL_SYNC_CAP = 1000;

const sameXY = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  !!a && !!b &&
  Number.isFinite(a.x) && Number.isFinite(b.x) &&
  Number.isFinite(a.y) && Number.isFinite(b.y) &&
  Math.abs(a.x - b.x) < 0.00001 && Math.abs(a.y - b.y) < 0.00001;

/** Straight walls only; openings travel with their wall geometry. */
export function wallSnapshot(project: Project): WallSyncSnapshot[] {
  const floors = new Map(project.floors.map((floor) => [floor.id, floor]));
  return project.walls
    .filter((wall) => !wall.curveId)
    .slice(0, WALL_SYNC_CAP)
    .flatMap((wall) => {
      const floor = floors.get(wall.floorId);
      if (!floor) return [];
      const heightM = architecturalWallHeight(
        wall,
        project.rooms,
        project.projectSettings.defaultHeightM,
      );
      const openings: WallOpeningSnapshot[] = project.openings
        .filter((opening) => opening.wallId === wall.id)
        .sort((a, b) => a.offsetM - b.offsetM)
        .map((opening) => ({
          id: opening.id,
          offsetM: opening.offsetM,
          widthM: opening.widthM,
          heightM: opening.heightM,
          type: opening.type,
          sillHeightM:
            opening.type === "door" ? 0 : (opening.sillHeightM ?? 0),
        }));
      return [{
        id: wall.id,
        floorId: wall.floorId,
        start: { x: wall.start.x, y: wall.start.y, z: floor.elevationM },
        end: { x: wall.end.x, y: wall.end.y, z: floor.elevationM },
        thicknessM: wall.thickness,
        type: wall.type,
        heightM,
        locked: wall.locked,
        revision: JSON.stringify([
          wall.id, wall.floorId, wall.start, wall.end, wall.thickness,
          wall.type, heightM, wall.locked,
          openings.map((o) => [o.id, o.offsetM, o.widthM, o.heightM, o.type, o.sillHeightM]),
        ]),
        openings,
      }];
    });
}

/** Move one wall endpoint through the domain command (locked check, joints follow). */
export function applyWallEndpointEdit(
  project: Project,
  edit: WallEndpointEdit,
): Project {
  const wall = project.walls.find((item) => item.id === edit.id);
  const current = wallSnapshot(project).find((item) => item.id === edit.id);
  if (!wall || !current)
    throw Error("Parete eliminata o non disponibile per la sincronizzazione.");
  if (
    (edit.index !== 0 && edit.index !== 1) ||
    !edit.position ||
    ![edit.position.x, edit.position.y].every(Number.isFinite) ||
    Math.abs(edit.position.x) > 10000 ||
    Math.abs(edit.position.y) > 10000
  )
    throw Error("Estremità del muro non valida.");
  const echoed =
    sameXY(edit.index === 0 ? current.start : current.end, edit.position) &&
    sameXY(edit.index === 0 ? current.end : current.start, edit.index === 0 ? edit.baseEnd : edit.baseStart);
  if (echoed) return project;
  if (!sameXY(edit.baseStart, current.start) || !sameXY(edit.baseEnd, current.end))
    throw Error("Estremità del muro non valida.");
  if (current.revision !== edit.baseRevision)
    throw Error("Conflitto: la parete è cambiata anche in Staiano.");
  const start = edit.index === 0 ? edit.position : wall.start;
  const end = edit.index === 1 ? edit.position : wall.end;
  return setWallEndpoints(project, wall.id, start, end);
}
