import { describe, expect, it } from "vitest";
import {
  PDFDocument,
  PDFArray,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";
import { readFile } from "node:fs/promises";
import { pdfQaFixture } from "../../../scripts/verification/pdf-fixture";
import {
  renderDossierPdf,
  statusCellTone,
  statusSegmentTone,
} from "./render";
import { createProject, addRectangle } from "@/domain/project";
import { buildDossier } from "./dossier";
import { plenumTechnicalDrawing } from "@/domain/ducted/technical-view";
import { placedPlenumGeometry } from "@/domain/ducted/placement";
import {
  fanCoilProductAtVersion,
  fanCoilControlAtVersion,
} from "@/domain/catalogs/fan-coils";

describe("Readable complete PDF contract", () => {
  it.each(["summary", "complete"] as const)(
    "includes prices in the %s dossier only when selected",
    async (variant) => {
      const project = pdfQaFixture();
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const texts: string[] = [];
      for (const includePrices of [false, true]) {
        const task = pdfjs.getDocument({
          data: await renderDossierPdf(project, { variant, includePrices }),
        });
        const pdf = await task.promise;
        try {
          const pages: string[] = [];
          for (let page = 1; page <= pdf.numPages; page++) {
            const content = await (await pdf.getPage(page)).getTextContent();
            pages.push(
              content.items
                .map((item) => ("str" in item ? item.str : ""))
                .join(" "),
            );
          }
          texts.push(pages.join(" "));
        } finally {
          await task.destroy();
        }
      }
      expect(texts[0]).not.toContain("Listino materiali Ecoclima");
      expect(texts[0]).not.toContain(" EUR");
      expect(texts[1]).toContain("Listino materiali Ecoclima");
      expect(texts[1]).toContain(" EUR");
    },
  );
  it.each(["complete", "summary"] as const)(
    "prints the %s dossier using only gray vector colours and readable text",
    async (variant) => {
      const document = await PDFDocument.load(
        await renderDossierPdf(pdfQaFixture(), { variant, monochrome: true }),
      );
      expect(document.getTitle()).toContain("bianco e nero");
      let colours = 0;
      for (const page of document.getPages()) {
        const contents = page.node.Contents();
        const refs =
          contents instanceof PDFArray ? contents.asArray() : [contents];
        for (const ref of refs) {
          const stream = document.context.lookup(ref);
          expect(stream).toBeInstanceOf(PDFRawStream);
          const text = new TextDecoder().decode(
            decodePDFRawStream(stream as PDFRawStream).decode(),
          );
          for (const match of text.matchAll(
            /([\d.]+) ([\d.]+) ([\d.]+) (?:rg|RG)\b/g,
          )) {
            expect(Number(match[1])).toBe(Number(match[2]));
            expect(Number(match[2])).toBe(Number(match[3]));
            colours++;
          }
          expect(text).toMatch(/\bTj\b/);
        }
      }
      expect(colours).toBeGreaterThan(100);
    },
  );
  it("keeps all real port numbers in both projections for each independent machine", () => {
    const project = pdfQaFixture();
    expect(project.plenums).toHaveLength(2);
    for (const system of project.hvacSystems) {
      const placed = project.plenums.find(
        (plenum) => plenum.systemId === system.id,
      )!;
      const geometry = placedPlenumGeometry(project, placed)!;
      expect(geometry.ports.length).toBeGreaterThan(0);
      for (const view of ["isometric", "top", "front"] as const) {
        const drawing = plenumTechnicalDrawing(project, system.id, view)!;
        expect(drawing.portCount).toBe(geometry.ports.length);
        // L'etichetta porta il numero e il diametro: "3 · Ø 145 mm".
        const portNumber = (label: { text: string }) => {
          const match = /^(?:[MR])?(\d+) · Ø \d+ mm$/.exec(label.text);
          return match ? Number(match[1]) : null;
        };
        const portLabels = drawing.labels.filter(
          (label) => portNumber(label) !== null,
        );
        expect(portLabels.map(portNumber)).toEqual(
          geometry.ports.map((port) => port.number),
        );
        expect(
          new Set(portLabels.map((label) => JSON.stringify(label.point))).size,
        ).toBe(geometry.ports.length);
        expect(
          drawing.polygons.every((polygon) =>
            polygon.points.every((point) => point.every(Number.isFinite)),
          ),
        ).toBe(true);
      }
    }
  });
  it("extracts exact machine, vent and duct codes plus original M7 metadata from the generated PDF", async () => {
    const project = pdfQaFixture();
    const data = buildDossier(project);
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: await renderDossierPdf(project) });
    const document = await task.promise;
    try {
      const pages: string[] = [];
      for (let index = 1; index <= document.numPages; index++) {
        const content = await (await document.getPage(index)).getTextContent();
        pages.push(
          content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" "),
        );
      }
      const text = pages.join(" ");
      expect(text).toContain("6350 W caldo / 3810 W freddo");
      expect(text).toContain("potenze massime dichiarate");
      for (const item of [
        ...project.plenums,
        ...project.airTerminals,
        ...(project.ducts ?? []),
        ...(project.fanCoils ?? []),
      ])
        expect(text).toContain(data.codes.get(item.id));
      expect(text).not.toContain("quote muro all'asse");
      // Nessuna quota muro sulla planimetria: le misure restano nelle tabelle.
      expect(text).not.toMatch(/W\d+\s*\/\s*\d,\d{2}\s*m interni/);
      expect(text).toContain("Quote interne utili");
      expect(text).not.toContain("quote interne utili");
      expect(text).toContain("Larghezza interna");
      expect(text).toContain("luce interna non pubblicata: da verificare");
      expect(text).toContain("Vista 3D isometrica del plenum");
      expect(text).toContain("Vista tecnica dall'alto");
      expect(text).toContain("M7");
      const unit = project.fanCoils![0];
      const product = fanCoilProductAtVersion(
        unit.productId,
        unit.catalogVersion,
      )!;
      const control = fanCoilControlAtVersion(
        unit.controllerId!,
        unit.catalogVersion,
      )!;
      expect(text).toContain(product.model);
      expect(text).toContain(control.model);
      expect(text).toContain(unit.controllerBoard);
      const pump = project.hydronicSystems![0];
      expect(text).toContain(data.codes.get(pump.id));
      expect(text).toContain(data.codes.get(pump.outdoorUnit.id));
      expect(text).toContain("Pompe di calore e collegamenti idronici");
      expect(text).toContain("Circuito saletta");
      expect(
        data.sources.some(
          (source) => source.sha256 === control.sourceMetadata.sha256,
        ),
      ).toBe(true);
    } finally {
      await task.destroy();
    }
  });
  it("does not borrow current fan coil metadata for an unknown historical revision", () => {
    const project = pdfQaFixture();
    project.fanCoils![0].catalogVersion = "missing-historical-fan-coils";
    const data = buildDossier(project);
    expect(
      data.unresolved.some((message) =>
        message.includes("missing-historical-fan-coils"),
      ),
    ).toBe(true);
    expect(
      data.materials.find(
        (row) =>
          row.codes.includes(data.codes.get(project.fanCoils![0].id)!) &&
          row.description === project.fanCoils![0].productId,
      )?.details,
    ).toContain("non verificabile");
  });
  it("does not order the provisional model of a ducted fan coil without size", () => {
    const project = pdfQaFixture();
    const unit = project.fanCoils![0];
    unit.sizePending = true;
    const product = fanCoilProductAtVersion(
      unit.productId,
      unit.catalogVersion,
    )!;
    const data = buildDossier(project);
    const rows = [...data.materials, ...data.accessories].filter((row) =>
      row.codes.includes(data.codes.get(unit.id)!),
    );
    const body = rows.find((row) =>
      row.description.includes("taglia da scegliere"),
    );
    expect(body?.supplierCode).toBeUndefined();
    expect(rows.some((row) => row.description.includes(product.model))).toBe(
      false,
    );
    // Il comando scelto resta in distinta.
    expect(rows.some((row) => row.description.includes("comando"))).toBe(true);
  });
  it("creates a client summary with real balances and equipment and clean floor plans, keeping warnings in the complete report", async () => {
    const project = pdfQaFixture();
    project.ducts = [];
    project.airTerminals[0].plenumId = null;
    const data = buildDossier(project);
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const completeTask = pdfjs.getDocument({
      data: await renderDossierPdf(project),
    });
    const summaryTask = pdfjs.getDocument({
      data: await renderDossierPdf(project, {
        variant: "summary",
        renderImages: [
          {
            title: "Render di verifica",
            floorId: project.floors[0].id,
            mimeType: "image/jpeg",
            width: 1024,
            height: 1024,
            bytes: new Uint8Array(
              await readFile("public/materials3d/stone/basecolor.jpg"),
            ),
          },
        ],
      }),
    });
    const [complete, summary] = await Promise.all([
      completeTask.promise,
      summaryTask.promise,
    ]);
    try {
      expect(summary.numPages).toBeLessThan(complete.numPages);
      const texts: string[] = [];
      let floorPlans = 0;
      for (let page = 1; page <= summary.numPages; page++) {
        const sheet = await summary.getPage(page);
        const content = await sheet.getTextContent();
        if (sheet.view[2] > 1100) floorPlans++;
        texts.push(
          content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" "),
        );
      }
      const text = texts.join(" ");
      expect(text).toContain("Dossier sintetico");
      expect(text).toContain(
        "Potenze massime dichiarate: 6350 W caldo / 3810 W freddo",
      );
      expect(text).toContain("Metri richiesti / installati e capacita reale");
      expect(text).toContain("Vista frontale - tutti gli attacchi");
      expect(text).toContain("4 attacchi richiesti / 4 disegnabili");
      expect(text).toContain("M7");
      expect(text).toContain("CHAFFOTEAUX");
      expect(text).toContain("quota 0,15 m");
      // Planimetria senza quote dei muri: le misure sono nella tabella ambienti.
      expect(text).not.toContain("m interni");
      expect(text).not.toMatch(/W\d+\s*\/\s*\d,\d{2}/);
      expect(text).toContain("Misure interne m");
      expect(text).toMatch(/\d,\d{1,2} x \d,\d{1,2}; H \d,\d{1,2}/);
      expect(floorPlans).toBeGreaterThan(0);
      for (const floor of project.floors)
        expect(text).toContain(`Planimetria - ${floor.name}`);
      expect(text).not.toContain("Legenda - ");
      for (const warning of [
        "terminalConnection",
        "Altri avvisi raggruppati",
        "Anomalie",
        "Controlli",
        "AVVISO",
        "NON VALIDABILE",
        "da verificare",
        "Visualizzazione orientativa",
      ])
        expect(text).not.toContain(warning);
      expect(text).toContain(
        "Render degli ambienti e degli impianti del progetto",
      );
      for (const check of data.checks.filter(
        (item) => item.status === "invalid",
      ))
        expect(text).not.toContain(check.code);
      const fullText: string[] = [];
      for (let page = 1; page <= complete.numPages; page++) {
        const content = await (await complete.getPage(page)).getTextContent();
        fullText.push(
          content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" "),
        );
      }
      expect(fullText.join(" ")).toContain("terminalConnection");
      expect(fullText.join(" ")).toContain("AVVISO");
      expect(fullText.join(" ")).toContain("Legenda - ");
      // Nessuna quota muro nemmeno nel dossier tecnico.
      expect(fullText.join(" ")).not.toContain("m interni");
      expect(fullText.join(" ")).not.toMatch(/W\d+\s*\/\s*\d,\d{2}/);
      for (const floor of project.floors)
        expect(fullText.join(" ")).toContain(`Planimetria - ${floor.name}`);
      for (const balance of data.linearBalances) {
        expect(text).toContain(
          `${balance.airflowM3h.toLocaleString("it-IT", { maximumFractionDigits: 2 })} / ${balance.availableAirflowM3h.toLocaleString("it-IT", { maximumFractionDigits: 2 })} m³/h`,
        );
      }
    } finally {
      await completeTask.destroy();
      await summaryTask.destroy();
    }
  });
  it("non riporta dati degli impianti assenti e include gli accessori dei radiatori", async () => {
    const project = pdfQaFixture();
    project.hvacSystems = [];
    project.airTerminals = [];
    project.plenums = [];
    project.ducts = [];
    project.fanCoils = [];
    project.hydronicSystems = [];
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const read = async (bytes: Uint8Array) => {
      const task = pdfjs.getDocument({ data: bytes });
      const document = await task.promise;
      try {
        const pages: string[] = [];
        for (let page = 1; page <= document.numPages; page++) {
          const content = await (await document.getPage(page)).getTextContent();
          pages.push(
            content.items
              .map((item) => ("str" in item ? item.str : ""))
              .join(" "),
          );
        }
        return { text: pages.join(" "), pages: document.numPages };
      } finally {
        await task.destroy();
      }
    };
    const summary = await read(
      await renderDossierPdf(project, { variant: "summary" }),
    );
    for (const noun of [
      "STAFFE DI SOSTEGNO",
      "VALVOLA",
      "DETENTORE",
      "KIT COPRITUBO",
    ])
      expect(summary.text).toContain(noun);
    expect(summary.text).toContain("Distinta materiali");
    expect(summary.text).toContain("Descrizione / codici");
    expect(summary.text).toContain("Dimensioni");
    expect(summary.text).toMatch(/\d+ elementi/);
    for (const absent of [
      "Bilanci e plenum dedicati",
      "Nessun bilancio lineare disponibile",
      "Metri richiesti / installati e capacita reale",
      "Con modelli misti",
      "Vista frontale - tutti gli attacchi",
      "Pompe di calore e collegamenti idronici",
      "Diametri stacchi nominali",
    ])
      expect(summary.text).not.toContain(absent);
    const complete = await read(await renderDossierPdf(project));
    expect(complete.text).toContain("Distinta materiali - senza prezzi");
    expect(complete.text).not.toContain("Sistemi HVAC");
    expect(complete.text).not.toContain(
      "Nessun sistema split o canalizzato configurato",
    );
  });
  it("classifica gli stati per segmento senza tingere le celle descrittive", () => {
    // Segmento iniziale descrittivo con esito in coda.
    expect(statusSegmentTone("Punto documentato")).toBe("ok");
    expect(
      statusCellTone("Punto documentato; acustica non disponibile"),
    ).toBeNull();
    // Femminile assente dallo status storico.
    expect(statusSegmentTone("profondità non pubblicata")).toBe("pending");
    expect(
      statusCellTone("ingombro reale da verificare; profondità non pubblicata"),
    ).toBeNull();
    expect(statusSegmentTone("profondità non pubblicata")).toBe("pending");
    // Stato a metà cella: tono di segmento, non di cella.
    expect(statusSegmentTone("da verificare")).toBe("pending");
    expect(statusCellTone("2000 mm; da verificare; calculated")).toBeNull();
    // Descrittiva di campi non scelti: nessun tono cella (esito assente).
    expect(
      statusCellTone("non scelto; non scelto; non scelta; codice X1"),
    ).toBeNull();
    expect(statusCellTone("non scelta")).toBe("pending");
    // Prefisso numerico velocità/margine: tono intera cella.
    expect(statusCellTone("2,34 m/s; entro criterio")).toBe("ok");
    expect(statusCellTone("-1,20 / WARNING")).toBe("warning");
    expect(statusCellTone("sufficiente")).toBe("ok");
    // Descrittiva con misure ma non esito numerico: niente tono intero.
    expect(
      statusCellTone("quota 2,7 m; 0 gradi; plenum non collegato"),
    ).toBeNull();
  });
  it("compiles a monochrome dossier with images where canvas APIs are absent", async () => {
    const project = pdfQaFixture();
    const bytes = await renderDossierPdf(project, {
      variant: "summary",
      monochrome: true,
      renderImages: [
        {
          title: "Render di verifica",
          floorId: project.floors[0].id,
          mimeType: "image/jpeg",
          width: 1024,
          height: 1024,
          bytes: new Uint8Array(
            await readFile("public/materials3d/stone/basecolor.jpg"),
          ),
        },
      ],
    });
    const document = await PDFDocument.load(bytes);
    expect(document.getTitle()).toContain("bianco e nero");
    expect(document.getPageCount()).toBeGreaterThan(0);
  });
  it("draws the room label horizontal on a turned sheet for a narrow room", async () => {
    let project = createProject("Tavola ruotata", 35);
    project = addRectangle(project, project.floors[0].id, {
      width: 2,
      length: 9,
      height: 2.7,
      name: "Corridoio stretto",
    });
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({
      data: await renderDossierPdf(project),
    });
    const document = await task.promise;
    try {
      let nameItem: { transform: number[] } | undefined;
      for (let page = 1; page <= document.numPages && !nameItem; page++) {
        const content = await (await document.getPage(page)).getTextContent();
        for (const item of content.items) {
          if ("str" in item && item.str === "Corridoio stretto") {
            nameItem = item as { transform: number[] };
            break;
          }
        }
      }
      expect(nameItem).toBeTruthy();
      // Testo pagina-orizzontale (b≈0): la decisione ruota/non-ruota deve
      // tenere conto della tavola ruotata 90°.
      expect(Math.abs(nameItem!.transform[1])).toBeLessThan(0.01);
    } finally {
      await task.destroy();
    }
  });
});
