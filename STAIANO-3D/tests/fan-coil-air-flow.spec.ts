import { readFileSync } from "node:fs";
import { test, expect } from "./browser-test";
import { projectSchema } from "../src/schemas/project";
import {
  configurePlanTerminal,
  openDisclosure,
  pickPlanPoint,
} from "./ui-helpers";

async function saved(page: import("@playwright/test").Page) {
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  const downloaded = page.waitForEvent("download");
  await openDisclosure(page, "File");
  await page.getByRole("button", { name: "Esporta copia del progetto", exact: true }).click();
  return projectSchema.parse(
    JSON.parse(readFileSync((await (await downloaded).path())!, "utf8")),
  );
}

/** A supply fan-coil outlet can be connected while still to be configured, then shows the airflow. */
test("la FCZ collega una bocchetta non ancora configurata e mostra la portata", async ({
  page,
}) => {
  test.setTimeout(180000);
  const fixture = JSON.parse(
    readFileSync(".cache/guided-ui-fixtures.json", "utf8"),
  ).empty;
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "fcz-aria.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await expect(plan).toBeVisible();

  await plan
    .getByRole("button", { name: "Ventilconvettore", exact: true })
    .click();
  await pickPlanPoint(plan, 3, 0.4);
  await plan.getByTestId("draft-fanCoil").dblclick();
  const equipment = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await equipment.getByRole("button", { name: "Aermec", exact: true }).click();
  await equipment.getByRole("button", { name: "2 tubi", exact: true }).click();
  const models = equipment.getByRole("group", { name: "Modello" });
  await models
    .getByRole("button", { name: /FCZ PO Ventilconvettori canalizzabili/ })
    .click();
  // Canalizzato senza bocchette: la taglia resta da scegliere dopo il collegamento.
  await expect(equipment.getByTestId("fan-coil-size-pending")).toBeVisible();
  await equipment
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true })
    .click();
  await expect(equipment).toHaveCount(0);

  await plan.getByRole("button", { name: "Bocchetta", exact: true }).click();
  await pickPlanPoint(plan, 4, 2);
  await expect(plan.getByTestId("draft-terminal")).toHaveCount(1);

  // La bocchetta è ancora da configurare: si collega lo stesso e resta agganciata.
  await plan.getByRole("button", { name: "Collega", exact: true }).click();
  await plan.getByTestId("fan-coil-2d").locator("rect").first().click();
  await expect(plan.getByTestId("pending-connection")).toHaveCount(1);
  await page.keyboard.press("Escape");

  // Anche la ripresa si collega alla stessa unità, come a una macchina
  // canalizzata. Le bozze nascono mandata: la ripresa si imposta nella
  // scheda della bocchetta, configurandola (il popup salva solo col modello).
  await plan.getByRole("button", { name: "Bocchetta", exact: true }).click();
  await pickPlanPoint(plan, 6, 4);
  await expect(plan.getByTestId("draft-terminal")).toHaveCount(2);
  await plan.getByRole("button", { name: "Collega", exact: true }).click();
  await plan.getByTestId("fan-coil-2d").locator("rect").first().click();
  await expect(plan.getByTestId("pending-connection")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await plan.getByTestId("draft-terminal").last().dblclick();
  await configurePlanTerminal(page, "EGQ", [], "return");

  // La distribuzione aeraulica esiste: portata visibile nella scheda dell'apparecchio.
  await plan.getByTestId("fan-coil-2d").locator("rect").first().dblclick();
  await expect(equipment).toBeVisible();
  await expect(equipment.getByText(/portata [\d.,]+ m³\/h/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(equipment).toHaveCount(0);

  const result = await saved(page);
  const air = result.hvacSystems.find((system) => system.fanCoilId);
  expect(air).toBeDefined();
  expect(air!.airflowM3h).toBeGreaterThan(0);
  const drafts =
    result.ductedDrafts?.filter((item) => item.kind === "terminal") ?? [];
  // Resta bozza non configurata solo la mandata; la ripresa è configurata
  // nella sua scheda e vive in airTerminals, collegata alla stessa unità.
  expect(drafts).toHaveLength(1);
  expect(drafts.every((item) => item.machineId === air!.id)).toBe(true);
  expect(drafts.map((item) => item.use)).toEqual(["supply"]);
  const returns = result.airTerminals.filter((item) => item.use === "return");
  expect(returns).toHaveLength(1);
  expect(returns[0].systemId).toBe(air!.id);
});
