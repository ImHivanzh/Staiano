import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  guidedTerminalPoint,
} from "../../../tests/guided-fixture";
import { addRectangle } from "../project";
import { createInstallation, ensureInstallations } from "../installations";
import { applyManualDuctedSystem } from "../ducted/apply";
import {
  placeDuctedDraft,
  saveTerminalOnPlan,
} from "../ducted/graphic-installation";
import { linearRunMembers } from "./linear-run";
import { projectSchema, type Project } from "@/schemas/project";
import { copyTerminalConfiguration } from "./copy-configuration";

/**
 * Macchina manuale: portata totale dichiarata = maxAirflowM3h.
 * Default della fixture guidata: punto EDLS a 70 m³/h·m × 4,2 m = 294 m³/h.
 * Una sola stanza (Soggiorno, supplyPoints 1): allocazione = totale macchina.
 */
function fixture(maxAirflowM3h?: number) {
  const project = ensureInstallations(guidedProjectFixture());
  const system = project.hvacSystems[0];
  return applyManualDuctedSystem(
    project,
    system.roomIds,
    maxAirflowM3h
      ? { ...system.genericMachine!, maxAirflowM3h }
      : system.genericMachine!,
    system.id,
    system.installationId,
  );
}

function terminal(
  project: Project,
  family: { familyCode: string; variantId: string; operatingPointIndex: number },
  point: { x: number; y: number },
  color: string,
  lengthMm = 500,
  opts: {
    systemId?: string | null;
    manualDimensions?: { widthMm: number; heightMm: number; depthMm: number | null };
  } = {},
) {
  return saveTerminalOnPlan(
    project,
    {
      roomId: project.rooms[0].id,
      systemId:
        opts.systemId === undefined
          ? project.hvacSystems[0].id
          : opts.systemId,
      installationId: project.hvacSystems[0].installationId,
      familyCode: family.familyCode,
      variantId: family.variantId,
      operatingPointIndex: family.operatingPointIndex,
      use: "supply",
      mounting: "ceiling",
      lengthMm,
      color,
      ...(opts.manualDimensions
        ? { manualDimensions: opts.manualDimensions }
        : {}),
    },
    point,
  );
}

const EBIA_500 = {
  familyCode: "EBIA",
  variantId: "ecoclima-ebia-500x200",
  operatingPointIndex: 0,
};

it("salvato→salvato: stessa variante e finitura, taglia ricalcolata sulla portata destinazione (stesso punto, manualDimensions conservate)", () => {
  let project = fixture();
  project = terminal(project, EBIA_500, { x: 4, y: 2 }, "RAL9016", 500, {
    manualDimensions: { widthMm: 500, heightMm: 250, depthMm: null },
  });
  const source = project.airTerminals.at(-1)!;
  const sourcePosition = { ...source.position };
  project = terminal(project, guidedTerminalPoint(), { x: 5, y: 2 }, "RAL9005", 1000);
  const target = project.airTerminals.at(-1)!;
  const targetPosition = { ...target.position };
  expect(target.color).toBe("RAL9005");

  // Portata destinazione: sistema destinazione (pendingSystemId della
  // destinazione), destinazione rimossa dal conto, gli altri salvati via
  // saveTerminalOnPlan hanno systemId null e non contano come installato
  // → residuo 294 m³/h, sizingPoints 1 → richiesta 294 m³/h.
  // EBIA 500×200 punto 0: 810 m³/h a 30 dB(A) copre → stesso punto 0,
  // equivalenza esatta: manualDimensions (altezza 250) conservate.
  const copied = copyTerminalConfiguration(project, source.id, target.id);
  const result = copied.airTerminals.find((item) => item.id === target.id)!;
  expect(result.family).toBe("EBIA");
  expect(result.productId).toBe("ecoclima-ebia-500x200");
  expect(result.operatingPointIndex).toBe(0);
  expect(result.availableAirflowM3h).toBe(810);
  expect(result.color).toBe("RAL9016");
  expect(result.heightMm).toBe(250);
  expect(result.manualDimensions).toBe(true);
  expect(result.position).toEqual(targetPosition);
  expect(result.systemId).toBe(target.systemId);
  expect(
    copied.airTerminals.find((item) => item.id === source.id)!.position,
  ).toEqual(sourcePosition);
  expect(projectSchema.safeParse(copied).success).toBe(true);
});

it("salvato→draft terminale: il draft diventa la bocchetta della stessa variante, dimensionata sulla destinazione", () => {
  let project = fixture();
  project = terminal(project, EBIA_500, { x: 4, y: 2 }, "RAL9016");
  const source = project.airTerminals.at(-1)!;
  project = placeDuctedDraft(
    project,
    project.hvacSystems[0].installationId!,
    project.rooms[0].id,
    { x: 3, y: 2 },
    "terminal",
  );
  const draft = project.ductedDrafts!.at(-1)!;

  // Sistema del draft: quello canalizzato del suo impianto (294 m³/h,
  // residuo 294 come sopra) → EBIA punto 0 (810 m³/h, 30 dB(A)).
  const copied = copyTerminalConfiguration(project, source.id, draft.id);
  const result = copied.airTerminals.at(-1)!;
  expect(result.family).toBe("EBIA");
  expect(result.productId).toBe("ecoclima-ebia-500x200");
  expect(result.operatingPointIndex).toBe(0);
  expect(result.color).toBe("RAL9016");
  expect(copied.ductedDrafts).toHaveLength(0);
  expect(projectSchema.safeParse(copied).success).toBe(true);
});

it("puntuale: sale al punto minimo che copre la richiesta e scarta le manualDimensions", () => {
  let project = fixture(900);
  project = terminal(project, EBIA_500, { x: 4, y: 2 }, "RAL9016", 500, {
    manualDimensions: { widthMm: 500, heightMm: 250, depthMm: null },
  });
  const source = project.airTerminals.at(-1)!;
  project = terminal(project, guidedTerminalPoint(), { x: 5, y: 2 }, "RAL9005", 1000);
  const target = project.airTerminals.at(-1)!;

  // Richiesta destinazione: 900 m³/h (macchina), sizingPoints 1.
  // EBIA 500×200: punti 0–2 danno 810 < 900; punto 3 (deflessione 0)
  // 1080 m³/h a 35 dB(A) copre (punto 4 pur a 1080 è a 38 dB(A), escluso
  // in mandata). Taglia cambiata → manualDimensions scartate: altezza di
  // catalogo 200 mm.
  const copied = copyTerminalConfiguration(project, source.id, target.id);
  const result = copied.airTerminals.find((item) => item.id === target.id)!;
  expect(result.productId).toBe("ecoclima-ebia-500x200");
  expect(result.operatingPointIndex).toBe(3);
  expect(result.availableAirflowM3h).toBe(1080);
  expect(result.heightMm).toBe(200);
  expect(result.manualDimensions).toBeFalsy();
  expect(result.color).toBe("RAL9016");
  expect(projectSchema.safeParse(copied).success).toBe(true);
});

it("lineare: stessa variante, punto e lunghezza ricalcolati sulla portata destinazione", () => {
  let project = fixture();
  const edls = guidedTerminalPoint(); // ecoclima-edls-1f-20, punto 0 = 70 m³/h·m
  project = terminal(project, edls, { x: 4, y: 2 }, "RAL9016", 1000);
  const source = project.airTerminals.at(-1)!;
  project = terminal(project, edls, { x: 5, y: 2 }, "RAL9005", 1000);
  const target = project.airTerminals.at(-1)!;

  // Richiesta 294 m³/h (vedi sopra). sizeAirTerminal sulla stessa variante:
  // prima soluzione quella al limite 37 dB(A) (punto 3, 175 m³/h·m):
  // lunghezza teorica 294/175 = 1,68 m → modulo commerciale 2000 mm,
  // disponibile 350 m³/h ≥ 294.
  const copied = copyTerminalConfiguration(project, source.id, target.id);
  const result = copied.airTerminals.find((item) => item.id === target.id)!;
  expect(result.family).toBe("EDLS");
  expect(result.productId).toBe(source.productId);
  expect(result.operatingPointIndex).toBe(3);
  expect(result.widthMm).toBe(2000);
  expect(result.availableAirflowM3h).toBe(350);
  expect(result.color).toBe("RAL9016");
  expect(projectSchema.safeParse(copied).success).toBe(true);
});

it("lineare: se il resize chiede più moduli la destinazione singola diventa una composizione della stessa variante", () => {
  let project = fixture(400);
  const edls = guidedTerminalPoint();
  project = terminal(project, edls, { x: 4, y: 4 }, "RAL9016", 1000);
  const source = project.airTerminals.at(-1)!;
  project = terminal(project, edls, { x: 3, y: 2 }, "RAL9005", 1000);
  const target = project.airTerminals.at(-1)!;

  // Richiesta 400 m³/h. Punto 3 (175 m³/h·m, 37 dB(A)): teorici
  // 400/175 = 2,29 m; composizione a stacchi minimi dai moduli commerciali
  // [800, 1000, 1200, 1500, 2000]: 1500+800 = 2300 mm (2+1 = 3 stacchi),
  // disponibile 175 × 2,3 = 402,5 m³/h ≥ 400.
  const copied = copyTerminalConfiguration(project, source.id, target.id);
  const members = linearRunMembers(
    copied,
    copied.airTerminals.find((item) => item.id === target.id)!,
  );
  expect(members).toHaveLength(2);
  expect(
    [...members]
      .sort(
        (a, b) =>
          (a.commercialOptions?.linearRunOrder ?? 0) -
          (b.commercialOptions?.linearRunOrder ?? 0),
      )
      .map((m) => m.widthMm),
  ).toEqual([1500, 800]);
  expect(members.every((m) => m.productId === source.productId)).toBe(true);
  expect(members.every((m) => m.operatingPointIndex === 3)).toBe(true);
  expect(projectSchema.safeParse(copied).success).toBe(true);
});

it("variante insufficiente: errore bloccante e draft destinazione intatto", () => {
  let project = fixture(1200);
  project = terminal(project, EBIA_500, { x: 4, y: 2 }, "RAL9016");
  const source = project.airTerminals.at(-1)!;
  project = placeDuctedDraft(
    project,
    project.hvacSystems[0].installationId!,
    project.rooms[0].id,
    { x: 3, y: 2 },
    "terminal",
  );
  const draft = project.ductedDrafts!.at(-1)!;
  const snapshot = JSON.stringify(project);

  // Richiesta 1200 m³/h > 1080 m³/h (massimo EBIA 500×200 entro 37 dB(A),
  // punto 3): nessuna taglia della stessa variante copre.
  expect(() => copyTerminalConfiguration(project, source.id, draft.id)).toThrow(
    /non copre la portata richiesta della destinazione \(1200 m³\/h\)/,
  );
  expect(JSON.stringify(project)).toBe(snapshot);
  expect(project.ductedDrafts?.some((d) => d.id === draft.id)).toBe(true);
});

it("destinazione salvata senza sistema aeraulico: errore bloccante specifico, destinazione intatta", () => {
  let project = fixture();
  project = terminal(project, EBIA_500, { x: 4, y: 2 }, "RAL9016");
  const source = project.airTerminals.at(-1)!;
  // systemId null e nessun pendingSystemId: nessun sistema da cui
  // derivare la portata richiesta.
  project = terminal(project, guidedTerminalPoint(), { x: 5, y: 2 }, "RAL9005", 1000, {
    systemId: null,
  });
  const target = project.airTerminals.at(-1)!;
  expect(target.systemId).toBeNull();
  const snapshot = JSON.stringify(project);
  expect(() => copyTerminalConfiguration(project, source.id, target.id)).toThrow(
    /punto destinazione senza portata richiesta/,
  );
  expect(JSON.stringify(project)).toBe(snapshot);
});

it("draft in un impianto senza sistema canalizzato: errore bloccante specifico, draft intatto", () => {
  let project = fixture();
  project = terminal(project, EBIA_500, { x: 4, y: 2 }, "RAL9016");
  const source = project.airTerminals.at(-1)!;
  // Stanza mai servita da alcun sistema canalizzato: nessun sistema da
  // cui derivare la portata (né nell'impianto del draft né per stanza).
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 3,
    height: 2.7,
    name: "Altra",
    origin: { x: 20, y: 0 },
  });
  const bareRoom = project.rooms.at(-1)!;
  project = createInstallation(project, "ducted", bareRoom.id);
  project = placeDuctedDraft(
    project,
    project.installations.at(-1)!.id,
    bareRoom.id,
    { x: 22, y: 1.5 },
    "terminal",
  );
  const draft = project.ductedDrafts!.at(-1)!;
  const snapshot = JSON.stringify(project);
  expect(() => copyTerminalConfiguration(project, source.id, draft.id)).toThrow(
    /punto destinazione senza portata richiesta/,
  );
  expect(JSON.stringify(project)).toBe(snapshot);
  expect(project.ductedDrafts?.some((d) => d.id === draft.id)).toBe(true);
});

it("rifiuta destinazioni di tipo diverso o lo stesso punto", () => {
  let project = fixture();
  project = terminal(project, EBIA_500, { x: 4, y: 2 }, "RAL9016");
  const source = project.airTerminals.at(-1)!;
  expect(() => copyTerminalConfiguration(project, source.id, source.id)).toThrow(
    /altra bocchetta/,
  );
});
