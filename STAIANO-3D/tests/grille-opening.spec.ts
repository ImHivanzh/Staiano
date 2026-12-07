import { expect, test } from "./browser-test";
import { pickPlanPoint } from "./ui-helpers";
import { PerspectiveCamera, Vector3 } from "three";

// La griglia EGA6 PUSH si apre con un clic direttamente nel 3D.
test("click on the EGA6 PUSH grille in 3D opens and closes the door", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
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
  await plan.getByTestId("draft-terminal").click();
  const popup = page.getByRole("dialog", {
    name: "Scegli bocchetta sul punto",
  });
  await popup
    .getByRole("group", { name: "Funzione delle bocchette" })
    .getByRole("button", { name: "Ripresa", exact: true })
    .click();
  await popup
    .getByRole("button", { name: "Scegli EGA6", exact: true })
    .first()
    .click();
  await popup
    .getByRole("group", { name: "Montaggio terminale" })
    .getByRole("button", { name: "Soffitto", exact: true })
    .click();
  const size = popup.getByRole("button", { name: /^600 × 200 mm/ });
  if (await size.count()) await size.first().click();
  await popup
    .getByRole("button", { name: /Alluminio anodizzato naturale/ })
    .click();
  const save = popup
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(popup).toHaveCount(0);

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
});
