import { readFileSync } from "node:fs";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./browser-test";
import { ega6WallProject } from "./ui-helpers";

// Lazy: il globalSetup genera il fixture dopo la collection (v. alternative-button).
function guidedLegacy() {
  return JSON.parse(readFileSync(".cache/guided-ui-fixtures.json", "utf8"))
    .empty;
}
async function load(page: Page, raw = guidedLegacy()) {
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "plan.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(raw)),
  });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(raw.name);
}
async function launch(page: Page) {
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await expect(plan).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Lavora sull’impianto" }),
  ).toHaveCount(0);
  return plan;
}

const drawingSummary = (plan: Locator) =>
  plan.locator('summary[aria-label="Disegno e misure"]');

/** Apre il menu Disegno e attende un bottone palette visibile (menu aperto). */
async function openDrawing(plan: Locator, paletteButton: Locator) {
  await drawingSummary(plan).click();
  await expect(paletteButton).toBeVisible();
}

/**
 * aria-pressed letto a menu aperto: a menu chiuso i bottoni della palette
 * escono dall'albero a11y e getByRole non li trova.
 */
async function expectPalettePressed(
  plan: Locator,
  button: Locator,
  pressed: "true" | "false",
) {
  await openDrawing(plan, button);
  await expect(button).toHaveAttribute("aria-pressed", pressed);
  await drawingSummary(plan).click();
}

const rotateButton = (plan: Locator) =>
  plan.getByRole("button", { name: "Ruota 90°", exact: true });
const toastWith = (page: Page, text: string) =>
  page.getByRole("status").filter({ hasText: text });

test("palette da bocchetta: armamento, creazione falsa trave e disarmo con Escape", async ({
  page,
}) => {
  test.setTimeout(120000);
  await load(page, ega6WallProject());
  const plan = await launch(page);
  await expect(plan.getByTestId("terminal-return")).toHaveCount(2);
  // Selezione locale attiva prima dell'armamento: azioni locali visibili.
  await plan.getByTestId("terminal-return").first().click();
  await expect(rotateButton(plan)).toBeVisible();
  await expect(
    plan.locator('summary[aria-label="Azioni bocchetta"]'),
  ).toBeVisible();
  const beam = plan.getByRole("button", {
    name: "Falsa trave da bocchetta",
    exact: true,
  });
  await openDrawing(plan, beam);
  await beam.click();
  // Reset da subscribe: selectedId locale e azioni locali spariscono.
  await expect(rotateButton(plan)).toHaveCount(0);
  await expect(
    plan.locator('summary[aria-label="Azioni bocchetta"]'),
  ).toHaveCount(0);
  await expect(
    plan.locator("p").filter({
      hasText: "Falsa trave da bocchetta: clicca una bocchetta",
    }),
  ).toBeVisible();
  await expectPalettePressed(plan, beam, "true");
  await plan.getByTestId("terminal-return").first().click();
  await expect(
    plan.locator('[data-testid="pillar-2d"][aria-label^="Falsa trave"]'),
  ).toHaveCount(1);
  // La creazione riseleziona la bocchetta e mostra il toast locale.
  await expect(toastWith(page, "Falsa trave creata:")).toBeVisible();
  await expect(rotateButton(plan)).toBeVisible();
  // Banner locale del mode (il <p> status di GraphicalDuctedConfigurator,
  // non il toast globale): prima del riarmo mostra l'istruzione del mode
  // armato, mai il notice "creata" (quello vive solo nel toast volatile).
  const localBeamNotice = plan.locator("p").filter({
    hasText: "Falsa trave da bocchetta: clicca una bocchetta",
  });
  await expect(localBeamNotice).toBeVisible();
  await expect(localBeamNotice).not.toContainText("Falsa trave creata:");
  // Lo strumento resta armato dopo la creazione.
  await expectPalettePressed(plan, beam, "true");
  // Riarmo stesso mode da palette: la transizione forzata resetta gli
  // stati locali (selectedId/notice) senza disarmare lo strumento.
  await openDrawing(plan, beam);
  await beam.click();
  await expect(rotateButton(plan)).toHaveCount(0);
  await expect(toastWith(page, "Falsa trave creata:")).toHaveCount(0);
  await expect(localBeamNotice).toBeVisible();
  await expect(localBeamNotice).not.toContainText("Falsa trave creata:");
  await expectPalettePressed(plan, beam, "true");
  await page.keyboard.press("Escape");
  await expectPalettePressed(plan, beam, "false");
  await expect(plan).not.toContainText(
    "Falsa trave da bocchetta: clicca una bocchetta",
  );
});

test("palette finto pilastro da bocchetta: creazione, riarmo e disarmo con Escape", async ({
  page,
}) => {
  test.setTimeout(120000);
  await load(page, ega6WallProject());
  const plan = await launch(page);
  await expect(plan.getByTestId("terminal-return")).toHaveCount(2);
  await plan.getByTestId("terminal-return").last().click();
  await expect(rotateButton(plan)).toBeVisible();
  const pillar = plan.getByRole("button", {
    name: "Finto pilastro da bocchetta",
    exact: true,
  });
  await openDrawing(plan, pillar);
  await pillar.click();
  await expect(rotateButton(plan)).toHaveCount(0);
  await expect(
    plan.locator("p").filter({
      hasText: "Finto pilastro da bocchetta: clicca una bocchetta",
    }),
  ).toBeVisible();
  await expectPalettePressed(plan, pillar, "true");
  await plan.getByTestId("terminal-return").first().click();
  await expect(
    plan.locator('[data-testid="pillar-2d"][aria-label^="Finto pilastro"]'),
  ).toHaveCount(1);
  await expect(toastWith(page, "Finto pilastro creato:")).toBeVisible();
  await expect(rotateButton(plan)).toBeVisible();
  // Banner locale del mode (<p> status di GraphicalDuctedConfigurator):
  // prima del riarmo è l'istruzione del mode, non il notice "creato".
  const localPillarNotice = plan.locator("p").filter({
    hasText: "Finto pilastro da bocchetta: clicca una bocchetta",
  });
  await expect(localPillarNotice).toBeVisible();
  await expect(localPillarNotice).not.toContainText("Finto pilastro creato:");
  await expectPalettePressed(plan, pillar, "true");
  // Riarmo stesso mode: reset degli stati locali, strumento ancora armato.
  await openDrawing(plan, pillar);
  await pillar.click();
  await expect(rotateButton(plan)).toHaveCount(0);
  await expect(toastWith(page, "Finto pilastro creato:")).toHaveCount(0);
  await expect(localPillarNotice).toBeVisible();
  await expect(localPillarNotice).not.toContainText("Finto pilastro creato:");
  await expectPalettePressed(plan, pillar, "true");
  await page.keyboard.press("Escape");
  await expectPalettePressed(plan, pillar, "false");
  await expect(plan).not.toContainText(
    "Finto pilastro da bocchetta: clicca una bocchetta",
  );
});

test("senza stanze la palette non mostra i bottoni da bocchetta", async ({
  page,
}) => {
  const raw = {
    ...guidedLegacy(),
    walls: [],
    rooms: [],
    airTerminals: [],
    plenums: [],
    hvacSystems: [],
    installations: [],
  };
  await load(page, raw);
  // Senza stanze la barra strumenti è quella dell'editor standalone: i
  // controlli palette attesi sono visibili (esclude il falso-ok da pagina
  // non renderizzata), i bottoni da bocchetta no.
  await expect(
    page.getByRole("button", { name: "Disegna muro", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Falsa trave", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Falsa trave da bocchetta", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Finto pilastro da bocchetta",
      exact: true,
    }),
  ).toHaveCount(0);
});
