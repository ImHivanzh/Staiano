import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseProject } from "@/services/project/format";
import { pointInPolygon } from "../geometry/primitives";
import { footprintCorners } from "../geometry/footprint";
import { ductRoute } from "./routes";
import { machinePlenum } from "./placement";

/**
 * Progetto reale con la selezione stanze sul plenum macchina (solo la stanza
 * del plenum): il flessibile non entra nelle stanze non scelte e non cammina
 * nella metà del muro che appartiene alla stanza accanto. La fixture è locale
 * e gitignored.
 */
const file = "tmp/celentano-live.hvacproj";

it.skipIf(!existsSync(file))(
  "i flessibili restano nella stanza scelta e nella propria metà del muro",
  () => {
    const base = parseProject(JSON.parse(readFileSync(file, "utf8")));
    const project = structuredClone(base);
    project.plenums = project.plenums.map((plenum) =>
      plenum.attachmentId && plenum.roomId
        ? { ...plenum, routeRoomIds: [plenum.roomId] }
        : plenum,
    );
    const floorId = project.floors[0].id;
    const rooms = project.rooms.filter((room) => room.floorId === floorId);
    const walls = project.walls
      .filter((wall) => wall.floorId === floorId)
      .map((wall) => {
        const dx = wall.end.x - wall.start.x,
          dy = wall.end.y - wall.start.y,
          length = Math.hypot(dx, dy);
        return {
          rooms: rooms
            .filter((room) => room.wallIds.includes(wall.id))
            .map((room) => room.id),
          center: {
            x: (wall.start.x + wall.end.x) / 2,
            y: (wall.start.y + wall.end.y) / 2,
          },
          normal: { x: -dy / length, y: dx / length },
          length,
          thickness: wall.thickness,
          angle: Math.atan2(dy, dx),
        };
      });
    let checked = 0;
    const failures: string[] = [];
    for (const duct of (project.ducts ?? []).filter(
      (item) => item.kind === "flexible" && item.terminalId,
    )) {
      const terminal = project.airTerminals.find(
        (item) => item.id === duct.terminalId,
      );
      if (!terminal) continue;
      const machine = machinePlenum(project, duct.systemId, terminal.use);
      const body = project.plenums.find((item) => item.id === duct.plenumId);
      const selected = new Set<string>(
        [
          ...(machine?.routeRoomIds ?? []),
          ...(body?.routeRoomIds ?? []),
        ].filter(Boolean),
      );
      if (!selected.size) continue;
      const allowed = new Set(
        [...selected, machine?.roomId, terminal.roomId].filter(
          (id): id is string => !!id,
        ),
      );
      const route = ductRoute(project, duct);
      if (route.length < 2) continue;
      checked++;
      const start = route[0],
        end = route.at(-1)!;
      const samples = route
        .flatMap((point, index) => {
          const before = route[index - 1];
          if (!before) return [point];
          const steps = Math.max(
            1,
            Math.ceil(Math.hypot(point.x - before.x, point.y - before.y) / 0.1),
          );
          return Array.from({ length: steps }, (_, step) => ({
            x: before.x + ((point.x - before.x) * step) / steps,
            y: before.y + ((point.y - before.y) * step) / steps,
          }));
        })
        // I raccordi dei collari stanno a filo del corpo: non contano come muro.
        .filter(
          (point) =>
            Math.hypot(point.x - start.x, point.y - start.y) > 0.35 &&
            Math.hypot(point.x - end.x, point.y - end.y) > 0.35,
        );
      const outside = rooms
        .filter(
          (room) =>
            !allowed.has(room.id) &&
            samples.some((point) => pointInPolygon(point, room.polygon)),
        )
        .map((room) => room.name);
      if (outside.length)
        failures.push(`${duct.id}: entra in ${outside.join(", ")}`);
      for (const wall of walls) {
        const foreign = rooms.filter(
          (room) => !allowed.has(room.id) && wall.rooms.includes(room.id),
        );
        const own = rooms.filter(
          (room) => allowed.has(room.id) && wall.rooms.includes(room.id),
        );
        if (!foreign.length || !own.length) continue;
        for (const room of foreign) {
          const side = Math.sign(
            (room.centroid.x - wall.center.x) * wall.normal.x +
              (room.centroid.y - wall.center.y) * wall.normal.y,
          );
          if (!side) continue;
          const half = footprintCorners(
            {
              x: wall.center.x + (wall.normal.x * side * wall.thickness) / 4,
              y: wall.center.y + (wall.normal.y * side * wall.thickness) / 4,
            },
            wall.length,
            wall.thickness / 2,
            wall.angle,
          );
          if (samples.some((point) => pointInPolygon(point, half)))
            failures.push(`${duct.id}: nel muro di ${room.name}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(failures).toEqual([]);
  },
  // Isolato misura ~84 s; sotto carico parallelo della suite sfora i 120 s.
  300_000,
);
