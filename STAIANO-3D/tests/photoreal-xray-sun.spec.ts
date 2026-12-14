import { readFileSync } from "node:fs";
import { expect, test } from "./browser-test";
import type { Locator, Page } from "@playwright/test";
import { openAppearance, openDisclosure } from "./ui-helpers";

/** I cursori sono range nativi: il valore va scritto col setter, non col fill. */
async function setRange(locator: Locator, value: string) {
  await locator.evaluate((element, next) => {
    const input = element as HTMLInputElement;
    const set = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    set.call(input, next);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

/** Casa misurata condivisa: stessa fixture degli altri test 3D. */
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

test("luci e tubi acqua partono spenti e si possono attivare", async ({ page }) => {
  test.setTimeout(90000);
  await openHouse(page);
  await openDisclosure(page.getByTestId("viewer-3d"), "Vista 3D");
  const pipes = page.getByRole("button", { name: "Tubi acqua", exact: true });
  const ducts = page.getByRole("button", { name: "Vista Canale", exact: true });
  await expect(pipes).toHaveAttribute("aria-pressed", "false");
  await expect(ducts).toHaveAttribute("aria-pressed", "true");
  await pipes.click();
  await expect(pipes).toHaveAttribute("aria-pressed", "true");
  await expect(ducts).toHaveAttribute("aria-pressed", "true");
  await pipes.click();
  await expect(pipes).toHaveAttribute("aria-pressed", "false");

  await openAppearance(page);
  const lights = page.getByRole("checkbox", { name: "Luci interne (L)" });
  await expect(lights).not.toBeChecked();
  await lights.check();
  await expect(lights).toBeChecked();
  await lights.uncheck();
  await expect(lights).not.toBeChecked();
});

test("radiografia e sole: pareti trasparenti, ora e stagione dalla scena", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  const canvas = await openHouse(page);
  await expect(canvas).toHaveAttribute("data-xray", "off");

  await openDisclosure(page.getByTestId("viewer-3d"), "Vista 3D");
  const menu = page
    .getByTestId("viewer-3d")
    .locator("summary")
    .filter({ hasText: "Vista 3D" })
    .first();
  const xray = page.getByRole("button", { name: "Radiografia", exact: true });
  await xray.click();
  await expect(canvas).toHaveAttribute("data-xray", "on");
  await expect(xray).toHaveAttribute("aria-pressed", "true");
  // La cascata dura poco più di mezzo secondo: la foto serve a fine transizione.
  await page.waitForTimeout(900);
  await menu.click();
  await page.screenshot({
    path: info.outputPath("xray-on.png"),
    fullPage: true,
  });
  await menu.click();
  await xray.click();
  await expect(canvas).toHaveAttribute("data-xray", "off");

  await openAppearance(page);
  await page.getByRole("button", { name: "Estate", exact: true }).click();
  await setRange(page.getByLabel("Ora del giorno"), "16");
  await expect(page.getByText(/Sole \d+° sopra/)).toBeVisible();
  await setRange(page.getByLabel("Rotazione del nord"), "180");
  await expect(canvas).toHaveAttribute("data-rendered", "true");
  await page.screenshot({
    path: info.outputPath("sun-evening.png"),
    fullPage: true,
  });

  // Vista interna: le aperture devono proiettare luce vera sulle superfici.
  await page
    .getByRole("button", { name: "Vista interna", exact: true })
    .click();
  await page.waitForTimeout(1800);
  await page.screenshot({
    path: info.outputPath("sun-inside.png"),
    fullPage: true,
  });

  await openAppearance(page);
  await page.getByRole("button", { name: "Studio", exact: true }).click();
  await expect(page.getByText(/Sole \d+° sopra/)).toHaveCount(0);
});

test("vista cliente: radiografia e luce arrivano sulla TV e tornano al PC", async ({
  page,
}, info) => {
  test.setTimeout(120000);
  const canvas = await openHouse(page);
  const opened = page.waitForEvent("popup");
  await page
    .getByRole("button", { name: "Apri vista cliente", exact: true })
    .click();
  const client = await opened;
  const clientCanvas = client.getByTestId("viewer-3d").locator("canvas");
  await expect(clientCanvas).toHaveAttribute("data-rendered", "true", {
    timeout: 30000,
  });

  await client
    .getByRole("button", { name: "Radiografia", exact: true })
    .click();
  await expect(clientCanvas).toHaveAttribute("data-xray", "on");
  await expect(canvas).toHaveAttribute("data-xray", "on");

  await client.getByRole("button", { name: "Luce", exact: true }).click();
  await setRange(client.getByLabel("Ora del giorno"), "8");
  await client.getByRole("button", { name: "Inverno", exact: true }).click();
  await expect(client.getByText(/Sole \d+° sopra/)).toBeVisible();

  await openAppearance(page);
  await expect(page.getByLabel("Ora del giorno")).toHaveValue("8");
  await expect(page.getByText(/Sole \d+° sopra/)).toBeVisible();
  await client.screenshot({
    path: info.outputPath("cliente-luce.png"),
    fullPage: true,
  });
});

test("render fotografico: JPG 2560×1440 accumulato con i campioni", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  await openHouse(page);
  const started = Date.now();
  const waiting = page.waitForEvent("download", { timeout: 240000 });
  await openDisclosure(page.getByTestId("viewer-3d"), "Vista 3D");
  await page.getByRole("button", { name: "Salva render", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "campione" }),
  ).toBeVisible({ timeout: 90000 });
  const download = await waiting;
  const path = info.outputPath("photo-render.jpg");
  await download.saveAs(path);
  const bytes = readFileSync(path);
  expect([...bytes.subarray(0, 2)]).toEqual([255, 216]);
  expect(bytes.length).toBeGreaterThan(200000);
  const dimensions = await page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/jpeg;base64,${base64}`;
    await image.decode();
    return { width: image.naturalWidth, height: image.naturalHeight };
  }, bytes.toString("base64"));
  expect(dimensions).toEqual({ width: 2560, height: 1440 });
  console.log(`Render fotografico: ${Date.now() - started} ms`);
});
