import { expect, test } from "./browser-test";
import type { Page } from "@playwright/test";
import { pickPlanPoint } from "./ui-helpers";
import { PerspectiveCamera, Vector3 } from "three";

// Le griglie a chiusura PUSH si aprono con un clic direttamente nel 3D.
async function placeReturnGrille(page: Page, family: string) {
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
    .getByRole("button", { name: `Scegli ${family}`, exact: true })
    .first()
    .click();
  const ceiling = popup
    .getByRole("group", { name: "Montaggio terminale" })
    .getByRole("button", { name: "Soffitto", exact: true });
  if (await ceiling.count()) await ceiling.click();
  const size = popup.getByRole("button", { name: /^600 × 200 mm/ });
  if (await size.count()) await size.first().click();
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

test("click on the EGA6 PUSH grille in 3D opens and closes the door", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  await placeReturnGrille(page, "EGA6");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.getByTestId("viewer-3d").locator("canvas");
  await expect(canvas).toHaveAttribute("data-rendered", "true", {
    timeout: 30000,
  });
  await page.waitForTimeout(1500);
  const grillePoint = async () => {
    const box = (await canvas.boundingBox())!;
    const camera = new PerspectiveCamera(
      Number(await canvas.getAttribute("data-camera-fov")),
      box.width / box.height,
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
      x: box.x + ((point.x + 1) * box.width) / 2,
      y: box.y + ((1 - point.y) * box.height) / 2,
    };
  };
  const clickGrille = async () => {
    const point = await grillePoint();
    await page.mouse.click(point.x, point.y);
  };
  const closed = page.getByRole("button", { name: "Apri botola", exact: true });
  const opened = page.getByRole("button", {
    name: "Chiudi botola",
    exact: true,
  });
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
  await canvas.screenshot({
    path: testInfo.outputPath("ega6-push-closed.png"),
  });
  // Trascinare per orbitare non deve aprire l'anta.
  const dragFrom = await grillePoint();
  await page.mouse.move(dragFrom.x, dragFrom.y);
  await page.mouse.down();
  await page.mouse.move(dragFrom.x + 90, dragFrom.y, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  await expect(closed).toHaveCount(1);
  await clickGrille();
  await expect(opened).toHaveCount(1);
  await expect(opened).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("button", { name: "Configura bocchetta", exact: true }),
  ).toHaveCount(1);
  await page.waitForTimeout(1200);
  await canvas.screenshot({ path: testInfo.outputPath("ega6-push-open.png") });
  await clickGrille();
  await expect(closed).toHaveCount(1);
  await page.waitForTimeout(1200);
  await canvas.screenshot({
    path: testInfo.outputPath("ega6-push-closed-again.png"),
  });
  // F4 anteprima: il click sulla griglia la aziona come le ante. Il
  // terminale è già scelto dall'editor, quindi il bottone HUD riflette
  // ancora lo stato dell'anta e ne prova il toggle. Entrando in F4 il
  // taglio editor si spegne e la camera finisce dentro il muro pieno
  // (schermo grigio): prima orbita+zoom sul punto come nel tratto
  // editor, finché la camera è sotto la griglia e la guarda dal basso
  // (a quota soffitto il raggio intercetta la lastra, non la griglia).
  const hud = page.locator('div[data-photo="on"]');
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Anteprima render");
  const frameGrille = async () => {
    // Stesse manovre del tratto editor (orbita in su + zoom sul punto):
    // in pan/zoom la camera restava a quota soffitto e il raggio del
    // click intercettava la lastra invece della griglia.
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
  };
  await frameGrille();
  await clickGrille();
  await expect(opened).toHaveCount(1);
  await page.waitForTimeout(1200);
  await canvas.screenshot({
    path: testInfo.outputPath("ega6-push-f4-open.png"),
  });
  const pointF4 = await grillePoint();
  await page.mouse.click(pointF4.x, pointF4.y);
  await expect(closed).toHaveCount(1);
  // Anche in fase render il click sulla PUSH toggla senza uscire dalla foto.
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Path tracing", { timeout: 30000 });
  const pointRender = await grillePoint();
  await page.mouse.click(pointRender.x, pointRender.y);
  await expect(opened).toHaveCount(1);
  await expect(hud).toContainText(/Path tracing|campioni|denoise/);
  const pointRender2 = await grillePoint();
  await page.mouse.click(pointRender2.x, pointRender2.y);
  await expect(closed).toHaveCount(1);
  await expect(hud).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(hud).toContainText("Anteprima render");
  await page.keyboard.press("Escape");
  await expect(hud).toHaveCount(0, { timeout: 10000 });
});

test("click on the EGQ-PUSH grille in 3D opens and closes the door", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  await placeReturnGrille(page, "EGQ-PUSH");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.getByTestId("viewer-3d").locator("canvas");
  await expect(canvas).toHaveAttribute("data-rendered", "true", {
    timeout: 30000,
  });
  await page.waitForTimeout(1500);
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 420, {
    steps: 20,
  });
  await page.mouse.up();
  await page.waitForTimeout(1200);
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
  const start = await grillePoint();
  await page.mouse.move(start.x, start.y);
  for (let step = 0; step < 14; step++) {
    await page.mouse.wheel(0, -800);
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(800);
  const closed = page.getByRole("button", { name: "Apri botola", exact: true });
  const opened = page.getByRole("button", {
    name: "Chiudi botola",
    exact: true,
  });
  await expect(closed).toHaveCount(1);
  await canvas.screenshot({
    path: testInfo.outputPath("egq-push-closed.png"),
  });
  const point = await grillePoint();
  await page.mouse.click(point.x, point.y);
  await expect(opened).toHaveCount(1);
  await page.waitForTimeout(1200);
  await canvas.screenshot({ path: testInfo.outputPath("egq-push-open.png") });
  await page.mouse.click(point.x, point.y);
  await expect(closed).toHaveCount(1);
  // Doppio clic da anta chiusa: il 1° clic la apre, il 2° apre la
  // configurazione senza richiuderla.
  await page.mouse.click(point.x, point.y, { clickCount: 2 });
  await expect(
    page.getByRole("dialog", { name: "Configura bocchetta", exact: true }),
  ).toBeVisible();
  await expect(opened).toHaveCount(1);
});
