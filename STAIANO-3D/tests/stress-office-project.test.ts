import { expect, it } from "vitest";
import { projectSchema } from "@/schemas/project";
import { stressOfficeProject } from "./stress-office-project";

// Quattro ambienti bastano a coprire il generatore; il file grande (20)
// si produce con scripts/verification/stress-office.ts, non a ogni suite.
it("il generatore d'ufficio produce canali con percorso salvato", () => {
  const p = projectSchema.parse(stressOfficeProject({ rooms: 4 }));
  const ducts = p.ducts ?? [];
  const flexible = ducts.filter((duct) => duct.kind === "flexible");
  expect(p.rooms).toHaveLength(4);
  expect(p.hvacSystems.filter((s) => s.type === "ducted")).toHaveLength(4);
  expect(flexible.length).toBeGreaterThanOrEqual(8);
  for (const duct of flexible) {
    expect(duct.locked, duct.id).toBe(false);
    expect(duct.routing, duct.id).toBe("manual");
    expect(duct.waypoints.length, duct.id).toBeGreaterThan(0);
  }
}, 600000);

// Stanze su due file con il muro in comune: qui la ricerca del percorso
// proponeva un waypoint sotto il pavimento (quota negativa rifiutata dallo schema).
it("con i muri in comune nessun waypoint scende sotto il pavimento", () => {
  const p = projectSchema.parse(stressOfficeProject({ rooms: 6, gap: 0 }));
  const negative = (p.ducts ?? []).flatMap((duct) =>
    (duct.waypoints ?? []).filter((point) => point.elevationM < 0),
  );
  expect(negative).toEqual([]);
}, 600000);
