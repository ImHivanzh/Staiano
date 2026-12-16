import type { Pillar, Point, Project } from "@/schemas/project";
import { syncAttachedPlenums } from "@/domain/ducted/attached-plenums";
import { minimumCeilingHeightM } from "./ceilings";
import { isCasing, pillarFootprint } from "./pillars";
import { roomWallSpan } from "./placement";
import { add, distance, pointInPolygon, projection, scale } from "./primitives";

/** Bocchetta appoggiata al fronte della cassa: centro a 20 mm più mezza profondità. */
const TOUCH_M = 0.08;

/** Il finto pilastro che porta la bocchetta a parete, se c'è. */
export function terminalCasing(
  project: Project,
  terminal: Project["airTerminals"][number],
): Pillar | undefined {
  if (terminal.mounting !== "wall") return undefined;
  return (project.pillars ?? []).find((pillar) => {
    if (pillar.floorId !== terminal.floorId || !isCasing(pillar)) return false;
    const ring = pillarFootprint(pillar);
    const reach = (terminal.depthMm ?? 0) / 2000 + TOUCH_M;
    return (
      pointInPolygon(terminal.position, ring) ||
      ring.some(
        (a, i) =>
          distance(
            terminal.position,
            projection(terminal.position, a, ring[(i + 1) % ring.length]),
          ) <= reach,
      )
    );
  });
}

/** Parete più vicina al punto, vista da una stanza: asse, verso interno, lunghezza. */
function wallFrame(project: Project, floorId: string, point: Point) {
  const frames = project.rooms
    .filter((room) => room.floorId === floorId)
    .flatMap((room) =>
      project.walls
        .filter((wall) => room.wallIds.includes(wall.id))
        .flatMap((wall) => {
          const span = roomWallSpan(room, wall);
          if (!span?.lengthM) return [];
          const tangent = scale(
            { x: span.end.x - span.start.x, y: span.end.y - span.start.y },
            1 / span.lengthM,
          );
          let inward = { x: -tangent.y, y: tangent.x };
          const mid = scale(add(span.start, span.end), 0.5);
          if (!pointInPolygon(add(mid, scale(inward, 0.05)), room.polygon))
            inward = scale(inward, -1);
          const gap = distance(point, projection(point, span.start, span.end));
          const inRoom = pointInPolygon(point, room.polygon);
          return [{ room, wallId: wall.id, span, tangent, inward, gap, inRoom }];
        }),
    )
    // Il punto sceglie prima la stanza in cui sta: un muro condiviso ha due facce.
    .sort((a, b) => Number(b.inRoom) - Number(a.inRoom) || a.gap - b.gap);
  return frames[0];
}

/**
 * Sposta la bocchetta insieme al finto pilastro che la porta: la coppia scorre
 * lungo la parete mantenendo le distanze fra loro. Null se il punto sta su
 * un'altra parete: lì la bocchetta si stacca e la cassa resta.
 */
export function moveTerminalWithCasing(
  project: Project,
  terminalId: string,
  casing: Pillar,
  target: Point,
): Project | null {
  const terminal = project.airTerminals.find((t) => t.id === terminalId)!;
  const from = wallFrame(project, terminal.floorId, casing.position);
  const to = wallFrame(project, terminal.floorId, target);
  if (!from || !to || from.wallId !== to.wallId) return null;
  const local = (p: Point) => {
    const d = { x: p.x - from.span.start.x, y: p.y - from.span.start.y };
    return {
      along: d.x * from.tangent.x + d.y * from.tangent.y,
      out: d.x * from.inward.x + d.y * from.inward.y,
    };
  };
  const oldCasing = local(casing.position),
    oldTerminal = local(terminal.position);
  const halfM = casing.widthMm / 2000;
  const wanted =
    (target.x - to.span.start.x) * to.tangent.x +
    (target.y - to.span.start.y) * to.tangent.y;
  // Il limite vale per la cassa: la bocchetta può stare fuori dal suo centro.
  const offset = oldCasing.along - oldTerminal.along;
  const center = Math.max(
    halfM,
    Math.min(to.span.lengthM - halfM, wanted + offset),
  );
  const at = (along: number, out: number) =>
    add(add(to.span.start, scale(to.tangent, along)), scale(to.inward, out));
  // Stessa parete vista dall'altra stanza: la cassa resta sul suo lato.
  if (to.room.id !== from.room.id) return null;
  const shift = center - oldCasing.along;
  const riders = new Set(
    project.airTerminals
      .filter((t) => terminalCasing(project, t)?.id === casing.id)
      .map((t) => t.id),
  );
  if (project.airTerminals.some((t) => riders.has(t.id) && t.locked))
    throw new Error("Sbloccare le bocchette del finto pilastro prima.");
  return syncAttachedPlenums({
    ...project,
    pillars: project.pillars!.map((p) =>
      p.id === casing.id
        ? {
            ...p,
            position: at(center, oldCasing.out),
          }
        : p,
    ),
    airTerminals: project.airTerminals.map((t) => {
      if (!riders.has(t.id)) return t;
      const old = local(t.position);
      return { ...t, position: at(old.along + shift, old.out) };
    }),
  });
}

/** I finti pilastri che arrivavano al controsoffitto lo seguono alla nuova quota. */
export function followCeiling(
  before: Project,
  after: Project,
  roomId: string,
): Project {
  const old = before.rooms.find((r) => r.id === roomId);
  const room = after.rooms.find((r) => r.id === roomId);
  if (!old || !room || !after.pillars?.length) return after;
  return {
    ...after,
    pillars: after.pillars.map((pillar) => {
      if (
        pillar.locked ||
        !isCasing(pillar) ||
        pillar.floorId !== room.floorId ||
        !pointInPolygon(pillar.position, room.polygon)
      )
        return pillar;
      const ring = pillarFootprint(pillar);
      const was = minimumCeilingHeightM(before, old, ring);
      const now = minimumCeilingHeightM(after, room, ring);
      // Una cassa bassa (mensola) resta dov'è.
      return was > 0 && now > 0 && pillar.heightMm / 1000 >= was - 0.05
        ? { ...pillar, heightMm: Math.round(now * 1000) }
        : pillar;
    }),
  };
}
