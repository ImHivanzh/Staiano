import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pickTerminalLength } from "./ui-helpers";
import { expect, test } from "./browser-test";
import { pickPlanPoint } from "./ui-helpers";

function fixtureWithMachine() {
  return JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `
    import {guidedProjectFixture} from './tests/guided-fixture.ts';
    import {placeMachineOnPlan} from './src/domain/ducted/graphic-installation.ts';
    const p=guidedProjectFixture();
    console.log(JSON.stringify(placeMachineOnPlan(p,p.hvacSystems[0].id,p.rooms[0].id,{x:3,y:4})));
  `,
      ],
      { encoding: "utf8" },
    ),
  );
}

for (const width of [1920, 1024]) {
  test(`published finishes show anodized aluminium, the white surcharge and custom RAL at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 1920 ? 1080 : 1366 });
    const fixture = fixtureWithMachine();
    await page.goto("/");
    await page.getByTestId("project-file").setInputFiles({
      name: "terminal-finishes.hvacproj",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(fixture)),
    });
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
    await popup
      .getByRole("button", { name: "Scegli EGA6", exact: true })
      .first()
      .click();
    await expect(
      popup.getByRole("button", {
        name: "Alluminio anodizzato naturale · colore non specificato",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      popup.getByRole("button", {
        name: "RAL 9016 · Bianco · +20%",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      popup.getByRole("button", {
        name: "RAL a scelta · da quotare",
        exact: true,
      }),
    ).toHaveCount(0);
    await popup.screenshot({
      path: `.cache/terminal-finish-ega6-${width}.png`,
    });
    await popup
      .getByRole("group", { name: "Funzione delle bocchette" })
      .getByRole("button", { name: "Mandata", exact: true })
      .click();
    await popup.getByText("Tutti i modelli Ecoclima", { exact: true }).click();
    await popup
      .getByRole("button", { name: "Scegli EBA", exact: true })
      .click();
    await popup
      .getByRole("button", { name: "RAL a scelta · da quotare", exact: true })
      .click();
    await popup.getByLabel("Codice RAL a scelta").fill("RAL 7035");
    await expect(popup.getByLabel("Codice RAL a scelta")).toHaveValue(
      "RAL7035",
    );
    await expect(
      popup.getByRole("button", { name: /RAL7035.*valore precedente/ }),
    ).toHaveCount(0);
    await expect(popup.getByLabel("Finitura scelta")).toHaveCount(0);
    await popup.screenshot({
      path: `.cache/terminal-finish-custom-ral-${width}.png`,
    });
  });
}

test("EDLS defaults to white, drags without opening a popup and rotates", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const fixture = fixtureWithMachine();
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "terminal-movement.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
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
  await popup.getByRole("button", { name: "Scegli EDLS", exact: true }).click();
  await pickTerminalLength(popup, 1000);
  const save = popup
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true });
  await expect(popup.getByLabel("Finitura scelta")).toHaveCount(0);
  await expect(
    popup.getByRole("button", { name: "RAL 9005 · Nero", exact: true }),
  ).toBeVisible();
  await expect(
    popup
      .getByRole("group", { name: "Colore scelto", exact: true })
      .getByRole("button", { name: "RAL 9016 · Bianco", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    popup
      .getByRole("group", { name: "Colore scelto", exact: true })
      .getByRole("button", { name: "RAL 9016 · Bianco", exact: true }),
  ).toHaveAttribute("data-finish", "RAL9016");
  await expect(
    popup
      .getByRole("button", { name: "RAL 9016 · Bianco", exact: true })
      .locator('span[aria-hidden="true"]'),
  ).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await popup.screenshot({ path: ".cache/color-buttons-desktop.png" });
  await save.click();
  await expect(popup).toHaveCount(0);
  const terminal = plan.getByTestId("terminal-supply");
  const before = await terminal.getAttribute("transform");
  await plan.getByRole("button", { name: "Muovi (M)", exact: true }).click();
  const canvas = plan.getByTestId("editor-2d");
  await canvas.scrollIntoViewIfNeeded();
  const points = await canvas.evaluate((node) => {
    const matrix = (node as SVGSVGElement).getScreenCTM()!;
    return [new DOMPoint(4, 2), new DOMPoint(5, 3)].map((p) => {
      const screen = p.matrixTransform(matrix);
      return { x: screen.x, y: screen.y };
    });
  });
  await page.mouse.move(points[0].x, points[0].y);
  await page.mouse.down();
  await page.mouse.move(points[1].x, points[1].y, { steps: 10 });
  await page.mouse.up();
  await expect(terminal).not.toHaveAttribute("transform", before!);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const moved = await terminal.getAttribute("transform");
  await plan.getByRole("button", { name: "Ruota 90°", exact: true }).click();
  await expect(terminal).not.toHaveAttribute("transform", moved!);
  const rotation = async () =>
    Number(
      (await terminal.getAttribute("transform"))!.match(
        /rotate\(([^)]+)\)/,
      )![1],
    );
  expect(await rotation()).toBeCloseTo(90);
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  await page.reload();
  await expect(terminal).toBeVisible();
  expect(await rotation()).toBeCloseTo(90);
});

test("doppio clic 2D apre la configurazione senza toccare il selettore colore", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/celentano-ceiling-hoses.hvacproj");
  const rect = page.getByTestId("terminal-return").first().locator("rect");
  await expect(rect).toBeVisible({ timeout: 45000 });
  const box = await rect.boundingBox();
  // Il primo clic apre l'ispettore e ridimensiona la pianta: il secondo press
  // cade sullo stesso punto schermo, ora occupato dall'input colore.
  await page.evaluate(() => {
    (window as unknown as { gesture: string[] }).gesture = [];
    for (const name of ["pointerdown", "click"]) {
      document.addEventListener(
        name,
        (event) =>
          (window as unknown as { gesture: string[] }).gesture.push(
            `${name}:${(event.target as Element).tagName}`,
          ),
        true,
      );
    }
  });
  await rect.dblclick();
  const dialog = page.getByRole("dialog", { name: "Configura bocchetta" });
  await expect(dialog).toBeVisible({ timeout: 12000 });
  const gesture = await page.evaluate(
    () => (window as unknown as { gesture: string[] }).gesture,
  );
  expect(gesture.filter((entry) => entry === "pointerdown:INPUT")).toEqual([]);
  await page.screenshot({ path: "tmp/preview/doubleclick-config.png" });
  // Il clic singolo sull'input colore deve continuare a funzionare.
  await dialog
    .locator("footer")
    .getByRole("button", { name: "Annulla", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  // Fuori dalla finestra del gesto, un clic singolo sullo stesso punto deve
  // raggiungere l'input colore come prima (niente guard permanente).
  await page.evaluate(
    () => ((window as unknown as { gesture: string[] }).gesture = []),
  );
  await page.waitForTimeout(1100);
  await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
  const single = await page.evaluate(
    () => (window as unknown as { gesture: string[] }).gesture,
  );
  expect(single).toContain("pointerdown:INPUT");
  await page.keyboard.press("Escape");
});

test("doppio clic su bocchetta bloccata mostra l'avviso, niente dialog", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "unconfigured-connections.hvacproj",
    mimeType: "application/json",
    buffer: readFileSync("tests/fixtures/unconfigured-connections.json"),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Bocchetta", exact: true }).click();
  await plan.getByTestId("draft-terminal").dblclick();
  await expect(page.locator(".notifica-toast[role=alert]")).toContainText(
    "Collega prima la bocchetta",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
