import { expect, test } from "./browser-test";
import type { Page } from "@playwright/test";

/** La sessione arriva dopo l'idratazione: senza attesa il file cade nel vuoto. */
async function openProject(page: Page) {
  await page.goto("/");
  await page.waitForFunction(
    () => !document.body.innerText.includes("Lettura della sessione"),
  );
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/realistic-home.hvacproj");
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
}

test("falsa trave continua dai tre muri selezionati", async ({
  page,
}, testInfo) => {
  test.setTimeout(150000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await openProject(page);
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page.waitForTimeout(600);

  // Le linee del muro hanno altezza zero nel DOM: il clic va dato sulle
  // coordinate della pianta, come farebbe l'operatore.
  const map = await page.evaluate(() => {
    const svg = document.querySelector("svg.pianta") as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const [vx, vy, vw, vh] = svg
      .getAttribute("viewBox")!
      .split(/\s+/)
      .map(Number);
    return {
      x: rect.x,
      y: rect.y,
      sx: rect.width / vw,
      sy: rect.height / vh,
      vx,
      vy,
    };
  });
  const wall = (x1: number, y1: number, x2: number, y2: number) =>
    page.locator(
      `g[data-testid="wall"]:has(line[x1="${x1}"][y1="${y1}"][x2="${x2}"][y2="${y2}"])`,
    );
  const pick = async (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    shift: boolean,
  ) => {
    const cx = (x1 + x2) / 2,
      cy = (y1 + y2) / 2;
    await wall(x1, y1, x2, y2).dispatchEvent("pointerdown", {
      bubbles: true,
      pointerId: 1,
      button: 0,
      buttons: 1,
      shiftKey: shift,
      clientX: map.x + (cx - map.vx) * map.sx,
      clientY: map.y + (cy - map.vy) * map.sy,
    });
    await page.waitForTimeout(200);
  };

  // U contigua: muro sud-ovest, divisorio verticale, divisorio orizzontale ovest.
  await pick(0, 0, 4.6, 0, false);
  await pick(4.6, 0, 4.6, 4.2, true);
  await pick(0, 4.2, 4.6, 4.2, true);

  await page.locator('summary:has-text("Modifica")').click();
  const command = page.getByRole("button", { name: /Falsa trave sui muri/ });
  await expect(command).toBeEnabled();
  await command.click();
  await page.waitForTimeout(1500);

  // Tre segmenti cavi con lo stesso codice e nessuna stanza nuova.
  await expect(page.locator('[aria-label^="Falsa trave TRV"]')).toHaveCount(3);
  await expect(page.locator('[aria-label="Falsa trave TRV1"]')).toHaveCount(3);
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
  await page.screenshot({ path: testInfo.outputPath("beam-chain.png") });

  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByTestId("viewer-3d").locator("canvas")).toHaveAttribute(
    "data-rendered",
    "true",
    { timeout: 30000 },
  );
  await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath("beam-chain-3d.png") });
});
test("falsa trave disegnata come una stanza: un solo TRV e nessuna stanza", async ({
  page,
}, testInfo) => {
  test.setTimeout(150000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await openProject(page);
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await page.waitForTimeout(600);

  const map = await page.evaluate(() => {
    const svg = document.querySelector("svg.pianta") as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    const [vx, vy, vw, vh] = svg
      .getAttribute("viewBox")!
      .split(/\s+/)
      .map(Number);
    return { x: rect.x, y: rect.y, sx: rect.width / vw, sy: rect.height / vh, vx, vy };
  });
  const click = async (wx: number, wy: number) => {
    await page.mouse.click(
      map.x + (wx - map.vx) * map.sx,
      map.y + (wy - map.vy) * map.sy,
    );
    await page.waitForTimeout(250);
  };

  await page.locator('summary[aria-label="Disegno e misure"]').click();
  await page.getByRole("button", { name: "Falsa trave", exact: true }).click();
  // Contorno chiuso come una stanza: quattro lati, l'ultimo torna sul primo punto.
  for (const [x, y] of [
    [1, 6],
    [4, 6],
    [4, 8],
    [1, 8],
    [1, 6],
  ])
    await click(x, y);

  // Quattro segmenti, un solo codice e nessuna stanza nuova.
  await expect(page.locator('[aria-label^="Falsa trave TRV"]')).toHaveCount(4);
  await expect(page.locator('[aria-label="Falsa trave TRV1"]')).toHaveCount(4);
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
  await page.screenshot({ path: testInfo.outputPath("beam-drawn.png") });
});
