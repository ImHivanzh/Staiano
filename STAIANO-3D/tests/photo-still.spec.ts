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
  // I campioni arrivano e il render si chiude da solo al target.
  await expect(hud).toContainText(/campioni|denoise/, { timeout: 220000 });
  const save = page.getByRole("button", {
    name: "Salva immagine",
    exact: true,
  });
  await expect(save).toBeEnabled({ timeout: 120000 });
  await expect(hud).toContainText(/denoise OIDN|denoise bilaterale/);

  // Esporta il PNG denoisato a schermo senza chiudere il render.
  const download = page.waitForEvent("download");
  await save.click();
  expect((await download).suggestedFilename()).toMatch(
    /^staiano-render-.*\.png$/,
  );
  await expect(hud).toBeVisible();

  // Muovere la vista chiude la foto e riporta il 3D vivo.
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 140, box.y + box.height / 2, {
    steps: 8,
  });
  await page.mouse.up();
  await expect(hud).toHaveCount(0, { timeout: 10000 });

  // Rientro: il tracer è ancora in memoria, i campioni ripartono subito.
  await page.keyboard.press("F4");
  await expect(hud).toBeVisible();
  await expect(hud).toContainText(/campioni|denoise/, { timeout: 60000 });
  await page.keyboard.press("F4");
  await expect(hud).toHaveCount(0);
});
