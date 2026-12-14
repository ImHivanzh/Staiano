import { test, expect } from "./browser-test";
import { openDisclosure, proceedPastExportChecks } from "./ui-helpers";
import { execFileSync } from "node:child_process";
import type { Project } from "../src/schemas/project";
import { PDFDocument, PDFName, PDFDict } from "pdf-lib";
import { mkdir, readFile } from "node:fs/promises";
function pdfQaFixture(): Project {
  const project: Project = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        "import {pdfQaFixture} from './scripts/verification/pdf-fixture.ts';console.log(JSON.stringify(pdfQaFixture()));",
      ],
      { encoding: "utf8" },
    ),
  );
  project.rooms[0].ceilingHeightM = project.rooms[0].heightM - 0.3;
  return project;
}

test("complete and summary dossiers always include the real 3D render and identify plenum machines", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto("/");
  const project = pdfQaFixture();
  await page.getByTestId("project-file").setInputFiles({
    name: "dossier-qa.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
  await mkdir(".cache/report-fixes", { recursive: true });
  for (const variant of ["complete", "summary"] as const) {
    await openDisclosure(page, "File");
    await expect(
      page.getByRole("checkbox", { name: "Includi render 3D" }),
    ).toHaveCount(0);
    await page
      .getByLabel("Tipo dossier", { exact: true })
      .selectOption(variant);
    const downloaded = page.waitForEvent("download", { timeout: 60000 });
    await page
      .getByRole("button", { name: "Dossier PDF", exact: true })
      .click();
    await proceedPastExportChecks(page);
    const download = await downloaded;
    const bytes = await readFile((await download.path())!);
    const pdf = await PDFDocument.load(bytes);
    const renders = pdf
      .getPages()
      .filter(
        (p) =>
          Math.abs(p.getWidth() - 841.89) < 0.1 &&
          Math.abs(p.getHeight() - 595.28) < 0.1,
      );
    expect(renders).toHaveLength(
      project.rooms.length +
        project.floors.filter((floor) =>
          project.walls.some((wall) => wall.floorId === floor.id),
        ).length,
    );
    for (const render of renders)
      expect(
        render.node.Resources()!.lookup(PDFName.of("XObject"), PDFDict).values()
          .length,
      ).toBeGreaterThan(0);
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes) }),
      document = await task.promise;
    const texts: string[] = [];
    for (let i = 1; i <= document.numPages; i++)
      texts.push(
        (await (await document.getPage(i)).getTextContent()).items
          .map((item) => ("str" in item ? item.str : ""))
          .join(" "),
      );
    expect(texts.join(" ")).toContain("Mitsubishi Electric");
    expect(texts.join(" ")).toContain("Daikin");
    for (const room of project.rooms)
      expect(texts.join(" ")).toContain(room.name);
    expect(texts.join(" ")).not.toMatch(/\bMACCHINA\b/);
    await task.destroy();
    await download.saveAs(`.cache/report-fixes/dossier-${variant}.pdf`);
  }
});

test("operator downloads a native SKP with the imported plan, architecture and devices", async ({
  page,
}) => {
  test.setTimeout(150000);
  await page.goto("/");
  const project = pdfQaFixture();
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    const c = canvas.getContext("2d")!;
    c.fillStyle = "white";
    c.fillRect(0, 0, 200, 100);
    c.strokeRect(2, 2, 196, 96);
    return canvas.toDataURL("image/png");
  });
  project.floors[0].background = {
    dataUrl,
    widthPx: 200,
    heightPx: 100,
    metersPerPixel: 0.1,
    origin: { x: 0, y: 0 },
    opacity: 1,
    filename: "planimetria-qa.png",
  };
  await page.getByTestId("project-file").setInputFiles({
    name: "modello-qa.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
  await openDisclosure(page, "File");
  // Il body del POST viaggia come Blob in streaming: Playwright non lo
  // espone via postDataJSON, lo cattura un wrapper fetch in pagina.
  await page.evaluate(() => {
    const w = window as unknown as {
      __skpPayload?: string;
      fetch: typeof fetch;
    };
    const orig = w.fetch.bind(window);
    w.fetch = async (...args: Parameters<typeof fetch>) => {
      try {
        const [u, init] = args;
        const url =
          typeof u === "string" ? u : u instanceof Request ? u.url : "";
        if (
          url.includes("/api/export/sketchup") &&
          init?.method === "POST" &&
          init.body instanceof Blob
        )
          w.__skpPayload = await init.body.text();
      } catch {
        /* il test fallirà sotto sull'asserzione payload */
      }
      return orig(...args);
    };
  });
  const downloaded = page.waitForEvent("download", { timeout: 120000 });
  await page
    .getByRole("button", { name: "Scarica modello SKP", exact: true })
    .click();
  await proceedPastExportChecks(page);
  const download = await downloaded;
  const payload = JSON.parse(
    await page.evaluate(
      () =>
        (window as unknown as { __skpPayload?: string }).__skpPayload ?? "{}",
    ),
  );
  const applianceMeshes = payload.meshes.filter(
    (mesh: { groupId?: string }) => mesh.groupId,
  );
  const terminalGroups = new Map<string, string>();
  for (const mesh of applianceMeshes) {
    if (mesh.name.startsWith("Bocchetta_"))
      terminalGroups.set(mesh.groupId, mesh.name);
  }
  expect(terminalGroups.size).toBe(project.airTerminals.length);
  // Dopo il consolidamento per colore un gruppo può avere una sola mesh.
  for (const groupId of terminalGroups.keys())
    expect(
      applianceMeshes.filter(
        (mesh: { groupId?: string }) => mesh.groupId === groupId,
      ).length,
    ).toBeGreaterThanOrEqual(1);
  const wallMeshes = payload.meshes.filter(
    (mesh: { groupId?: string; name: string }) =>
      mesh.groupId && /^Muro_/.test(mesh.name),
  );
  const wallGroupIds = new Set(
    wallMeshes.map((mesh: { groupId?: string }) => mesh.groupId),
  );
  expect(wallGroupIds.size).toBe(
    project.walls.filter((wall) => wall.floorId === project.floors[0].id)
      .length,
  );
  for (const groupId of wallGroupIds)
    expect(
      wallMeshes.filter(
        (mesh: { groupId?: string }) => mesh.groupId === groupId,
      ).length,
    ).toBeGreaterThan(1);
  const fanCoilGroups = new Set(
    applianceMeshes
      .filter((mesh: { name: string }) =>
        mesh.name.startsWith("Ventilconvettore_"),
      )
      .map((mesh: { groupId: string }) => mesh.groupId),
  );
  expect(fanCoilGroups.size).toBe(project.fanCoils?.length ?? 0);
  const ceilings = payload.meshes.filter((mesh: { name: string }) =>
    mesh.name.startsWith("Controsoffitto_"),
  );
  expect(ceilings.length).toBeGreaterThan(0);
  expect(
    ceilings[0].vertices
      .filter((_: number, i: number) => i % 3 === 2)
      .every(
        (z: number) => Math.abs(z - project.rooms[0].ceilingHeightM!) < 1e-5,
      ),
  ).toBe(true);
  // Tubi acqua idronici fuori dall'SKP (la fixture ha un circuito reale:
  // senza esclusione ci sarebbero mesh Tubo_* con tag Idraulica).
  expect(
    project.hydronicSystems?.[0]?.fanCoilIds.length ?? 0,
  ).toBeGreaterThan(0);
  expect(
    payload.meshes.filter((mesh: { name: string }) =>
      mesh.name.startsWith("Tubo_"),
    ),
  ).toHaveLength(0);
  expect(
    payload.meshes.filter((mesh: { tag: string }) => mesh.tag === "Idraulica"),
  ).toHaveLength(0);
  // Il resto dell'idronico resta: pompa di calore esportata, senza i tubi.
  expect(
    payload.meshes.some((mesh: { name: string }) =>
      mesh.name.startsWith("PompaDiCalore_"),
    ),
  ).toBe(true);
  // Canali aria invariati.
  expect(
    payload.meshes.some(
      (mesh: { name: string }) =>
        mesh.name.startsWith("Canal_") || mesh.name.startsWith("Flessibile_"),
    ),
  ).toBe(true);
  expect(download.suggestedFilename()).toMatch(/\.skp$/);
  const bytes = await readFile((await download.path())!);
  expect(bytes.length).toBeGreaterThan(5000);
  await mkdir(".cache/report-fixes", { recursive: true });
  await download.saveAs(".cache/report-fixes/staiano-modello.skp");
  await expect(page.locator("[data-staiano-skp-export]")).toHaveCount(0);
  await expect(page.locator('.notifica-toast[data-tone="error"]')).toHaveCount(
    0,
  );
});

test("selected radiator exports alone as SKP from the 3D action bar", async ({
  page,
}) => {
  test.setTimeout(150000);
  await page.goto("/");
  const project = pdfQaFixture();
  expect(project.radiators.length).toBeGreaterThan(0);
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 200;
    canvas.height = 100;
    const c = canvas.getContext("2d")!;
    c.fillStyle = "white";
    c.fillRect(0, 0, 200, 100);
    return canvas.toDataURL("image/png");
  });
  project.floors[0].background = {
    dataUrl,
    widthPx: 200,
    heightPx: 100,
    metersPerPixel: 0.1,
    origin: { x: 0, y: 0 },
    opacity: 1,
    filename: "planimetria-qa.png",
  };
  await page.getByTestId("project-file").setInputFiles({
    name: "singolo-qa.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
  await page.evaluate(() => {
    const w = window as unknown as {
      __skpPayload?: string;
      fetch: typeof fetch;
    };
    const orig = w.fetch.bind(window);
    w.fetch = async (...args: Parameters<typeof fetch>) => {
      try {
        const [u, init] = args;
        const url =
          typeof u === "string" ? u : u instanceof Request ? u.url : "";
        if (
          url.includes("/api/export/sketchup") &&
          init?.method === "POST" &&
          init.body instanceof Blob
        )
          w.__skpPayload = await init.body.text();
      } catch {
        /* il test fallirà sotto sull'asserzione payload */
      }
      return orig(...args);
    };
  });
  // Il centro del radiatore 2D è coperto dal poligono stanza: dispatch diretto.
  await page.getByTestId("radiator-2d").first().dispatchEvent("click");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.getByTestId("viewer-3d").locator("canvas");
  await expect(canvas).toHaveAttribute("data-rendered", "true", {
    timeout: 30000,
  });
  await expect(canvas).toHaveAttribute(
    "data-selection",
    project.radiators[0].id,
  );
  const downloaded = page.waitForEvent("download", { timeout: 120000 });
  await page
    .getByRole("button", { name: "Scarica SKP", exact: true })
    .click();
  await proceedPastExportChecks(page);
  const download = await downloaded;
  const payload = JSON.parse(
    await page.evaluate(
      () =>
        (window as unknown as { __skpPayload?: string }).__skpPayload ?? "{}",
    ),
  );
  expect(payload.background).toBeNull();
  expect(payload.meshes.length).toBeGreaterThan(0);
  // Corpo e accessori (valvola/detentore) viaggiano in gruppi SKP separati:
  // due groupId distinti, uno per `<device>` e uno per `<device>_Accessori`.
  const groupIds = [
    ...new Set(
      payload.meshes.map((mesh: { groupId?: string }) => mesh.groupId),
    ),
  ];
  expect(groupIds).toHaveLength(2);
  const groupNames = groupIds.map(
    (groupId) =>
      payload.meshes.find(
        (mesh: { groupId?: string }) => mesh.groupId === groupId,
      ).name as string,
  );
  expect(
    groupNames.some(
      (name) => /^Radiatore_.+/.test(name) && !name.endsWith("_Accessori"),
    ),
  ).toBe(true);
  expect(
    groupNames.some((name) => /^Radiatore_.+_Accessori$/.test(name)),
  ).toBe(true);
  expect(
    payload.meshes.every((mesh: { name: string }) =>
      mesh.name.startsWith("Radiatore_"),
    ),
  ).toBe(true);
  expect(
    payload.meshes.some((mesh: { name: string }) =>
      mesh.name.startsWith("Muro_"),
    ),
  ).toBe(false);
  expect(download.suggestedFilename()).toMatch(/\.skp$/);
  const bytes = await readFile((await download.path())!);
  expect(bytes.length).toBeGreaterThan(5000);
  await expect(page.locator("[data-staiano-skp-export]")).toHaveCount(0);
  await expect(page.locator('.notifica-toast[data-tone="error"]')).toHaveCount(
    0,
  );
});
