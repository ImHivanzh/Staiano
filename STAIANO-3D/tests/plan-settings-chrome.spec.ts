import { test, expect } from "./browser-test";
import { openDisclosure } from "./ui-helpers";

// Banco da disegno (piano senza stanze) e impostazioni progetto: catture per la
// verifica visiva a 1920, 1024 e 390 px.
test("banco da disegno e impostazioni progetto", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Annulla" })
    .click();
  const bar = page.locator(".barra-strumenti");
  await expect(bar).toBeVisible();
  const box = await bar.boundingBox();
  const strip = { x: 0, y: 0, width: 1920, height: (box?.height ?? 60) + 90 };
  await page.screenshot({
    path: ".impeccable/review/strumenti-1920.png",
    clip: strip,
  });
  // Uno strumento attivo e uno in hover: gli stati devono leggersi distinti.
  await bar.getByRole("button", { name: "Muro curvo", exact: true }).click();
  await bar.getByRole("button", { name: "Misura", exact: true }).hover();
  await page.screenshot({
    path: ".impeccable/review/strumenti-stati-1920.png",
    clip: strip,
  });
  await expect(
    bar.getByRole("button", { name: "Muro curvo", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    bar.getByRole("button", { name: "Seleziona", exact: true }),
  ).toHaveAttribute("aria-pressed", "false");
  // Sotto i 1200 px restano le sole icone: la barra deve restare su una riga.
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.mouse.move(0, 400);
  await page.waitForTimeout(250);
  const compact = await bar.boundingBox();
  await page.screenshot({
    path: ".impeccable/review/strumenti-1024.png",
    clip: { x: 0, y: 0, width: 1024, height: (compact?.height ?? 60) + 90 },
  });
  await page.setViewportSize({ width: 1920, height: 900 });

  // Impostazioni: foglio a larghezza piena, comando indietro in testa.
  await openDisclosure(page, "File");
  await page
    .getByRole("button", { name: "Impostazioni progetto e piani" })
    .click();
  await expect(
    page.getByRole("heading", {
      level: 2,
      name: "Impostazioni progetto",
    }),
  ).toBeVisible();
  await page.screenshot({ path: ".impeccable/review/impostazioni-1920.png" });
  const sheet = page.locator(".foglio-impostazioni");
  const sheetBox = await sheet.boundingBox();
  const pageWidth = await page.evaluate(() => window.innerWidth);
  expect(sheetBox!.width).toBeGreaterThan(pageWidth * 0.75);
  expect(sheetBox!.x + sheetBox!.width).toBeGreaterThan(pageWidth - 80);
  await expect(
    page.getByRole("button", { name: "Torna al progetto" }),
  ).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 900 });
  await page.screenshot({ path: ".impeccable/review/impostazioni-1024.png" });

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: ".impeccable/review/impostazioni-390.png",
    fullPage: true,
  });

  // Indietro riporta all'editor.
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.getByRole("button", { name: "Torna al progetto" }).click();
  await expect(bar).toBeVisible();
});
