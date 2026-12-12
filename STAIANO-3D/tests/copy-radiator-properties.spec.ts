import { readFileSync } from "node:fs";
import { test, expect } from "./browser-test";
import { projectSchema } from "../src/schemas/project";
import { openDisclosure, pickPlanPoint } from "./ui-helpers";

async function saved(page: import("@playwright/test").Page) {
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  const downloaded = page.waitForEvent("download");
  await openDisclosure(page, "File");
  await page.getByRole("button", { name: "Esporta copia del progetto", exact: true }).click();
  return projectSchema.parse(
    JSON.parse(readFileSync((await (await downloaded).path())!, "utf8")),
  );
}

test("Copia proprietà rende salvato un radiatore ancora da configurare", async ({
  page,
}) => {
  test.setTimeout(120000);
  const fixture = JSON.parse(
    readFileSync(".cache/guided-ui-fixtures.json", "utf8"),
  ).empty;
  for (const key of [
    "hvacSystems",
    "installations",
    "airTerminals",
    "plenums",
    "ducts",
    "fanCoils",
    "radiators",
    "hydronicSystems",
    "ductedDrafts",
    "heatPumpDrafts",
    "equipmentDrafts",
  ])
    fixture[key] = [];
  fixture.rooms.forEach((room: { systemType: string }) => {
    room.systemType = "none";
  });
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "copia-radiatori.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await expect(plan).toBeVisible();

  // Primo radiatore salvato dal pannello: farà da modello.
  await plan.getByRole("button", { name: "Radiatore", exact: true }).click();
  await pickPlanPoint(plan, 3, 0.4);
  await expect(plan.getByTestId("draft-radiator")).toHaveCount(1);
  await plan.getByTestId("draft-radiator").click();
  const popup = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await expect(popup).toBeVisible();
  await popup
    .getByRole("group", { name: "Marca radiatori", exact: true })
    .getByRole("button", { name: "Global", exact: true })
    .click();
  await popup
    .getByRole("group", { name: "Famiglia radiatori", exact: true })
    .getByText("VIP", { exact: true })
    .click();
  await popup
    .getByLabel("Potenza da coprire con questo punto (W)")
    .fill("1800");
  await popup
    .getByRole("button", { name: "Trova radiatori compatibili" })
    .click();
  await expect(
    popup.getByRole("button", { name: "Selezionata", exact: true }),
  ).toBeEnabled();
  await popup.locator("footer").getByRole("button", { name: "Salva", exact: true }).click();
  await expect(popup).toHaveCount(0);
  await expect(plan.getByTestId("radiator-2d")).toHaveCount(1);

  // Punto ancora da configurare: la copia lo trasforma nello stesso radiatore.
  await plan.getByRole("button", { name: "Radiatore", exact: true }).click();
  await pickPlanPoint(plan, 5, 0.4);
  await expect(plan.getByTestId("draft-radiator")).toHaveCount(1);

  await plan
    .getByRole("button", { name: "Copia proprietà", exact: true })
    .click();
  await plan.getByTestId("radiator-2d").click();
  await plan.getByTestId("draft-radiator").click();
  await expect(plan.getByTestId("draft-radiator")).toHaveCount(0);
  await expect(plan.getByTestId("radiator-2d")).toHaveCount(2);
  await page.keyboard.press("Escape");

  const result = await saved(page);
  expect(result.equipmentDrafts ?? []).toHaveLength(0);
  expect(result.radiators).toHaveLength(2);
  const [source, copied] = result.radiators;
  expect(copied.productId).toBe(source.productId);
  expect(copied.widthMm).toBe(source.widthMm);
  expect(copied.elements).toBe(source.elements);
  expect(copied.outputW).toBe(source.outputW);
  expect(copied.wallId).not.toBeNull();
  expect(copied.position).not.toEqual(source.position);
});
