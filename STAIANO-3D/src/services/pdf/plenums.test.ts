import { describe, expect, it } from "vitest";
import { pdfQaFixture } from "../../../scripts/verification/pdf-fixture";
import { machineAssemblyDrawing } from "@/domain/ducted/technical-view";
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
