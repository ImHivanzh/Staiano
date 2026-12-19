import { roomCeilingHeightM } from "@/domain/air-conditioning/elevation";
import type { RoomTone } from "@/domain/room-tone";
import type { Point, Project, Room } from "@/schemas/project";
import { gridLayout } from "./layout";
import {
  LIGHTING_TARGET_LUX,
  lightingUseFor,
  planLumens,
  type LumenPlan,
} from "./lumen-method";
import { GENERIC_BEAM_DEG } from "./photometry";
import { computeIsolux } from "./point-by-point";

export const DEFAULT_FIXTURE_LUMENS = 600;
/** Apparecchio generico: ~100 lm/W. Non è un dato di catalogo. */
export const DEFAULT_FIXTURE_WATTS = 6;
const MAX_FIXTURES_PER_ROOM = 60;

export type RoomLightingSettings = {
  use: RoomTone;
  targetLux: number;
  fixtureLumens: number;
  fixtureWatts: number;
  fixtureBeamDeg: number;
  /** Articolo di catalogo scelto; assente = apparecchio generico. */
  productId?: string;
};

/** Scelte della stanza con i default: uso dedotto dal nome, lux dalla tabella. */
export function roomLightingSettings(
  project: Pick<Project, "lightingRooms">,
  room: Pick<Room, "id" | "name" | "usage">,
): RoomLightingSettings {
  const saved = project.lightingRooms?.[room.id];
  const use = saved?.use ?? lightingUseFor(room.name, room.usage);
  return {
    use,
    targetLux: saved?.targetLux ?? LIGHTING_TARGET_LUX[use],
    fixtureLumens: saved?.fixtureLumens ?? DEFAULT_FIXTURE_LUMENS,
    fixtureWatts: saved?.fixtureWatts ?? DEFAULT_FIXTURE_WATTS,
    fixtureBeamDeg: saved?.fixtureBeamDeg ?? GENERIC_BEAM_DEG,
    productId: saved?.productId,
  };
}

export function roomLumenPlan(
  room: Room,
  settings: RoomLightingSettings,
): LumenPlan {
  return planLumens({
    areaM2: room.netAreaM2,
    perimeterM: room.perimeterM,
    ceilingM: roomCeilingHeightM(room),
    targetLux: settings.targetLux,
    fixtureLumens: settings.fixtureLumens,
  });
}

/** Salva le scelte della stanza (chiave assente = invariata, undefined = torna al default). */
export function setRoomLightingSettings(
  project: Project,
  roomId: string,
  patch: Partial<RoomLightingSettings>,
): Project {
  if (!project.rooms.some((room) => room.id === roomId))
    throw new Error("Stanza inesistente.");
  const merged = { ...project.lightingRooms?.[roomId], ...patch };
  return {
    ...project,
    lightingRooms: { ...project.lightingRooms, [roomId]: merged },
  };
}

/**
 * Sostituisce gli apparecchi della stanza con la disposizione più rada che,
 * calcolata punto per punto, raggiunge l'illuminamento medio richiesto. Il
 * metodo del flusso dà solo l'interasse massimo e il minimo prudente: con
 * fasci stretti il punto per punto richiede meno apparecchi.
 */
export function proposeRoomLighting(project: Project, roomId: string): Project {
  const room = project.rooms.find((item) => item.id === roomId);
  if (!room) throw new Error("Stanza inesistente.");
  if (room.geometryStatus !== "closed")
    throw new Error("La stanza non ha una geometria chiusa.");
  const settings = roomLightingSettings(project, room);
  const plan = roomLumenPlan(room, settings);
  const elevationM = roomCeilingHeightM(room);
  let points: Point[] = [];
  for (let wanted = 1; wanted <= MAX_FIXTURES_PER_ROOM; wanted++) {
    const layout = gridLayout(room.polygon, wanted, plan.maxSpacingM);
    if (layout.length === points.length) continue;
    points = layout;
    const field = computeIsolux({
      polygon: room.polygon,
      ceilingM: elevationM,
      areaM2: room.netAreaM2,
      perimeterM: room.perimeterM,
      stepM: 0.5,
      fixtures: points.map((point) => ({
        x: point.x,
        y: point.y,
        elevationM,
        lumens: settings.fixtureLumens,
        beamDeg: settings.fixtureBeamDeg,
      })),
    });
    if (field.meanLux >= settings.targetLux) break;
  }
  const cleared = removeRoomLighting(project, roomId);
  return {
    ...cleared,
    lightingFixtures: [
      ...(cleared.lightingFixtures ?? []),
      ...points.map((position) => ({
        id: crypto.randomUUID(),
        roomId,
        floorId: room.floorId,
        position,
        elevationM,
        lumens: settings.fixtureLumens,
        watts: settings.fixtureWatts,
        beamDeg: settings.fixtureBeamDeg,
        ...(settings.productId ? { productId: settings.productId } : {}),
      })),
    ],
  };
}

export function removeRoomLighting(project: Project, roomId: string): Project {
  if (!project.lightingFixtures?.some((item) => item.roomId === roomId))
    return project;
  return {
    ...project,
    lightingFixtures: project.lightingFixtures.filter(
      (item) => item.roomId !== roomId,
    ),
  };
}

/** Campo di illuminamento punto per punto degli apparecchi posati nella stanza. */
export function roomIsolux(project: Project, room: Room) {
  const fixtures = (project.lightingFixtures ?? []).filter(
    (item) => item.roomId === room.id,
  );
  if (!fixtures.length) return null;
  return computeIsolux({
    polygon: room.polygon,
    ceilingM: roomCeilingHeightM(room),
    areaM2: room.netAreaM2,
    perimeterM: room.perimeterM,
    fixtures: fixtures.map((item) => ({
      x: item.position.x,
      y: item.position.y,
      elevationM: item.elevationM,
      lumens: item.lumens,
      beamDeg: item.beamDeg,
    })),
  });
}

/** Stato degli apparecchi già posati nella stanza rispetto al target. */
export function roomLightingSummary(project: Project, room: Room) {
  const settings = roomLightingSettings(project, room);
  const plan = roomLumenPlan(room, settings);
  const fixtures = (project.lightingFixtures ?? []).filter(
    (item) => item.roomId === room.id,
  );
  const watts = fixtures.reduce((sum, item) => sum + item.watts, 0);
  const field = roomIsolux(project, room);
  return {
    settings,
    plan,
    field,
    count: fixtures.length,
    lumens: fixtures.reduce((sum, item) => sum + item.lumens, 0),
    watts,
    wattsPerM2: watts / room.netAreaM2,
    meetsTarget: !!field && field.meanLux >= settings.targetLux,
  };
}
