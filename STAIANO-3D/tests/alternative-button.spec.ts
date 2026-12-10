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
  page.once("dialog", (dialog) =>
    dialog.accept(`${"y".repeat(99)}😀 resto`),
  );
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

test("«Aggiungi alternativa» è disabilitato con 20 scenari", async ({ page }) => {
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
