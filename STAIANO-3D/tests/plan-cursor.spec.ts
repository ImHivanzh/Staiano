import { readFileSync } from "node:fs";
import { test, expect } from "./browser-test";

test("il cursore è la freccia in selezione e la croce di spostamento solo con Muovi", async ({
  page,
}) => {
  test.setTimeout(60000);
  const fixture = JSON.parse(
    readFileSync(".cache/guided-ui-fixtures.json", "utf8"),
  ).network;
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "cursore-pianta.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await expect(plan).toBeVisible();
  const terminal = plan
    .getByTestId("terminal-supply")
    .last()
    .locator("rect")
    .first();
  await expect(terminal).toBeVisible();
  expect(
    await terminal.evaluate((element) => getComputedStyle(element).cursor),
  ).toBe("pointer");
  await plan.getByRole("button", { name: "Muovi (M)", exact: true }).click();
  const svgClass = await plan
    .locator("svg.pianta")
    .evaluate((element) => element.getAttribute("class"));
  expect(svgClass).toContain("strumento-muovi");
  expect(
    await terminal.evaluate((element) => getComputedStyle(element).cursor),
  ).toBe("move");
});
