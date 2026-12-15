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

async function dragCanvas(page: Page, canvas: ReturnType<Page["locator"]>) {
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 140, box.y + box.height / 2, {
    steps: 8,
  });
  await page.mouse.up();
}

test("F4: anteprima libera, render al secondo F4, Esc torna indietro", async ({
  page,
}) => {
  test.setTimeout(300000);
  const canvas = await openHouse(page);
  const hud = page.locator('div[data-photo="on"]');

  // F4#1: anteprima con look foto ma senza tracer: la camera si muove libera.
  await page.keyboard.press("F4");
  await expect(hud).toBeVisible();
  await expect(hud).toContainText("Anteprima render");
  const savePreview = page.getByRole("button", {
    name: "Salva immagine",
    exact: true,
  });
  await expect(savePreview).toBeDisabled();
  await dragCanvas(page, canvas);
  await expect(hud).toContainText("Anteprima render");
  // Anche la rotella in anteprima zooma senza uscire.
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(500);
  await expect(hud).toContainText("Anteprima render");
  // F4/Esc tenuti premuti (event.repeat) non avanzano di fase, ma il
  // default sui repeat va soppresso (preventDefault dopo le guardie).
  const repeatPrevented = await page.evaluate((key: string) => {
    const event = new KeyboardEvent("keydown", {
      key,
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }, "F4");
  expect(repeatPrevented).toBe(true);
  const escapeRepeatPrevented = await page.evaluate((key: string) => {
    const event = new KeyboardEvent("keydown", {
      key,
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }, "Escape");
  expect(escapeRepeatPrevented).toBe(true);
  await page.waitForTimeout(400);
  await expect(hud).toContainText("Anteprima render");

  // F4#2: render completo sull'inquadratura corrente.
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Path tracing");
  // I campioni arrivano e il render si chiude da solo al target.
  await expect(hud).toContainText(/campioni|denoise/, { timeout: 220000 });
  const save = page.getByRole("button", {
    name: "Salva immagine",
    exact: true,
  });
  await expect(save).toBeEnabled({ timeout: 120000 });
  await expect(hud).toContainText(/denoise OIDN|denoise bilaterale/);
  // Il render si chiude a tempo con campioni frazionari < target: a denoise
  // pronto la barra deve comunque risultare piena (photoComplete).
  const progress = hud.getByLabel("Campioni accumulati");
  expect(
    await progress.evaluate((el: HTMLProgressElement) => el.value),
  ).toBe(await progress.evaluate((el: HTMLProgressElement) => el.max));

  // Esporta il PNG denoisato a schermo senza chiudere il render.
  const download = page.waitForEvent("download");
  await save.click();
  expect((await download).suggestedFilename()).toMatch(
    /^staiano-render-.*\.png$/,
  );
  await expect(hud).toBeVisible();

  // Esc dal render torna all'anteprima (non chiude tutto); il dataset del
  // denoise smontato non resta stantio sul canvas.
  await page.keyboard.press("Escape");
  await expect(hud).toContainText("Anteprima render");
  expect(
    await canvas.evaluate((el) => el.hasAttribute("data-denoise")),
  ).toBe(false);

  // Rientro nel render e gesto sulla scena: la foto si chiude del tutto.
  await page.keyboard.press("F4");
  await expect(hud).toContainText(/campioni|denoise/, { timeout: 60000 });
  await dragCanvas(page, canvas);
  await expect(hud).toHaveCount(0, { timeout: 10000 });

  // Esc dall'anteprima esce del tutto (restore incluso).
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Anteprima render");
  await page.keyboard.press("Escape");
  await expect(hud).toHaveCount(0, { timeout: 10000 });

  // Nel render Shift da solo non chiude; L toggla le luci interne e resta
  // in F4 (niente uscita): stage ancora render, pulsante HUD premuto e
  // salvataggio di nuovo bloccato perché il progresso è ripartito. WASD non
  // è usabile qui: CameraRig lo intercetta in capture con stopPropagation
  // (preesistente), quindi non raggiunge mai il listener gesti in bubble.
  await page.keyboard.press("F4");
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Path tracing");
  await page.keyboard.press("Shift");
  await page.waitForTimeout(500);
  await expect(hud).toHaveCount(1);
  await expect(hud).toContainText("Path tracing");
  const lightsButton = hud.getByRole("button", {
    name: "Luci interne",
    exact: true,
  });
  await expect(lightsButton).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("l");
  await expect(hud).toHaveCount(1);
  await expect(hud).toContainText("Path tracing");
  await expect(lightsButton).toHaveAttribute("aria-pressed", "true");
  await expect(
    hud.getByRole("button", { name: "Salva immagine", exact: true }),
  ).toBeDisabled();
  // Secondo L: si rispegne e si resta nel render.
  await page.keyboard.press("l");
  await expect(lightsButton).toHaveAttribute("aria-pressed", "false");
  await expect(hud).toContainText("Path tracing");
  // Click sul pulsante HUD in render: stesso giro di L — stato premuto,
  // niente uscita da F4 e progresso ripartito (Salva immagine bloccato).
  await lightsButton.click();
  await expect(hud).toHaveCount(1);
  await expect(hud).toContainText("Path tracing");
  await expect(lightsButton).toHaveAttribute("aria-pressed", "true");
  await expect(
    hud.getByRole("button", { name: "Salva immagine", exact: true }),
  ).toBeDisabled();
  // Secondo click: si rispegne e si resta nel render.
  await lightsButton.click();
  await expect(lightsButton).toHaveAttribute("aria-pressed", "false");
  await expect(hud).toContainText("Path tracing");
  // Chiusura completa per gli scenari seguenti (stato invariato rispetto a
  // quando L chiudeva: da qui F4/F4 rientra in anteprima poi render).
  await page.keyboard.press("F4");
  await expect(hud).toHaveCount(0, { timeout: 10000 });

  // Scudo summary: da render con menu chiuso, aprire "Vista 3D" non esce
  // dalla foto; poi il click su "Chiudi render" chiude davvero (niente
  // rientro in anteprima).
  await page.keyboard.press("F4");
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Path tracing");
  await page.locator("summary", { hasText: "Vista 3D" }).click();
  await page.waitForTimeout(500);
  await expect(hud).toHaveCount(1);
  await expect(hud).toContainText("Path tracing");
  await page.getByRole("button", { name: "Chiudi render", exact: true }).click();
  await expect(hud).toHaveCount(0, { timeout: 10000 });

  // Toolbar F4 in anteprima (menu già aperto): il click avanza al render.
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Anteprima render");
  await page
    .getByRole("button", { name: "Render completo", exact: true })
    .click();
  await expect(hud).toContainText("Path tracing", { timeout: 30000 });
  await page.keyboard.press("F4");
  await expect(hud).toHaveCount(0, { timeout: 10000 });

  // Da spento: F4#1 anteprima, F4#2 render, F4#3 chiude.
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Anteprima render");
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Path tracing");
  await page.keyboard.press("F4");
  await expect(hud).toHaveCount(0);
});

test("F4 da vista esterna: l'xray spento torna attivo all'uscita", async ({
  page,
}) => {
  test.setTimeout(180000);
  await openHouse(page);
  const hud = page.locator('div[data-photo="on"]');
  const menu = page.locator("summary", { hasText: "Vista 3D" });
  const radio = page.getByRole("button", { name: "Radiografia", exact: true });

  // Xray acceso dalla vista prospettica esterna (camera sopra il soffitto:
  // il ramo photoView non salva, ma l'xray va comunque ripristinato).
  await menu.click();
  await radio.click();
  await expect(radio).toHaveAttribute("aria-pressed", "true");
  await menu.click();

  await page.keyboard.press("F4");
  await expect(hud).toContainText("Anteprima render");
  await page.keyboard.press("Escape");
  await expect(hud).toHaveCount(0, { timeout: 10000 });

  await menu.click();
  await expect(radio).toHaveAttribute("aria-pressed", "true", {
    timeout: 10000,
  });
});

test("smontaggio del viewer con F4 attiva spegne photo allo store", async ({
  page,
}) => {
  test.setTimeout(180000);
  const canvas = await openHouse(page);
  const hud = page.locator('div[data-photo="on"]');

  await page.keyboard.press("F4");
  await expect(hud).toContainText("Anteprima render");

  // 3D -> 2D smonta il viewer; al ritorno in 3D photo deve essere spento.
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(hud).toHaveCount(0, { timeout: 10000 });
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(canvas).toHaveAttribute("data-rendered", "true", {
    timeout: 30000,
  });
  await expect(hud).toHaveCount(0);
});
