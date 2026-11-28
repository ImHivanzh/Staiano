import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { projectSchema } from "@/schemas/project";
import type { Project } from "@/schemas/project";
import { decodeProject, parseProject } from "@/services/project/format";
import { freezeComputedRoutes } from "./freeze-routes";
import { flexibleDuctCurve } from "./flexible-curve";
import { ductLength, ductPathHits, ductRoute } from "./routes";
import { attachedPlenumPorts, plenumConnectionSide } from "./attached-plenums";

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

/**
 * Congelare un percorso deve restituire lo stesso tubo: è il presupposto per
 * non ricalcolarlo più a ogni apertura. Si confronta il percorso memorizzato
 * con quello automatico ricalcolato sulla stessa geometria.
 */
for (const fixture of [file, pairFile])
  it.skipIf(!existsSync(fixture))(
    `il percorso congelato coincide con quello calcolato (${fixture})`,
    () => {
      // `parseProject` apre senza congelare: il confronto è fra il percorso
      // automatico prima e il percorso memorizzato dopo, sulla stessa geometria.
      const opened = parseProject(
        JSON.parse(readFileSync(fixture, "utf8")),
      ) as Project;
      const frozen = freezeComputedRoutes(opened);
      const changed = (opened.ducts ?? []).filter(
        (duct) =>
          duct.kind === "flexible" &&
          duct.routing === "orthogonal" &&
          frozen.ducts?.find((item) => item.id === duct.id)?.routing ===
            "manual",
      );
      expect(changed.length).toBeGreaterThan(0);
      const wrong: string[] = [];
      for (const duct of changed) {
        const keptDuct = frozen.ducts!.find((item) => item.id === duct.id)!;
        const automatic = ductRoute(opened, duct);
        const kept = ductRoute(frozen, keptDuct);
        if (automatic.length !== kept.length) {
          wrong.push(`${duct.id}: punti ${automatic.length} vs ${kept.length}`);
          continue;
        }
        const gap = automatic.reduce(
          (worst, point, index) =>
            Math.max(
              worst,
              Math.hypot(
                point.x - kept[index].x,
                point.y - kept[index].y,
                point.elevationM - kept[index].elevationM,
              ),
            ),
          0,
        );
        if (gap > 1e-6) wrong.push(`${duct.id}: scarto ${gap.toFixed(4)}`);
        if (!flexibleDuctCurve(kept, duct.diameterMm ?? 160, duct.flexibleProductId))
          wrong.push(`${duct.id}: curva non costruibile`);
      }
      expect(wrong, wrong.join(" | ")).toHaveLength(0);
    },
    180_000,
  );

/** Asse del collare (normale della faccia del plenum), in coordinate mondo. */
function collarAxis(rotation: number, side: string) {
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  switch (side) {
    case "front":
      return { x: -s, y: c, z: 0 };
    case "rear":
      return { x: s, y: -c, z: 0 };
    case "right":
      return { x: c, y: s, z: 0 };
    case "left":
      return { x: -c, y: -s, z: 0 };
    case "top":
      return { x: 0, y: 0, z: 1 };
    default:
      return { x: 0, y: 0, z: -1 };
  }
}

/**
 * Il tubo deve infilarsi sul collare dritto per asse: il raggio esterno del
 * flessibile è più largo del collare, quindi un ingresso obliquo lascia il
 * collare scoperto da un lato e in 3D sembra che il tubo non sia collegato.
 * Il tratto assiale deve coprire almeno `COLLAR_COVER_M` (56 mm) usato dal
 * viewer per infilare il tubo sul collare.
 */
for (const fixture of [file, pairFile])
  it.skipIf(!existsSync(fixture))(
    `i flessibili entrano nei collari lungo l'asse (${fixture})`,
    () => {
      const project = decodeProject(readFileSync(fixture, "utf8")) as Project;
      const wrong: string[] = [];
      for (const duct of project.ducts ?? []) {
        if (duct.kind !== "flexible") continue;
        const plenum = project.plenums.find((p) => p.id === duct.plenumId);
        if (!plenum) continue;
        const index = Number(duct.branchId?.split(":").at(-1) ?? 0);
        const mouth = attachedPlenumPorts(project, plenum)[index];
        const route = ductRoute(project, duct);
        if (!mouth) {
          wrong.push(`${duct.id}: collare ${index} mancante`);
          continue;
        }
        if (route.length < 2) {
          wrong.push(`${duct.id}: percorso assente`);
          continue;
        }
        const axis = collarAxis(
          plenum.rotation,
          plenumConnectionSide(project, plenum, index),
        );
        const last = route.at(-1)!;
        const before = route.at(-2)!;
        const leg = {
          x: last.x - before.x,
          y: last.y - before.y,
          z: last.elevationM - before.elevationM,
        };
        const legLength = Math.hypot(leg.x, leg.y, leg.z);
        const cos = -(
          (leg.x * axis.x + leg.y * axis.y + leg.z * axis.z) /
          (legLength || 1)
        );
        const angle = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
        // Tratto assiale: proiezione sul verso del collare, così vale anche per
        // gli stacchi superiori/inferiori (asse verticale).
        const axial =
          (before.x - mouth.x) * axis.x +
          (before.y - mouth.y) * axis.y +
          (before.elevationM - mouth.elevationM) * axis.z;
        // Un percorso che non si riesce nemmeno a curvare sparisce dalla scena:
        // col nuovo raccordo assiale non deve succedere su un progetto reale.
        if (!flexibleDuctCurve(route, duct.diameterMm ?? 160, duct.flexibleProductId))
          wrong.push(`${duct.id}: curva non costruibile`);
        if (angle > 2 || axial < 0.05)
          wrong.push(
            `${duct.id}: ${angle.toFixed(0)}deg, tratto ${axial.toFixed(3)}m`,
          );
      }
      expect(wrong, wrong.join(" | ")).toHaveLength(0);
    },
    120_000,
  );

