import { expect, test } from "./browser-test";
import { openDisclosure, pickPlanPoint } from "./ui-helpers";
import { readFileSync } from "node:fs";

test("il fabbisogno zero non avvia il calcolo e una potenza valida lo sblocca", async ({ page }) => {
  test.setTimeout(90000);
  const project = JSON.parse(readFileSync(".cache/guided-ui-fixtures.json", "utf8")).empty;
  project.rooms[0].designLoadW = 0;
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "radiatore-senza-fabbisogno.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const plan = page.getByRole("region", { name: "Configurazione grafica canalizzato" });
  await plan.getByRole("button", { name: "Radiatore", exact: true }).click();
  await pickPlanPoint(plan, 3, 0.4);
  // L'inserimento della bozza ricalcola la stanza: salviamo prima la bozza,
  // poi riapriamo i dati memorizzati con fabbisogno esplicitamente assente.
  const download = page.waitForEvent("download");
  await openDisclosure(page, "File");
  await page.getByRole("button", { name: "Esporta copia del progetto", exact: true }).click();
  const saved = JSON.parse(readFileSync((await (await download).path())!, "utf8"));
  saved.rooms[0].designLoadW = 0;
  saved.name = "Radiatore senza fabbisogno";
  await page.getByTestId("project-file").setInputFiles({
    name: "radiatore-senza-fabbisogno.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(saved)),
  });
  await expect(page.getByRole("heading", { name: /Radiatore senza fabbisogno/ })).toBeVisible();
  await expect(plan.getByTestId("draft-radiator")).toBeVisible();
  await plan.getByTestId("draft-radiator").dblclick();
  const popup = page.getByRole("dialog", { name: "Configura apparecchio", exact: true });
  const load = popup.getByLabel("Potenza da coprire con questo punto (W)");
  await expect(load).toHaveValue("");
  await expect(popup.getByText(/Fabbisogno della stanza non disponibile/)).toBeVisible();

  // Una famiglia con più varianti usa il pulsante di ricerca manuale.
  await popup.getByRole("button", { name: "Global", exact: true }).click();
  await popup.getByRole("button", { name: "VIP", exact: true }).click();
  await popup.getByRole("button", { name: "Trova radiatori compatibili" }).click();
  await expect(popup.locator(".soluzione-radiatore")).toHaveCount(0);
  await load.fill("1000");
  await popup.getByRole("button", { name: "Trova radiatori compatibili" }).click();
  await expect(popup.locator(".soluzione-radiatore")).not.toHaveCount(0);

  // Una singola variante viene invece calcolata automaticamente.
  await load.fill("");
  await popup.getByRole("button", { name: "Cordivari", exact: true }).click();
  await popup.getByRole("button", { name: "Ardesia", exact: true }).click();
  await popup.getByRole("button", { name: "2 colonne", exact: true }).click();
  await popup.getByRole("button", { name: /ALTEZZA 500/ }).click();
  await page.waitForTimeout(600);
  await expect(popup.locator(".soluzione-radiatore")).toHaveCount(0);
  await load.fill("1000");
  await expect(popup.locator(".soluzione-radiatore")).not.toHaveCount(0);
});

test("radiator worker restarts after termination and the current plan picker preserves drafts", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  const restarted = await page.evaluate(async () => {
    const input = {
      requiredW: 1000,
      catalog: [],
      deltaTK: 50,
      constraints: { number: 1 },
    };
    const cancelled = new Worker("/workers/size.worker.js");
    cancelled.postMessage(input);
    cancelled.terminate();
    return new Promise((resolve) => {
      const worker = new Worker("/workers/size.worker.js");
      worker.onmessage = (event) => {
        worker.terminate();
        resolve(event.data);
      };
      worker.onerror = () => {
        worker.terminate();
        resolve({ error: "Worker non avviabile" });
      };
      worker.postMessage(input);
    });
  });
  expect(restarted).toMatchObject({ solutions: [] });
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Radiatore", exact: true }).click();
  await pickPlanPoint(plan, 2, 0.4);
  await plan.getByTestId("draft-radiator").dblclick();
  const popup = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await popup.getByRole("button", { name: "Global", exact: true }).click();
  await popup.getByRole("button", { name: "VIP", exact: true }).click();
  await popup
    .getByRole("spinbutton", { name: /^ΔT di progetto dell’impianto \(K\)/ })
    .fill("50");
  await popup
    .getByRole("button", { name: "Trova radiatori compatibili" })
    .click();
  await expect(popup.locator(".soluzione-radiatore")).not.toHaveCount(0);
  await expect(plan.getByTestId("radiator-2d")).toHaveCount(0);
  await expect(plan.getByTestId("draft-radiator")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("il calcolo automatico riparte e non accetta un ΔT fuori dai limiti", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Radiatore", exact: true }).click();
  await pickPlanPoint(plan, 2, 0.4);
  await plan.getByTestId("draft-radiator").dblclick();
  const popup = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await popup.getByRole("button", { name: "Cordivari", exact: true }).click();
  await popup.getByRole("button", { name: "Ardesia", exact: true }).click();
  await popup.getByRole("button", { name: "2 colonne", exact: true }).click();
  await popup
    .getByLabel("Potenza da coprire con questo punto (W)")
    .fill("1000");
  const size = popup.getByRole("button", { name: /ALTEZZA 500/ });
  await size.click();
  await expect(popup.locator(".soluzione-radiatore")).not.toHaveCount(0);
  // Scegliere nuovamente la stessa taglia invalida i risultati: deve ricalcolare.
  await size.click();
  // Reset sincrono al clic, prima del debounce di ricalcolo.
  await expect(popup.locator(".soluzione-radiatore")).toHaveCount(0);
  await expect(popup.locator(".soluzione-radiatore")).not.toHaveCount(0);
  const delta = popup.getByRole("spinbutton", {
    name: /^ΔT di progetto dell’impianto \(K\)/,
  });
  await delta.fill("101");
  expect(
    await delta.evaluate((input: HTMLInputElement) => input.validity.valid),
  ).toBe(false);
  // Lascia trascorrere il debounce: il valore invalido non deve avviare risultati.
  await page.waitForTimeout(600);
  await expect(popup.locator(".soluzione-radiatore")).toHaveCount(0);
  await expect(plan.getByTestId("radiator-2d")).toHaveCount(0);
  await delta.fill("50");
  await expect(popup.locator(".soluzione-radiatore")).not.toHaveCount(0);
  await expect(plan.getByTestId("radiator-2d")).toHaveCount(0);
});
