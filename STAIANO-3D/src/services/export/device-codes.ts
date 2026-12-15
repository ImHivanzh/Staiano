import type { Project } from "@/schemas/project";

/** Stable within a project snapshot, independent of the selected floor. */
export function deviceCodes(project: Project): Map<string, string> {
  const codes = new Map<string, string>();
  project.radiators.forEach((d, i) => codes.set(d.id, `RAD${i + 1}`));
  project.fanCoils?.forEach((d, i) => codes.set(d.id, `FC${i + 1}`));
  // Comandi a parete: solo mappa codici per etichette, nessuna riga BOM.
  project.wallControls?.forEach((d, i) => codes.set(d.id, `CW${i + 1}`));
  let supply = 0,
    returning = 0,
    indoor = 0;
  project.airTerminals.forEach((d) =>
    codes.set(d.id, d.use === "supply" ? `M${++supply}` : `R${++returning}`),
  );
  project.hvacSystems.forEach((s, i) => {
    codes.set(s.id, `HVAC${i + 1}`);
    s.indoorUnits.forEach((d) => codes.set(d.id, `UI${++indoor}`));
    if (s.outdoorUnit) codes.set(s.outdoorUnit.id, `UE${i + 1}`);
  });
  project.plenums.forEach((pl, i) => codes.set(pl.id, `PL${i + 1}`));
  {
    let pillars = 0,
      beams = 0;
    const chains = new Map<string, string>();
    for (const c of project.pillars ?? []) {
      if (c.kind !== "beam") {
        codes.set(c.id, `PIL${++pillars}`);
        continue;
      }
      // Falsa trave continua: un solo TRV per tutti i segmenti della catena.
      const shared = c.chainId ? chains.get(c.chainId) : undefined;
      const code = shared ?? `TRV${++beams}`;
      if (c.chainId && !shared) chains.set(c.chainId, code);
      codes.set(c.id, code);
    }
  }
  project.ducts?.forEach((c, i) => codes.set(c.id, `CAN${i + 1}`));
  project.hydronicSystems?.forEach((s, i) => {
    codes.set(s.id, `IDR${i + 1}`);
    codes.set(s.outdoorUnit.id, `PDC${i + 1}`);
  });
  project.floorHeatingSystems?.forEach((row, i) =>
    codes.set(row.id, `SF${i + 1}`),
  );
  return codes;
}
