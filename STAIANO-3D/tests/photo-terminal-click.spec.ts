import { expect, test } from "./browser-test";
import type { Page } from "@playwright/test";
import { openDisclosure, pickPlanPoint } from "./ui-helpers";
import { PerspectiveCamera, Vector3 } from "three";

// Bug F4: il click su una bocchetta NON apribile (EGA semplice, non PUSH)
// usciva dal render invece di restare nella foto. In render il click deve
// essere assorbito; in anteprima il doppio click apre la scheda.
async function placeSimpleGrille(page: Page) {
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/ega6-push.hvacproj");
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Bocchetta", exact: true }).click();
  await pickPlanPoint(plan, 4, 2);
  await plan.getByRole("button", { name: "Collega", exact: true }).click();
  await plan.getByTestId("draft-terminal").click();
  await plan.getByRole("button", { name: /^Macchina UI/ }).click();
  await page.keyboard.press("Escape");
  await plan.getByTestId("draft-terminal").dblclick();
  const popup = page.getByRole("dialog", {
    name: "Scegli bocchetta sul punto",
  });
  await popup
    .getByRole("group", { name: "Funzione delle bocchette" })
    .getByRole("button", { name: "Ripresa", exact: true })
    .click();
  const all = popup.getByText("Tutti i modelli Ecoclima", { exact: true });
  if (await all.count()) await all.click();
  await popup
    .getByRole("button", { name: "Scegli EGA", exact: true })
    .first()
    .click();
  const ceiling = popup
    .getByRole("group", { name: "Montaggio terminale" })
    .getByRole("button", { name: "Soffitto", exact: true });
  if (await ceiling.count()) await ceiling.click();
  const size = popup.getByRole("button", { name: /^600 × 200 mm/ });
  if (await size.count()) await size.first().click();
  // EGA: il catalogo non dichiara finiture, il colore è testo libero obbligatorio.
  const colorBox = popup.getByRole("textbox", { name: "Colore scelto" });
  if (await colorBox.count()) await colorBox.fill("RAL9016");
  else
    for (const color of [
      /Alluminio anodizzato naturale/,
      /RAL 9016/,
      /RAL 9005/,
    ]) {
      const choice = popup.getByRole("button", { name: color });
      if (await choice.count()) {
        await choice.first().click();
        break;
      }
    }
  const save = popup
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(popup).toHaveCount(0);
}

test("F4: click su EGA non apribile resta nel render, doppio click in anteprima apre la scheda", async ({
  page,
}) => {
  test.setTimeout(240000);
  await placeSimpleGrille(page);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.getByTestId("viewer-3d").locator("canvas");
  await expect(canvas).toHaveAttribute("data-rendered", "true", {
    timeout: 30000,
  });
  await page.waitForTimeout(1500);
  const box = (await canvas.boundingBox())!;
  const grillePoint = async () => {
    const area = (await canvas.boundingBox())!;
    const camera = new PerspectiveCamera(
      Number(await canvas.getAttribute("data-camera-fov")),
      area.width / area.height,
      0.02,
      2000,
    );
    camera.position.fromArray(
      (await canvas.getAttribute("data-camera-position"))!
        .split(",")
        .map(Number),
    );
    camera.quaternion.fromArray(
      (await canvas.getAttribute("data-camera-quaternion"))!
        .split(",")
        .map(Number),
    );
    camera.updateMatrixWorld();
    const point = new Vector3(4, 2.65, 2).project(camera);
    return {
      x: area.x + ((point.x + 1) * area.width) / 2,
      y: area.y + ((1 - point.y) * area.height) / 2,
    };
  };
  // Stesse manovre di grille-opening.spec: orbita in su + zoom sul punto,
  // così il raggio del click intercetta la griglia e non la lastra.
  const frameGrille = async () => {
    const area = (await canvas.boundingBox())!;
    await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2 - 420, {
      steps: 20,
    });
    await page.mouse.up();
    await page.waitForTimeout(1200);
    const start = await grillePoint();
    await page.mouse.move(start.x, start.y);
    for (let step = 0; step < 14; step++) {
      await page.mouse.wheel(0, -800);
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(800);
  };
  const cameraPosition = async () =>
    (await canvas.getAttribute("data-camera-position"))!.split(",").map(Number);
  const hud = page.locator('div[data-photo="on"]');
  const dialog = page.getByRole("dialog", {
    name: "Configura bocchetta",
    exact: true,
  });

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 420, {
    steps: 20,
  });
  await page.mouse.up();
  await page.waitForTimeout(1200);
  const start = await grillePoint();
  await page.mouse.move(start.x, start.y);
  for (let step = 0; step < 14; step++) {
    await page.mouse.wheel(0, -800);
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(800);

  // Anteprima F4: il doppio click sulla EGA apre la scheda (comportamento
  // esistente da non rompere con lo scudo sul press singolo).
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Anteprima render");
  await frameGrille();
  const previewPoint = await grillePoint();
  await page.mouse.click(previewPoint.x, previewPoint.y, { clickCount: 2 });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(hud).toContainText("Anteprima render");

  // Render: il click singolo sulla stessa EGA non deve uscire dalla foto
  // né rifittare la camera.
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Path tracing", { timeout: 30000 });
  const before = await cameraPosition();
  const renderPoint = await grillePoint();
  await page.mouse.click(renderPoint.x, renderPoint.y);
  await page.waitForTimeout(1200);
  await expect(hud).toHaveCount(1);
  await expect(hud).toContainText(/Path tracing|campioni|denoise/);
  await expect(dialog).toHaveCount(0);
  const after = await cameraPosition();
  expect(Math.hypot(after[0] - before[0], after[1] - before[1], after[2] - before[2]))
    .toBeLessThan(0.01);
  await canvas.screenshot({ path: "tmp/preview/f4-ega-render-click.png" });

  await page.keyboard.press("Escape");
  await expect(hud).toContainText("Anteprima render");
  await page.keyboard.press("Escape");
  await expect(hud).toHaveCount(0, { timeout: 10000 });
});

test("F4 con 'Avvicina selezione' attivo: nessun rifit né in anteprima/render né all'uscita", async ({
  page,
}) => {
  test.setTimeout(240000);
  await placeSimpleGrille(page);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.getByTestId("viewer-3d").locator("canvas");
  await expect(canvas).toHaveAttribute("data-rendered", "true", {
    timeout: 30000,
  });
  await page.waitForTimeout(1500);
  const grillePoint = async () => {
    const area = (await canvas.boundingBox())!;
    const camera = new PerspectiveCamera(
      Number(await canvas.getAttribute("data-camera-fov")),
      area.width / area.height,
      0.02,
      2000,
    );
    camera.position.fromArray(
      (await canvas.getAttribute("data-camera-position"))!
        .split(",")
        .map(Number),
    );
    camera.quaternion.fromArray(
      (await canvas.getAttribute("data-camera-quaternion"))!
        .split(",")
        .map(Number),
    );
    camera.updateMatrixWorld();
    const point = new Vector3(4, 2.65, 2).project(camera);
    return {
      x: area.x + ((point.x + 1) * area.width) / 2,
      y: area.y + ((1 - point.y) * area.height) / 2,
    };
  };
  const cameraPosition = async () =>
    (await canvas.getAttribute("data-camera-position"))!.split(",").map(Number);
  const distance = (a: number[], b: number[]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  // Inquadra la griglia e selezionala con un click in editor, poi
  // "Avvicina selezione": focused=true rifitta sulla bocchetta.
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 420, {
    steps: 20,
  });
  await page.mouse.up();
  await page.waitForTimeout(1200);
  const start = await grillePoint();
  await page.mouse.move(start.x, start.y);
  for (let step = 0; step < 14; step++) {
    await page.mouse.wheel(0, -800);
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(800);
  const point = await grillePoint();
  await page.mouse.click(point.x, point.y);
  await page.waitForTimeout(800);
  await openDisclosure(page.getByTestId("viewer-3d"), "Vista 3D");
  await page
    .getByRole("button", { name: "Avvicina selezione", exact: true })
    .click();
  await page.waitForTimeout(1500);
  const focusedPose = await cameraPosition();

  const hud = page.locator('div[data-photo="on"]');
  // Ingresso F4: focused non deve azzerarsi né rifittare sul globale.
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Anteprima render");
  await page.waitForTimeout(1200);
  expect(distance(await cameraPosition(), focusedPose)).toBeLessThan(0.01);

  // Render: stessa posa, nessun rifit.
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Path tracing", { timeout: 30000 });
  await page.waitForTimeout(800);
  expect(distance(await cameraPosition(), focusedPose)).toBeLessThan(0.01);

  // Uscita: focused ripristinato implicitamente (mai toccato), la posa
  // resta quella della selezione invece di saltare al globale.
  await page.keyboard.press("Escape");
  await expect(hud).toContainText("Anteprima render");
  await page.keyboard.press("Escape");
  await expect(hud).toHaveCount(0, { timeout: 10000 });
  await page.waitForTimeout(1200);
  expect(distance(await cameraPosition(), focusedPose)).toBeLessThan(0.01);
  await canvas.screenshot({ path: "tmp/preview/f4-focused-exit.png" });
});
