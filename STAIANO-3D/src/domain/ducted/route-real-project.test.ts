import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { parseProject } from "@/services/project/format";
import { syncAttachedPlenums } from "./attached-plenums";
import { healManualRoutes } from "./heal-routes";
import { ductLength, ductPathHits, ductRoute } from "./routes";

/**
 * Caso reale CELENTANO: il flessibile lungo veniva accettato come cappio da
 * 8,73 m (2,01x) perché il ramo diretto veniva scartato per una piega sul
 * collare. La fixture è locale e gitignored: in CI il test si salta.
 */
const file = "tmp/celentano-live.hvacproj";

it.skipIf(!existsSync(file))(
  "il flessibile lungo prende la corsia corta, non il cappio a ovest",
  () => {
    const base = parseProject(JSON.parse(readFileSync(file, "utf8")));
    const project = syncAttachedPlenums(base);
    const duct = project
      .ducts!.find((item) => item.id.startsWith("835c735e"))!;
    const route = ductRoute(project, duct);
    const a = route[0],
      b = route.at(-1)!;
    const straight = Math.hypot(b.x - a.x, b.y - a.y);
    const length = ductLength(route, duct.diameterMm ?? 145) ?? 0;
    expect(length / straight).toBeLessThanOrEqual(1.5);
    // Il giro vecchio scendeva nel corridoio ovest (x ≈ 9,73): il percorso
    // diretto resta a est della macchina.
    expect(route.every((point) => point.x > 10.2)).toBe(true);
    expect(ductPathHits(project, duct)).toBe(false);
  },
  // Isolato misura ~60 s; sotto carico parallelo della suite sfora i 120 s.
  300_000,
);

it.skipIf(!existsSync(file))(
  "alla riapertura scarta il percorso manuale stantio più lungo",
  () => {
    const base = parseProject(JSON.parse(readFileSync(file, "utf8")));
    const healed = healManualRoutes(base);
    const stale = healed.ducts!.find((item) =>
      item.id.startsWith("10c9de73"),
    )!;
    // Il vecchio waypoint faceva un cappio e collideva: torna la proposta.
    expect(stale.routing).toBe("orthogonal");
    expect(stale.waypoints).toHaveLength(0);
  },
  // L'heal sul progetto reale misura ~125 s (router + collisioni): 120 s
  // non bastano in modo stabile.
  300_000,
);
