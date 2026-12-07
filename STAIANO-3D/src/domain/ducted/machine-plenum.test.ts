import { describe, expect, it } from "vitest";
import {
  hvacCatalog,
  hvacCatalogAtVersion,
  hvacDischargeConnection,
} from "@/domain/catalogs/hvac";
import { machinePlenumGeometry, portMouthMm } from "./machine-plenum";
import { flexibleDuctInsulationMm } from "@/domain/catalogs/flexible-ducts";
import type { ManualDuctedMachine } from "@/schemas/project";
import type { PlenumBranch } from "./plenum";
function branch(
  id: string,
  diameterMm: number | null,
  verified = true,
): PlenumBranch {
  return {
    id,
    roomId: id,
    roomName: id,
    pointIndex: 0,
    terminalIds: [id],
    terminalModels: [id],
    airflowM3h: 100,
    minimumDiameterMm: diameterMm,
    diameterMm,
    velocityMs: 2,
    verified,
  };
}
describe("raccordi macchina e plenum su misura", () => {
  it("documenta tutti21 raccordi senza usare larghezza carter", () => {
    expect(hvacCatalog.products).toHaveLength(21);
    for (const machine of hvacCatalog.products) {
      const c = hvacDischargeConnection(machine)!;
      expect(c.connectionWidthMm).toBeLessThan(machine.widthMm!);
      expect(c.connectionHeightMm).toBeLessThan(machine.heightMm!);
      expect(c.sourceMetadata.sha256).toHaveLength(64);
      expect(c.sourceMetadata.page).toBeGreaterThan(0);
    }
    const gree = hvacCatalog.products.find(
      (p) => p.indoorModel === "GUD35PS1/A-S",
    )!;
    expect(hvacDischargeConnection(gree)).toMatchObject({
      connectionWidthMm: 585,
      connectionHeightMm: 122,
    });
    const mitsu = hvacCatalog.products.find(
      (p) => p.indoorModel === "PEAD-M100JA2",
    )!;
    expect(hvacDischargeConnection(mitsu)).toMatchObject({
      connectionWidthMm: 1360,
      connectionHeightMm: 178,
      collarDepthMm: 15,
    });
  });
  it("preserva prestazioni del catalogo storico aggiungendo soltanto disegno identico modello", () => {
    const old = hvacCatalogAtVersion("2026-10-03-hvac-9505613a27bb")!;
    expect(old).not.toBeNull();
    expect(old.products[0].dischargeConnection).toBeUndefined();
    expect(hvacDischargeConnection(old.products[0])?.connectionWidthMm).toBe(
      860,
    );
    expect(old.products[0].airflowOptions[1].airflowM3h).toBe(720);
    expect(
      hvacDischargeConnection({
        ...old.products[0],
        indoorModel: "UNPUBLISHED",
      }),
    ).toBeNull();
  });
  it("non inventa altezza libera Daikin o foratura non quotata", () => {
    for (const machine of hvacCatalog.products.filter(
      (p) => p.manufacturer === "Daikin",
    )) {
      const c = hvacDischargeConnection(machine)!;
      expect(c.dimensionBasis).toBe("flangeMountingSpan");
      expect(c.clearOpeningHeightMm).toBeNull();
      expect(c.holePattern).toBeNull();
      const g = machinePlenumGeometry([branch("a", 145)], machine);
      expect(g.issues.join(" ")).toContain("altezza netta");
    }
  });
  it("dispone tutti gli stacchi reali mantenendo margini, distanza e raccordo15°", () => {
    for (const machine of hvacCatalog.products) {
      const branches = Array.from({ length: 17 }, (_, i) =>
        branch(String(i), [145, 198, 250][i % 3]),
      );
      const g = machinePlenumGeometry(branches, machine);
      expect(g.status).toBe("proposed");
      expect(g.ports).toHaveLength(17);
      const edge = g.settings.edgeClearanceMm;
      // Face-plane coordinate across the collar: X on the front, Z on the sides.
      const across = (p: (typeof g.ports)[number]) =>
        p.face
          ? p.centerMm[2] - g.transitionDepthMm! - g.boxDepthMm! / 2
          : p.centerMm[0];
      for (const p of g.ports) {
        expect(Math.abs(across(p)) + p.diameterMm / 2).toBeLessThanOrEqual(
          (p.face ? g.boxDepthMm! : g.bodyWidthMm!) / 2 - edge + 1e-7,
        );
        expect(Math.abs(p.centerMm[1]) + p.diameterMm / 2).toBeLessThanOrEqual(
          g.bodyHeightMm! / 2 - g.settings.edgeClearanceMm + 1e-7,
        );
      }
      const minimumGap = Math.max(
        g.settings.portClearanceMm,
        2 * flexibleDuctInsulationMm(),
      );
      for (let i = 0; i < g.ports.length; i++)
        for (let j = i + 1; j < g.ports.length; j++) {
          const a = g.ports[i],
            b = g.ports[j];
          if (a.face !== b.face) continue;
          expect(
            Math.hypot(across(a) - across(b), a.centerMm[1] - b.centerMm[1]),
          ).toBeGreaterThanOrEqual(
            (a.diameterMm + b.diameterMm) / 2 + minimumGap - 1e-7,
          );
        }
      const delta =
        Math.max(
          g.bodyWidthMm! - g.inlet!.connectionWidthMm,
          g.bodyHeightMm! - g.inlet!.connectionHeightMm,
        ) / 2;
      expect(
        (Math.atan(delta / g.transitionDepthMm!) * 180) / Math.PI,
      ).toBeLessThanOrEqual(7.5 + 1e-7);
    }
  });
  it("cambia larghezza e numero file mantenendo diametri dei terminali", () => {
    const m = hvacCatalog.products[0],
      branches = Array.from({ length: 8 }, (_, i) => branch(String(i), 145));
    const narrow = machinePlenumGeometry(branches, m, { faceWidthMm: 900 }),
      wide = machinePlenumGeometry(branches, m, { faceWidthMm: 2000 });
    expect(narrow.rows).toBeGreaterThan(wide.rows);
    // Default: stacchi in linea sulla faccia, mai impilati.
    expect(machinePlenumGeometry(branches, m).rows).toBe(1);
    expect(narrow.ports.map((p) => p.diameterMm)).toEqual(
      wide.ports.map((p) => p.diameterMm),
    );
  });
  it("mette gli stacchi in eccesso sui lati, non impilati", () => {
    const m = hvacCatalog.products[0],
      branches = Array.from({ length: 4 }, (_, i) => branch(String(i), 300));
    const g = machinePlenumGeometry(branches, m);
    expect(g.rows).toBe(1);
    expect(g.ports.map((p) => p.face ?? "front")).toEqual([
      "front",
      "front",
      "right",
      "left",
    ]);
    const box = [g.transitionDepthMm!, g.transitionDepthMm! + g.boxDepthMm!];
    for (const port of g.ports.filter((p) => p.face)) {
      expect(Math.abs(port.centerMm[0])).toBe(g.bodyWidthMm! / 2);
      expect(port.centerMm[2] - port.diameterMm / 2).toBeGreaterThanOrEqual(
        box[0],
      );
      expect(port.centerMm[2] + port.diameterMm / 2).toBeLessThanOrEqual(
        box[1],
      );
      expect(port.diameterMm).toBeLessThanOrEqual(g.bodyHeightMm!);
    }
    expect(portMouthMm(g.ports[2])[0]).toBe(
      g.bodyWidthMm! / 2 + g.settings.collarLengthMm,
    );
    // Larghezza scelta dall'operatore: comportamento a file invariato.
    expect(
      machinePlenumGeometry(branches, m, { faceWidthMm: 700 }).ports.every(
        (p) => !p.face,
      ),
    ).toBe(true);
    expect(
      machinePlenumGeometry(branches, m, { faceWidthMm: 300 }).status,
    ).toBe("unavailable");
    expect(
      machinePlenumGeometry(branches, m, { portClearanceMm: NaN }).status,
    ).toBe("unavailable");
  });
  it("con più stacchi frontali il corpo resta nell'ingombro macchina, gli eccedenti sui lati", () => {
    const machine = hvacCatalog.products.find(
      (p) => p.indoorModel === "PEAD-M35JA2",
    )!;
    const g = machinePlenumGeometry(
      Array.from({ length: 6 }, (_, i) => branch(String(i), 160)),
      machine,
      undefined,
      undefined,
      "supply",
      undefined,
      false,
      Array.from({ length: 6 }, () => "front") as "front"[],
    );
    const faces = g.ports.map((port) => port.face ?? "front");
    expect(faces.filter((face) => face === "front")).toHaveLength(4);
    expect(faces.slice(4)).toEqual(["right", "left"]);
    expect(g.bodyWidthMm).toBe(
      hvacDischargeConnection(machine)!.connectionWidthMm,
    );
    expect(g.bodyWidthMm!).toBeLessThanOrEqual(machine.widthMm!);
    expect(g.bodyHeightMm!).toBeLessThanOrEqual(machine.heightMm!);
  });
  it("lascia fra gli stacchi il passo esterno dei flessibili coibentati", () => {
    // Bocca macchina 793×216 come nel progetto reale: quattro Ø155 coibentati
    // (Ø205 esterno) non stanno in fila, il quarto passa sul lato.
    const manual: ManualDuctedMachine = {
      manufacturer: "Test",
      model: "Bocca 793",
      maxAirflowM3h: 900,
      widthMm: 793,
      heightMm: 216,
      depthMm: 453,
      dischargeConnection: {
        connectionWidthMm: 793,
        connectionHeightMm: 216,
        dimensionBasis: "ductOpening",
      },
    };
    const g = machinePlenumGeometry(
      Array.from({ length: 4 }, (_, i) => branch(String(i), 155)),
      null,
      undefined,
      manual,
      "supply",
      undefined,
      true,
      ["front", "front", "front", "front"],
    );
    expect(g.bodyWidthMm).toBe(793);
    expect(g.ports.map((port) => port.face ?? "front")).toEqual([
      "front",
      "front",
      "front",
      "right",
    ]);
    // Stessa regola dei controlli di collisione: assi distanti almeno la somma
    // dei raggi esterni meno i 5 mm di schiacciamento ammesso.
    const outer = 155 + 2 * 25;
    for (let a = 0; a < g.ports.length; a++)
      for (let b = a + 1; b < g.ports.length; b++) {
        const first = g.ports[a],
          second = g.ports[b];
        if ((first.face ?? "front") !== (second.face ?? "front")) continue;
        const across = (port: (typeof g.ports)[number]) =>
          port.face === "right" || port.face === "left"
            ? port.centerMm[2]
            : port.centerMm[0];
        expect(
          Math.hypot(
            across(first) - across(second),
            first.centerMm[1] - second.centerMm[1],
          ),
        ).toBeGreaterThanOrEqual(outer - 5 - 1e-6);
      }
  });
  it("uno stacco oltre l'ingombro macchina resta ma segnala la verifica", () => {
    const manual: ManualDuctedMachine = {
      manufacturer: "Daikin",
      model: "FCZ550PO",
      maxAirflowM3h: 2000,
      widthMm: 1013,
      heightMm: 216,
      depthMm: 450,
      dischargeConnection: {
        connectionWidthMm: 1013,
        connectionHeightMm: 216,
        dimensionBasis: "ductOpening",
      },
    };
    const one = machinePlenumGeometry(
      [branch("a", 145)],
      null,
      undefined,
      manual,
    );
    // L'attacco macchina è una quota esatta: niente arrotondamento a 10 mm.
    expect(one.bodyWidthMm).toBe(1013);
    expect(one.bodyHeightMm).toBe(216);
    const big = machinePlenumGeometry(
      [branch("a", 315)],
      null,
      undefined,
      manual,
    );
    expect(big.bodyHeightMm!).toBeGreaterThan(216);
    expect(big.issues).toContain(
      "Corpo più largo/alto della macchina: verificare ingombro e quote di fabbricazione.",
    );
  });
  it("non produce corpo verificato per macchina sconosciuta o stacchi incompleti", () => {
    expect(machinePlenumGeometry([branch("a", 145)], null).ports).toEqual([]);
    const partial = machinePlenumGeometry(
      [branch("a", 145), branch("b", null, false)],
      hvacCatalog.products[0],
    );
    expect(partial.status).toBe("pending");
    expect(partial.ports).toHaveLength(1);
    expect(
      machinePlenumGeometry([], hvacCatalog.products[0]).bodyWidthMm,
    ).toBeNull();
  });
});
