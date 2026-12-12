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

test("Copia proprietà rende uguale una bocchetta ancora da configurare", async ({
  page,
}) => {
  test.setTimeout(120000);
  const fixtures = JSON.parse(
    readFileSync(".cache/guided-ui-fixtures.json", "utf8"),
  );
  // Fixture "single": una bocchetta EDLS da 1000 mm (70 m³/h·m, punto 0 =
  // 70 m³/h) su macchina da 294 m³/h. La copia ridimensiona sulla portata
  // destinazione: residuo 294 − 70 = 224 m³/h → stessa variante, punto 3
  // (175 m³/h·m, 37 dB(A)), modulo 1500 mm (262,5 m³/h), non verbatim.
  const source = fixtures.single.airTerminals.at(-1);
  const originalIds = new Set<string>(
    fixtures.single.airTerminals.map((item: { id: string }) => item.id),
  );
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "copia-bocchette.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixtures.single)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await expect(plan).toBeVisible();
  await expect(plan.getByTestId("terminal-supply")).toHaveCount(1);

  // Punto ancora da configurare: la copia lo trasforma nella stessa bocchetta.
  await plan.getByRole("button", { name: "Bocchetta", exact: true }).click();
  await pickPlanPoint(plan, 6, 5);
  await expect(plan.getByTestId("draft-terminal")).toHaveCount(1);

  await plan
    .getByRole("button", { name: "Copia proprietà", exact: true })
    .click();
  await plan.getByTestId("terminal-supply").last().click();
  await plan.getByTestId("draft-terminal").click();
  await expect(plan.getByTestId("draft-terminal")).toHaveCount(0);
  await expect(plan.getByTestId("terminal-supply")).toHaveCount(2);
  await page.keyboard.press("Escape");

  const result = await saved(page);
  const added = result.airTerminals.find((item) => !originalIds.has(item.id))!;
  expect(added).toBeDefined();
  expect(added.family).toBe(source.family);
  expect(added.productId).toBe(source.productId);
  expect(added.use).toBe(source.use);
  // Taglia ricalcolata sulla quota destinazione (224 m³/h), non verbatim.
  expect(added.operatingPointIndex).toBe(3);
  expect(added.widthMm).toBe(1500);
  expect(added.widthMm).not.toBe(source.widthMm);
  expect(added.availableAirflowM3h).toBeCloseTo(262.5);
  expect(added.position).not.toEqual(source.position);
});
