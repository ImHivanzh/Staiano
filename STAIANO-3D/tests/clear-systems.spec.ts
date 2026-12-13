import { readFileSync } from "node:fs";
import { expect, test } from "./browser-test";
import { openDisclosure } from "./ui-helpers";

// Al reload il boot cerca nell'archivio condiviso il progetto caricato da
// file locale: 404 atteso (stesso pattern di door-leaves.spec.ts).
test.use({ expectedHttpError: { status: 404, path: "/api/projects?id=" } });

test("Cancella impianto confirms, preserves the plan, supports undo and survives reload", async ({
  page,
}, info) => {
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/realistic-home.hvacproj");
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  async function exported() {
    await openDisclosure(page, "File");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Esporta copia del progetto", exact: true }).click();
    return JSON.parse(readFileSync((await (await download).path())!, "utf8"));
  }
  const before = await exported();
  await openDisclosure(page, "Modifica");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page
    .getByRole("button", { name: "Cancella impianto", exact: true })
    .click();
  expect((await exported()).hvacSystems).toEqual(before.hvacSystems);
  await openDisclosure(page, "Modifica");
  await page.screenshot({ path: info.outputPath("clear-systems-menu.png") });
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("tutti i piani");
    await dialog.accept();
  });
  await page
    .getByRole("button", { name: "Cancella impianto", exact: true })
    .click();
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  const cleared = await exported();
  for (const key of [
    "hvacSystems",
    "hydronicSystems",
    "radiators",
    "fanCoils",
    "airTerminals",
    "plenums",
    "ducts",
  ])
    expect(cleared[key] ?? []).toEqual([]);
  for (const key of [
    "id",
    "name",
    "walls",
    "openings",
    "pillars",
    "sourceFilesMetadata",
    "projectSettings",
  ])
    expect(cleared[key]).toEqual(before[key]);
  expect(cleared.rooms).toEqual(
    before.rooms.map((room: Record<string, unknown>) => ({
      ...room,
      systemType: "none",
      supplyPoints: 1,
      returnPoints: 1,
    })),
  );
  await page.keyboard.press("Control+z");
  expect((await exported()).hvacSystems).toEqual(before.hvacSystems);
  await page.keyboard.press("Control+y");
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  await page.reload();
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  expect((await exported()).hvacSystems).toEqual([]);
});

test("Cancella impianto svuota solo la variante attiva e lascia l'altra intatta", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const raw = JSON.parse(
    readFileSync("tests/fixtures/realistic-home.hvacproj", "utf8"),
  );
  const scenarioA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const scenarioB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const source = raw.hvacSystems.find(
    (system: { type: string }) => system.type === "ducted",
  )!;
  const systemBId = crypto.randomUUID();
  const systemB = structuredClone(source);
  systemB.id = systemBId;
  systemB.installationId = `installation-${systemBId}`;
  systemB.indoorUnits = systemB.indoorUnits.map(
    (unit: { id: string }) => ({ ...unit, id: crypto.randomUUID() }),
  );
  raw.hvacSystems.push(systemB);
  // Dispositivi propri della variante B, clonati da quelli di A: la macchina
  // in pianta, il terminale di A riclonato sull'impianto B, plenum macchina
  // e plenum bocchetta (come nel fixture edsc-plenum) e il flessibile tra
  // plenum bocchetta e terminale. Il clear di A non deve toccarli.
  const sourceTerminal = raw.airTerminals.find(
    (terminal: { systemId: string }) => terminal.systemId === source.id,
  )!;
  const machineBId = crypto.randomUUID();
  const machinePlenumBId = crypto.randomUUID();
  const terminalPlenumBId = crypto.randomUUID();
  const terminalBId = crypto.randomUUID();
  const ductBId = crypto.randomUUID();
  systemB.indoorUnits = [
    {
      id: machineBId,
      roomId: sourceTerminal.roomId,
      floorId: sourceTerminal.floorId,
      wallId: null,
      position: {
        x: sourceTerminal.position.x + 1,
        y: sourceTerminal.position.y,
      },
      rotation: 0,
      widthMm: 900,
      heightMm: 250,
      depthMm: 700,
      productId: `manual-${systemBId}`,
      catalogVersion: "manual",
      locked: false,
    },
  ];
  const terminalB = {
    ...structuredClone(sourceTerminal),
    id: terminalBId,
    systemId: systemBId,
    installationId: `installation-${systemBId}`,
    plenumId: terminalPlenumBId,
  };
  delete terminalB.pendingSystemId;
  raw.airTerminals.push(terminalB);
  raw.plenums = [
    {
      id: machinePlenumBId,
      systemId: systemBId,
      use: "supply",
      floorId: sourceTerminal.floorId,
      roomId: sourceTerminal.roomId,
      position: {
        x: sourceTerminal.position.x + 1,
        y: sourceTerminal.position.y,
      },
      rotation: 0,
      widthMm: 700,
      heightMm: 200,
      depthMm: 360,
      status: "proposed",
      elevationM: 2.55,
      locked: false,
      designSettings: {
        edgeClearanceMm: 25,
        portClearanceMm: 30,
        collarLengthMm: 60,
        minimumBoxDepthMm: 300,
        expansionHalfAngleDeg: 7.5,
        faceWidthMm: null,
      },
    },
    {
      id: terminalPlenumBId,
      systemId: systemBId,
      attachmentId: terminalBId,
      portCount: 1,
      portDiameterMm: 100,
      material: "insulated",
      use: "supply",
      floorId: sourceTerminal.floorId,
      roomId: sourceTerminal.roomId,
      position: { ...sourceTerminal.position },
      rotation: 0,
      widthMm: 500,
      heightMm: 200,
      depthMm: 500,
      status: "proposed",
      elevationM: 2.55,
      locked: false,
      designSettings: null,
    },
  ];
  raw.ducts = [
    {
      id: ductBId,
      systemId: systemBId,
      plenumId: terminalPlenumBId,
      terminalId: terminalBId,
      branchId: `${terminalPlenumBId}:0`,
      kind: "flexible",
      shape: "circle",
      diameterMm: 100,
      widthMm: null,
      heightMm: null,
      routing: "orthogonal",
      waypoints: [],
      decisionOrigin: "suggested",
      locked: false,
    },
  ];
  raw.scenarios = [
    { id: scenarioA, label: "Variante A" },
    { id: scenarioB, label: "Variante B" },
  ];
  raw.activeScenarioId = scenarioA;
  raw.installations = [
    {
      id: `installation-${systemBId}`,
      scenarioId: scenarioB,
      name: "Impianto variante B",
      type: "ducted",
      roomIds: systemB.roomIds,
    },
  ];
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "plan.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(raw)),
  });
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  await expect(
    page.getByRole("combobox", { name: "Scenario attivo" }),
  ).toContainText("Variante A");
  async function exported() {
    await openDisclosure(page, "File");
    const download = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Esporta copia del progetto", exact: true })
      .click();
    return JSON.parse(readFileSync((await (await download).path())!, "utf8"));
  }
  const before = await exported();
  expect(before.hvacSystems.map((system: { id: string }) => system.id)).toEqual(
    expect.arrayContaining([source.id, systemBId]),
  );
  // I dispositivi B sopravvivono al caricamento: sono il controllo positivo.
  expect(before.plenums.map((item: { id: string }) => item.id)).toEqual([
    machinePlenumBId,
    terminalPlenumBId,
  ]);
  expect(before.ducts.map((item: { id: string }) => item.id)).toEqual([ductBId]);
  expect(before.airTerminals.map((item: { id: string }) => item.id)).toContain(
    terminalBId,
  );

  await openDisclosure(page, "Modifica");
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("Variante A");
    expect(dialog.message()).toContain("altre varianti restano intatte");
    await dialog.accept();
  });
  await page
    .getByRole("button", { name: "Cancella impianto", exact: true })
    .click();
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  await page.screenshot({ path: info.outputPath("clear-variant-a.png") });

  const cleared = await exported();
  // Nel completo resta solo il sistema della variante B, con i suoi device.
  expect(
    cleared.hvacSystems.map((system: { id: string }) => system.id),
  ).toEqual([systemBId]);
  expect(cleared.installations.map((item: { id: string }) => item.id)).toEqual(
    [`installation-${systemBId}`],
  );
  expect(cleared.plenums.map((item: { id: string }) => item.id)).toEqual([
    machinePlenumBId,
    terminalPlenumBId,
  ]);
  // Il sync può generare il ramo gemello lato plenum macchina: tutti i
  // canali presenti sono comunque e solo della variante B.
  expect(cleared.ducts.map((item: { id: string }) => item.id)).toContain(ductBId);
  expect(
    cleared.ducts.every((item: { systemId: string }) => item.systemId === systemBId),
  ).toBe(true);
  expect(cleared.airTerminals.map((item: { id: string }) => item.id)).toEqual([
    terminalBId,
  ]);

  // Reload: lo stato salvato deve tenere — è la prova che l'esclusione
  // regge alla normalizzazione, non solo in memoria.
  await page.reload();
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  await expect(
    page.getByRole("combobox", { name: "Scenario attivo" }),
  ).toContainText("Variante A");

  // Riattivando la variante B impianto e device sono tutti presenti e la
  // sua vista è completa (il terminale B è disegnato in pianta).
  await page.getByRole("combobox", { name: "Scenario attivo" }).click();
  await page
    .getByRole("listbox", { name: "Scenario attivo" })
    .getByRole("option", { name: "Variante B", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Scenario attivo" }),
  ).toContainText("Variante B");
  await expect(
    page.locator(
      `[data-testid="terminal-supply"][data-device-id="${terminalBId}"]`,
    ),
  ).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("clear-variant-b.png") });
  const onB = await exported();
  expect(onB.hvacSystems.map((system: { id: string }) => system.id)).toEqual([
    systemBId,
  ]);
  expect(onB.installations.map((item: { id: string }) => item.id)).toEqual([
    `installation-${systemBId}`,
  ]);
  expect(onB.plenums.map((item: { id: string }) => item.id)).toEqual([
    machinePlenumBId,
    terminalPlenumBId,
  ]);
  expect(onB.ducts.map((item: { id: string }) => item.id)).toContain(ductBId);
  expect(
    onB.ducts.every((item: { systemId: string }) => item.systemId === systemBId),
  ).toBe(true);
  expect(onB.airTerminals.map((item: { id: string }) => item.id)).toEqual([
    terminalBId,
  ]);

  // Tornando alla variante A dopo il reload: la sua vista resta vuota (il
  // terminale B sparisce dalla pianta) e nel completo non c'è traccia di A.
  await page.getByRole("combobox", { name: "Scenario attivo" }).click();
  await page
    .getByRole("listbox", { name: "Scenario attivo" })
    .getByRole("option", { name: "Variante A", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Scenario attivo" }),
  ).toContainText("Variante A");
  await expect(
    page.locator(
      `[data-testid="terminal-supply"][data-device-id="${terminalBId}"]`,
    ),
  ).toHaveCount(0);
  const onA = await exported();
  expect(onA.hvacSystems.map((system: { id: string }) => system.id)).toEqual([
    systemBId,
  ]);
  expect(onA.airTerminals.map((item: { id: string }) => item.id)).toEqual([
    terminalBId,
  ]);
});
