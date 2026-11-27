import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { projectSchema } from "@/schemas/project";
import { ductLength, ductPathHits, ductRoute } from "./routes";

/**
 * Caso reale EDIL GENERALI: dodici flessibili con collari alla stessa quota.
 * La fixture è locale e gitignored: in CI il test si salta.
 */
const file = "tmp/edil/project.hvacproj";

it.skipIf(!existsSync(file))(
  "i flessibili del progetto EDIL scelgono il percorso semplice e restano in piano",
  () => {
    const project = projectSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    const ducts = project.ducts ?? [];
    expect(ducts).toHaveLength(12);
    const hits: string[] = [];
    for (const duct of ducts) {
      const route = ductRoute(project, duct);
      expect(route.length, duct.id).toBeGreaterThanOrEqual(2);
      if (ductPathHits(project, duct)) hits.push(duct.id);
      const straight = Math.hypot(
        route.at(-1)!.x - route[0].x,
        route.at(-1)!.y - route[0].y,
      );
      const length = ductLength(route, duct.diameterMm ?? 145) ?? 0;
      expect(length / straight, duct.id).toBeLessThanOrEqual(1.6);
    }
    // Nessun contatto, né fra rami gemelli né con corpi: i due rami dello
    // stesso terminale escono paralleli dal plenum.
    expect(hits, hits.join(",")).toHaveLength(0);
    // Il ramo che prima faceva il gancio a est: ora esce dal collare per il
    // tratto minimo, corre quasi dritto e resta alla quota dei due collari.
    const hooked = ducts.find((duct) => duct.id.startsWith("a0a746fb"))!;
    const route = ductRoute(project, hooked);
    const elevations = route.map((point) => point.elevationM);
    expect(Math.max(...elevations) - Math.min(...elevations)).toBeLessThan(0.15);
    expect(route[1].x - route[0].x).toBeLessThanOrEqual(0.4);
    expect(route.every((point) => point.x > 10.2)).toBe(true);
  },
  120_000,
);

/**
 * Secondo caso reale EDIL (ramo gemello sullo stesso plenum, con la parete
 * subito dietro i collari): la fixture è locale e gitignored.
 */
const pairFile = "tmp/edil/project2.hvacproj";

it.skipIf(!existsSync(pairFile))(
  "i due rami gemelli restano su corsie separate fino ai collari",
  () => {
    const project = projectSchema.parse(
      JSON.parse(readFileSync(pairFile, "utf8")),
    );
    const byPlenum = new Map<
      string,
      NonNullable<typeof project.ducts>
    >();
    for (const duct of project.ducts ?? []) {
      if (!duct.plenumId) continue;
      const list = byPlenum.get(duct.plenumId) ?? [];
      list.push(duct);
      byPlenum.set(duct.plenumId, list);
    }
    const twins = [...byPlenum.values()].find((list) => list.length === 2);
    expect(twins).toBeDefined();
    for (const duct of twins!) {
      expect(ductPathHits(project, duct), duct.id).toBe(false);
      expect(ductRoute(project, duct).length, duct.id).toBeGreaterThanOrEqual(2);
    }
  },
  120_000,
);
