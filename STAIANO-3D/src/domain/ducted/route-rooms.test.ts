import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { projectSchema } from "@/schemas/project";
import { ductRoute } from "./routes";
import { machinePlenum } from "./placement";
import { pointInPolygon } from "../geometry/primitives";

/**
 * Caso reale EDIL (stessa pianta di Salone/Camera/Disimpegno): scelte le stanze
 * del percorso sul plenum macchina, i flessibili non devono entrare nelle altre.
 * La fixture è locale e gitignored: in CI il test si salta.
 */
const file = "tmp/edil/project.hvacproj";

it.skipIf(!existsSync(file))(
  "i flessibili restano nelle stanze scelte anche se la bocchetta è fuori elenco",
  () => {
    const base = projectSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    const flexible = (base.ducts ?? []).filter(
      (duct) => duct.kind === "flexible" && duct.terminalId,
    );
    // Plenum macchina con più stacchi: quello che nella pianta reale serve più
    // stanze ed è il caso della segnalazione.
    const plenum = base.plenums
      .filter((item) => {
        if (!item.attachmentId || (item.portCount ?? 1) < 3) return false;
        const use = item.use;
        return flexible.some(
          (duct) =>
            machinePlenum(base, duct.systemId, use)?.id === item.id,
        );
      })
      .sort(
        (a, b) =>
          flexible.filter(
            (duct) => machinePlenum(base, duct.systemId, b.use)?.id === b.id,
          ).length -
          flexible.filter(
            (duct) => machinePlenum(base, duct.systemId, a.use)?.id === a.id,
          ).length,
      )[0];
    expect(plenum).toBeDefined();
    // Solo la stanza del plenum: quella della bocchetta si aggiunge da sola.
    const project = structuredClone(base);
    project.plenums = project.plenums.map((item) =>
      item.id === plenum.id ? { ...item, routeRoomIds: [item.roomId!] } : item,
    );
    const ducts = (project.ducts ?? []).filter(
      (duct) =>
        duct.kind === "flexible" &&
        duct.terminalId &&
        machinePlenum(project, duct.systemId, plenum.use)?.id === plenum.id,
    );
    expect(ducts.length).toBeGreaterThan(1);
    for (const duct of ducts) {
      const terminal = project.airTerminals.find(
        (item) => item.id === duct.terminalId,
      )!;
      const route = ductRoute(project, duct);
      expect(route.length, duct.id).toBeGreaterThanOrEqual(2);
      const allowed = new Set([
        plenum.roomId!,
        project.plenums.find((item) => item.id === duct.plenumId)?.roomId,
        terminal.roomId,
      ]);
      // I waypoint sono fitti ma non garantiscono il campionamento del tratto:
      // si controlla anche la tratta retta fra due punti, ogni 15 cm.
      const samples = route.flatMap((point, index) => {
        const before = route[index - 1];
        if (!before) return [point];
        const steps = Math.max(
          1,
          Math.ceil(
            Math.hypot(point.x - before.x, point.y - before.y) / 0.15,
          ),
        );
        return Array.from({ length: steps }, (_, step) => ({
          x: before.x + ((point.x - before.x) * step) / steps,
          y: before.y + ((point.y - before.y) * step) / steps,
        }));
      });
      const outside = project.rooms
        .filter(
          (room) =>
            !allowed.has(room.id) &&
            samples.some((point) => pointInPolygon(point, room.polygon)),
        )
        .map((room) => room.name);
      expect(outside, duct.id).toEqual([]);
    }
  },
  120_000,
);
