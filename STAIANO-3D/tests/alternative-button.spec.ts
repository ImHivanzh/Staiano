import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./browser-test";

const legacy = JSON.parse(
  readFileSync(".cache/guided-ui-fixtures.json", "utf8"),
).empty;

async function createRoom(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  const rectangle = page.getByRole("dialog");
  await expect(rectangle).toBeVisible();
  await rectangle.locator('input[name="name"]').fill("camera");
  await rectangle
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
}

async function load(page: Page, raw: typeof legacy) {
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "plan.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(raw)),
  });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(raw.name);
}

// Il trigger mostra la voce attiva; aperta la lista, l'opzione è marcata.
async function expectActiveScenario(page: Page, label: string) {
  const trigger = page.getByRole("combobox", { name: "Scenario attivo" });
  await expect(trigger).toContainText(label);
  await trigger.click();
  await expect(
    page
      .getByRole("listbox", { name: "Scenario attivo" })
      .getByRole("option", { name: label, exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
}

test("«Aggiungi alternativa» gestisce annullo, nome di default e nome personalizzato", async ({
  page,
}) => {
  await createRoom(page);
  const add = page.getByRole("button", {
    name: "Aggiungi alternativa",
    exact: true,
  });
  await expect(add).toBeVisible();
  await expect(add).toBeEnabled();
  // Annullo del prompt: nessun scenario creato.
  page.once("dialog", (dialog) => dialog.dismiss());
  await add.click();
  await expect(
    page.getByRole("combobox", { name: "Scenario attivo" }),
  ).toHaveCount(0);
  // Prompt accettato senza digitare (default proposto): crea il nome di
  // default e lo attiva. `accept()` senza argomento invia stringa vuota.
  page.once("dialog", (dialog) => dialog.accept(dialog.defaultValue()));
  await add.click();
  await expectActiveScenario(page, "Alternativa 1");
  await expect(
    page.getByRole("combobox", { name: "Scenario attivo" }),
  ).not.toContainText("Tutti (completo)");
  // Nome personalizzato: secondo scenario creato e subito attivo.
  page.once("dialog", (dialog) => dialog.accept("Alternativa prova"));
  await add.click();
  await expectActiveScenario(page, "Alternativa prova");
  // Nome oltre 100 caratteri: troncato a 100, scenario comunque creato.
  page.once("dialog", (dialog) => dialog.accept("x".repeat(150)));
  await add.click();
  await expectActiveScenario(page, "x".repeat(100));
  // Taglio a 100 su una coppia surrogate: resta solo il testo valido.
  page.once("dialog", (dialog) => dialog.accept(`${"y".repeat(99)}😀 resto`));
  await add.click();
  await expectActiveScenario(page, "y".repeat(99));
});

test("il nome di default salta le etichette esistenti (anche in cassa diversa)", async ({
  page,
}) => {
  const raw = structuredClone(legacy);
  raw.scenarios = [
    { id: "scen-1", label: "alternativa 1" },
    { id: "scen-3", label: "Alternativa 3" },
  ];
  raw.activeScenarioId = null;
  await load(page, raw);
  let proposed = "";
  page.once("dialog", (dialog) => {
    proposed = dialog.defaultValue();
    void dialog.dismiss();
  });
  await page
    .getByRole("button", { name: "Aggiungi alternativa", exact: true })
    .click();
  await expect.poll(() => proposed).toBe("Alternativa 2");
});

test("con scenario attivo i flessibili esclusi spariscono dalla pianta 2D", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1440, height: 950 });
  // Fixture clonata in-memory con un controllo positivo: un secondo
  // flessibile agganciato a un sistema orfano legacy (hvacSystem senza
  // installation: al load ensureInstallations gli materializza
  // l'installazione `installation-<systemId>` senza scenarioId ed
  // esclusioni, quindi resta nel pool di scenarioProject in ogni
  // scenario). Plenum macchina, plenum bocchetta (attachmentId),
  // terminale e duct clonati con id propri e agganci coerenti col
  // fixture originale. Lo scenario è nella forma salvata su file
  // (esclusione già stampata sull'installazione originale): uno
  // scenario creato da UI stamperebbe l'esclusione anche
  // sull'installazione appena materializzata dell'orfano.
  const raw = JSON.parse(
    readFileSync("tests/fixtures/edsc-plenum.hvacproj", "utf8"),
  );
  const origDuct = raw.ducts.find(
    (item: { kind: string }) => item.kind === "flexible",
  )!;
  const origSystem = raw.hvacSystems.find(
    (item: { id: string }) => item.id === origDuct.systemId,
  )!;
  const origTerminal = raw.airTerminals.find(
    (item: { id: string }) => item.id === origDuct.terminalId,
  )!;
  const origTermPlenum = raw.plenums.find(
    (item: { id: string }) => item.id === origDuct.plenumId,
  )!;
  const origMachinePlenum = raw.plenums.find(
    (item: { systemId: string; attachmentId?: string }) =>
      item.systemId === origSystem.id && item.attachmentId === undefined,
  )!;
  const orphanSystemId = "11111111-1111-4111-8111-111111111111";
  const orphanUnitId = "22222222-2222-4222-8222-222222222222";
  const orphanMachinePlenumId = "33333333-3333-4333-8333-333333333333";
  const orphanPlenumId = "44444444-4444-4444-8444-444444444444";
  const orphanTerminalId = "55555555-5555-4555-8555-555555555555";
  const orphanDuctId = "66666666-6666-4666-8666-666666666666";
  const orphanSystem = structuredClone(origSystem);
  orphanSystem.id = orphanSystemId;
  delete orphanSystem.installationId;
  orphanSystem.indoorUnits = orphanSystem.indoorUnits.map(
    (unit: { id: string }) => ({ ...unit, id: orphanUnitId }),
  );
  raw.hvacSystems.push(orphanSystem);
  raw.plenums.push(
    {
      ...structuredClone(origMachinePlenum),
      id: orphanMachinePlenumId,
      systemId: orphanSystemId,
    },
    {
      ...structuredClone(origTermPlenum),
      id: orphanPlenumId,
      systemId: orphanSystemId,
      attachmentId: orphanTerminalId,
    },
  );
  raw.airTerminals.push({
    ...structuredClone(origTerminal),
    id: orphanTerminalId,
    systemId: orphanSystemId,
    plenumId: orphanPlenumId,
  });
  raw.ducts.push({
    ...structuredClone(origDuct),
    id: orphanDuctId,
    systemId: orphanSystemId,
    plenumId: orphanPlenumId,
    terminalId: orphanTerminalId,
    branchId: `${orphanPlenumId}:0`,
  });
  const scenarioId = "77777777-7777-4777-8777-777777777777";
  raw.scenarios = [{ id: scenarioId, label: "Alternativa esclusa" }];
  raw.activeScenarioId = null;
  const origInstallation = raw.installations.find(
    (item: { id: string }) => item.id === origSystem.installationId,
  )!;
  origInstallation.scenarioExclusions = [scenarioId];
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "edsc-plenum.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(raw)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await expect(plan).toBeVisible();
  const editable = (ductId: string) =>
    plan.locator(`[data-testid="editable-duct-2d"][data-duct-id="${ductId}"]`);
  const flexibleControls = page.getByRole("region", {
    name: "Modifica grafica flessibili 2D",
  });
  const openFlexible = async () => {
    await page.getByRole("button", { name: "Flessibili", exact: true }).click();
    await expect(flexibleControls).toBeVisible();
  };
  const closeFlexible = async () => {
    await flexibleControls
      .getByRole("button", { name: "Termina modifica", exact: true })
      .click();
    await expect(flexibleControls).toHaveCount(0);
  };
  // Tutti (completo): originale e orfano in pianta e nello strato flessibili.
  await expect(plan.getByTestId("duct-2d")).toHaveCount(2);
  await expect(plan.getByTestId("air-connection")).toHaveCount(2);
  await openFlexible();
  await expect(editable(origDuct.id)).toHaveCount(1);
  await expect(editable(orphanDuctId)).toHaveCount(1);
  await closeFlexible();
  // Selezione esplicita del flessibile originale in «Tutti»: si riapre la
  // modifica e lo si seleziona dal suo editable, senza chiuderla prima
  // dello scenario (closeFlexible azzererebbe la selezione). Invio da
  // tastiera, non clic: il percorso dell'orfano clonato è identico e la sua
  // polyline sta sopra, quindi intercetta il puntatore a ogni punto; Enter
  // usa lo stesso handler di selezione (polyline role=button, tabindex=0).
  await openFlexible();
  await editable(origDuct.id).press("Enter");
  await expect(editable(origDuct.id)).toHaveAttribute("aria-pressed", "true");
  await expect(flexibleControls).toContainText("Trascina i punti");
  await expect(
    flexibleControls.getByRole("button", {
      name: "Aggiungi curva",
      exact: true,
    }),
  ).toBeEnabled();
  // Scenario salvato attivo: l'installazione pre-esistente ne è esclusa e
  // il suo flessibile sparisce; l'orfano legacy resta (pool in ogni scenario).
  await page.getByRole("combobox", { name: "Scenario attivo" }).click();
  await page
    .getByRole("listbox", { name: "Scenario attivo" })
    .getByRole("option", { name: "Alternativa esclusa", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Scenario attivo" }),
  ).toContainText("Alternativa esclusa");
  // La modifica flessibili è ancora aperta, ma la selezione sul flessibile
  // escluso è sparita: toolbar senza selezione e pulsanti curva disabilitati.
  await expect(editable(origDuct.id)).toHaveCount(0);
  await expect(flexibleControls).toContainText(
    "Seleziona un flessibile in pianta",
  );
  await expect(
    flexibleControls.getByRole("button", {
      name: "Aggiungi curva",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    flexibleControls.getByRole("button", {
      name: "Rimuovi curva",
      exact: true,
    }),
  ).toBeDisabled();
  // A modifica chiusa tornano visibili anche le duct-2d flessibili: solo
  // l'orfano legacy resta, per costruzione del fixture.
  await closeFlexible();
  await expect(plan.getByTestId("duct-2d")).toHaveCount(1);
  await expect(plan.getByTestId("air-connection")).toHaveCount(1);
  await openFlexible();
  await expect(editable(origDuct.id)).toHaveCount(0);
  await expect(editable(orphanDuctId)).toHaveCount(1);
  await closeFlexible();
  await page.getByRole("combobox", { name: "Scenario attivo" }).click();
  await page
    .getByRole("listbox", { name: "Scenario attivo" })
    .getByRole("option", { name: "Tutti (completo)", exact: true })
    .click();
  await expect(plan.getByTestId("duct-2d")).toHaveCount(2);
  await expect(plan.getByTestId("air-connection")).toHaveCount(2);
  await openFlexible();
  await expect(editable(origDuct.id)).toHaveCount(1);
  await expect(editable(orphanDuctId)).toHaveCount(1);
  await closeFlexible();
});

test("«Aggiungi alternativa» è disabilitato con 20 scenari", async ({
  page,
}) => {
  const raw = structuredClone(legacy);
  raw.scenarios = Array.from({ length: 20 }, (_, i) => ({
    id: `scen-${i}`,
    label: `Alternativa ${i + 1}`,
  }));
  raw.activeScenarioId = null;
  await load(page, raw);
  await expect(
    page.getByRole("button", { name: "Aggiungi alternativa", exact: true }),
  ).toBeDisabled();
});
