import { describe, expect, it } from "vitest";
import { pdfQaFixture } from "../../../scripts/verification/pdf-fixture";
import { guidedProjectFixture, addGuidedTerminal } from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { placeSupplyPlenum } from "@/domain/ducted/placement";
import {
  addTerminalPlenum,
  attachDirectTerminal,
} from "@/domain/ducted/attached-plenums";
import { drawingGeometry, machineAssemblyDrawing, plenumTechnicalDrawing } from "@/domain/ducted/technical-view";
import { plenumSheets } from "./plenums";
import { renderDossierPdf } from "./render";

describe("Plenum macchina PDF", () => {
  it("elenca mandata e ripresa per ogni macchina con marca e modello", () => {
    const project = pdfQaFixture();
    const sheets = plenumSheets(project);
    const systems = project.hvacSystems.filter(
      (system) => system.type === "ducted",
    );
    expect(sheets).toHaveLength(systems.length * 2);
    for (const system of systems) {
      const group = sheets.filter((sheet) => sheet.systemId === system.id);
      expect(group.map((sheet) => sheet.use).sort()).toEqual([
        "return",
        "supply",
      ]);
      expect(group[0].manufacturer).toBeTruthy();
      expect(group[0].machineModel).toBeTruthy();
    }
  });

  it("disegna la macchina con i due plenum e gli stacchi numerati M/R", () => {
    const project = pdfQaFixture();
    const system = project.hvacSystems.find(
      (candidate) => candidate.type === "ducted",
    )!;
    const assembly = machineAssemblyDrawing(project, system.id, "isometric");
    expect(assembly).not.toBeNull();
    const labels = assembly!.labels.map((label) => label.text);
    expect(labels).toEqual(
      expect.arrayContaining(["MACCHINA", "PLENUM MANDATA", "PLENUM RIPRESA"]),
    );
    expect(labels.some((label) => /^M\d+ · Ø \d+ mm$/.test(label))).toBe(true);
  });

  it("documenta lo sfilo applicato al corpo senza inventare stacchi", async () => {
    let project = guidedProjectFixture();
    const systemId = project.hvacSystems[0].id;
    project = placeMachineOnPlan(project, systemId, project.rooms[0].id, { x: 3, y: 3 });
    project = addGuidedTerminal(project, 1000);
    project = placeSupplyPlenum(project, systemId);
    const plenum = project.plenums.find((item) => item.systemId === systemId && item.use === "supply")!;
    project = attachDirectTerminal(project, plenum.id, project.airTerminals[0].id);
    const sheet = plenumSheets(project).find((item) => item.systemId === systemId && item.use === "supply")!;
    expect(sheet.directTerminal?.id).toBe(project.airTerminals[0].id);
    expect(project.ducts?.some((duct) => duct.terminalId === sheet.directTerminal?.id)).toBe(false);
    expect(sheet.geometry?.ports ?? []).toHaveLength(0);
    // Se uno sfilo coesiste con collari, ogni collare deve restare sulla
    // faccia del corpo salvato, anche quando il calcolo usa misure minori.
    const syntheticPort = { number: 1, diameterMm: 100, collarLengthMm: 60,
      centerMm: [350, 0, 180] as [number, number, number], face: "right" as const,
      branch: sheet.result.branches[0] };
    const withPorts = { ...sheet.geometry!, ports: [syntheticPort, { ...syntheticPort, face: "front" as const }] };
    const adjusted = drawingGeometry(withPorts, project.plenums.find((item) => item.id === plenum.id)!)!;
    // Corpo salvato 1040×200×360, transition 0, r = 50: laterale x = 1040/2,
    // y = clamp(0, -100+50, 100-50) = 0, z = clamp(180, 50, 360-50) = 180;
    // frontale x = clamp(350, -520+50, 520-50) = 350, y = 0, z = 360.
    expect(adjusted.ports[0].centerMm).toEqual([520, 0, 180]);
    expect(adjusted.ports[1].centerMm).toEqual([350, 0, 360]);
    // Saturazione: Ø 500 > boxDepth 360 (e > altezza 200), r = 250. Dove min > max
    // il centro è il punto medio: y ((-100+250)+(100-250))/2 = 0,
    // z laterale ((0+250)+(360-250))/2 = 180; x frontale resta al cap 520-250 = 270.
    const saturatedPort = { ...syntheticPort, diameterMm: 500, centerMm: [350, 40, 90] as [number, number, number] };
    const saturated = drawingGeometry({ ...sheet.geometry!, ports: [saturatedPort, { ...saturatedPort, face: "front" as const }] }, project.plenums.find((item) => item.id === plenum.id)!)!;
    expect(saturated.ports[0].centerMm).toEqual([520, 0, 180]);
    expect(saturated.ports[1].centerMm).toEqual([270, 0, 360]);
    const drawing = plenumTechnicalDrawing(project, systemId, "front")!;
    expect(drawing.portCount).toBe(0);
    const widthOf = (color: string) => {
      const points = drawing.polygons.filter((part) => part.color === color).flatMap((part) => part.points);
      return Math.max(...points.map(([x]) => x)) - Math.min(...points.map(([x]) => x));
    };
    // Il corpo salvato da 1040 mm è più largo della bocchetta di 1000 mm:
    // non usare il corpo minimo calcolato (700 mm) nel disegno.
    expect(widthOf("#bcd8e6")).toBe(sheet.body!.widthMm);
    expect(widthOf("#465660")).toBe(sheet.directTerminal!.widthMm);
    expect(drawing.labels.map((label) => label.text)).toContain("BOCCHETTA DIRETTA · SFILO");
    expect(machineAssemblyDrawing(project, systemId)!.labels.map((label) => label.text)).toContain("BOCCHETTA DIRETTA · SFILO");
    // La bocchetta originariamente a parete resta applicata sotto al corpo.
    const wallProject = { ...project, airTerminals: project.airTerminals.map((terminal) => ({ ...terminal, mounting: "wall" as const })) };
    const wallDrawing = plenumTechnicalDrawing(wallProject, systemId, "front")!;
    const directPoints = wallDrawing.polygons.filter((part) => part.color === "#465660").flatMap((part) => part.points);
    expect(Math.max(...directPoints.map(([, y]) => y))).toBeCloseTo(-sheet.body!.heightMm / 2);
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const textOf = async (variant: "plenums" | "summary" | "complete") => {
      const task = pdfjs.getDocument({ data: await renderDossierPdf(project, { variant }) });
      const pdf = await task.promise;
      try {
        return (await Promise.all(Array.from({ length: pdf.numPages }, async (_, i) =>
          (await (await pdf.getPage(i + 1)).getTextContent()).items.map((item) => "str" in item ? item.str : "").join(" "),
        ))).join(" ");
      } finally { await task.destroy(); }
    };
    const plenumsText = await textOf("plenums");
    expect(plenumsText).toContain("Bocchetta diretta");
    expect(plenumsText).toContain("senza flessibile");
    expect(plenumsText).toContain("non viene conteggiato come stacco circolare");
    expect(plenumsText).not.toContain("il corpo si quota sul solo raccordo macchina");
    for (const variant of ["summary", "complete"] as const) {
      const text = await textOf(variant);
      expect(text).toContain("sfilo · bocchetta diretta");
      expect(text).not.toContain("x diam. 160");
    }
  });

  it("B2: sfilo con un altro stacco vero non inventa un secondo collare", async () => {
    let project = guidedProjectFixture();
    const systemId = project.hvacSystems[0].id;
    project = placeMachineOnPlan(project, systemId, project.rooms[0].id, { x: 3, y: 3 });
    project = addGuidedTerminal(project, 1000);
    project = addGuidedTerminal(project, 1000);
    const [direct, other] = project.airTerminals;
    project = placeSupplyPlenum(project, systemId);
    const machinePlenum = project.plenums.find((item) => item.systemId === systemId && item.use === "supply")!;
    project = addTerminalPlenum(project, direct.id);
    project = addTerminalPlenum(project, other.id);
    // Precondizione B2: il plenum macchina ha contato entrambi i terminali.
    expect(project.plenums.find((item) => item.id === machinePlenum.id)?.portCount).toBe(2);
    project = attachDirectTerminal(project, machinePlenum.id, direct.id);
    expect(project.plenums.find((item) => item.id === machinePlenum.id)?.portCount).toBe(1);
    const sheet = plenumSheets(project).find((item) => item.systemId === systemId && item.use === "supply")!;
    expect(sheet.directTerminal?.id).toBe(direct.id);
    expect(sheet.geometry?.ports).toHaveLength(1);
    expect(sheet.geometry!.ports[0].branch.terminalIds).toEqual([other.id]);
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const textOf = async (variant: "plenums" | "summary" | "complete") => {
      const task = pdfjs.getDocument({ data: await renderDossierPdf(project, { variant }) });
      const pdf = await task.promise;
      try {
        return (await Promise.all(Array.from({ length: pdf.numPages }, async (_, i) =>
          (await (await pdf.getPage(i + 1)).getTextContent()).items.map((item) => "str" in item ? item.str : "").join(" "),
        ))).join(" ");
      } finally { await task.destroy(); }
    };
    const plenumsText = await textOf("plenums");
    expect(plenumsText).toContain("1 collari + sfilo");
    expect(plenumsText).not.toContain("2 collari");
    const expectedRow = `1 × Ø ${sheet.result.branches[0].diameterMm} mm + sfilo`;
    for (const variant of ["summary", "complete"] as const) {
      const text = await textOf(variant);
      expect(text).toContain(expectedRow);
      expect(text).not.toContain("x diam. 160");
      expect(text).toContain("sfilo");
    }
  });

  it("scrive un PDF dedicato con macchina, lati e stacchi", async () => {
    const project = pdfQaFixture();
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({
      data: await renderDossierPdf(project, { variant: "plenums" }),
    });
    const pdf = await task.promise;
    try {
      expect(pdf.numPages).toBeGreaterThan(4);
      const pages: string[] = [];
      for (let index = 1; index <= pdf.numPages; index++) {
        const content = await (await pdf.getPage(index)).getTextContent();
        pages.push(
          content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" "),
        );
      }
      const text = pages.join(" ");
      expect(text).toContain("Macchina di riferimento");
      expect(text).toContain("Vista d'insieme");
      expect(text).toContain("PLENUM MANDATA");
      expect(text).toContain("PLENUM RIPRESA");
      expect(text).not.toContain("Listino materiali Ecoclima");
    } finally {
      await task.destroy();
    }
  });
});
