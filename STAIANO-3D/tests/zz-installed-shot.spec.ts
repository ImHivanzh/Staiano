import { test, expect } from "./browser-test";

async function openPlenum(page: import("@playwright/test").Page, code: string) {
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles("tmp/edil/project2.hvacproj");
  await expect(page.locator('[data-testid="terminal-supply"]').first()).toBeAttached({ timeout: 90000 });
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "3D", exact: true }).click({ timeout: 60000 });
  const canvas = page.getByTestId("viewer-3d").locator("canvas");
  await expect(canvas).toBeVisible({ timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.getByText("Modifica", { exact: true }).first().click();
  await page.waitForTimeout(300);
  const options = await page.getByLabel("Elemento nel progetto").locator("option").allTextContents();
  const option = options.find((label) => label.startsWith(`${code} `));
  console.log("option", option);
  await page.getByLabel("Elemento nel progetto").selectOption({ label: option! });
  await page.waitForTimeout(1500);
  await page.getByText("Aspetto", { exact: true }).click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Avvicina selezione"),
    );
    button?.click();
  });
  await page.waitForTimeout(3000);
  return canvas;
}

test("installed build: collari coperti", async ({ page }, info) => {
  test.setTimeout(300000);
  await page.setViewportSize({ width: 1600, height: 1000 });
  let canvas = await openPlenum(page, "PL10");
  await canvas.screenshot({ path: info.outputPath("inst-pl10.png") });
  await page.getByRole("button", { name: "2D", exact: true }).click({ timeout: 60000 });
  await page.waitForTimeout(800);
  canvas = await openPlenum(page, "PL7");
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 900);
  await page.mouse.down();
  await page.mouse.move(box.x + 360, box.y + 620, { steps: 24 });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  await canvas.screenshot({ path: info.outputPath("inst-pl7.png") });
});
