import { expect, test } from "./browser-test";
import type { Page } from "@playwright/test";

async function openHouse(page: Page) {
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/realistic-home.hvacproj");
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.getByTestId("viewer-3d").locator("canvas");
  await expect(canvas).toHaveAttribute("data-rendered", "true", {
    timeout: 30000,
  });
  return canvas;
}

test("F4: path tracing progressivo e ritorno al 3D", async ({ page }) => {
  test.setTimeout(240000);
  const canvas = await openHouse(page);
  const hud = page.locator('[data-photo="on"]');

  await page.keyboard.press("F4");
  await expect(hud).toBeVisible();
  await expect(hud).toContainText("Path tracing");
  // I campioni arrivano (la prima volta lo shader compila, poi accumula).
  await expect(hud).toContainText(/campioni|completo/, { timeout: 200000 });

  // Muovere la vista chiude la foto e riporta il 3D vivo.
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 140, box.y + box.height / 2, {
    steps: 8,
  });
  await page.mouse.up();
  await expect(hud).toHaveCount(0, { timeout: 10000 });

  // Rientro: il tracer è ancora in memoria, quindi i campioni ripartono subito.
  await page.keyboard.press("F4");
  await expect(hud).toBeVisible();
  await expect(hud).toContainText(/campioni|completo/, { timeout: 15000 });
  await page.keyboard.press("F4");
  await expect(hud).toHaveCount(0);
});
