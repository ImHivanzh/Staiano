import { test, expect } from "./browser-test";
import { openDisclosure } from "./ui-helpers";
import { exportPlenumFixture } from "./plenum-ui-fixture";
import { addRectangle, createProject } from "../src/domain/project";
import { applyFanCoil } from "../src/domain/fan-coils/apply";

test("accessori SLI a soffitto visibili nella scheda", async ({ page }) => {
  test.setTimeout(180_000);
  let project = createProject("SLI accessori", 35);
  project.projectSettings.externalWallThicknessM = 0.3;
  project = addRectangle(project, project.floors[0].id, {
    width: 3.2,
    length: 3.2,
    height: 2.9,
    name: "Salone",
  });
  project.rooms[0].ceilingHeightM = 2.55;
  project = applyFanCoil(
    project,
    project.rooms[0].id,
    "innova-airleaf-sli-400-2t",
    { mounting: "ceiling" },
  );
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "sli-accessori.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  // Centro del corpo coperto in pianta: Invio attiva come il doppio clic.
  await plan.getByTestId("fan-coil-2d").focus();
  await page.keyboard.press("Enter");
  const list = page.locator("#proprieta-progetto .accessori-installazione");
  await expect(list).toBeVisible();
  await expect(list).toContainText("DR0551II");
  await expect(list).toContainText("DR0560II");
  await expect(list).toContainText("DB0195II");
  const dialog = page.getByRole("dialog", { name: "Configura apparecchio" });
  const dialogList = dialog.locator(".accessori-installazione").last();
  await dialogList.scrollIntoViewIfNeeded();
  await expect(dialogList).toContainText("DR0551II");
  await page.screenshot({ path: ".impeccable/review/sli-accessori.png" });
});

test("pannello deselezionato: a soffitto restano le griglie nel cartongesso", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  let project = createProject("SLI senza pannello", 35);
  project.projectSettings.externalWallThicknessM = 0.3;
  project = addRectangle(project, project.floors[0].id, {
    width: 3.2,
    length: 3.2,
    height: 2.9,
    name: "Salone",
  });
  project.rooms[0].ceilingHeightM = 2.55;
  project = applyFanCoil(
    project,
    project.rooms[0].id,
    "innova-airleaf-sli-400-2t",
    { mounting: "ceiling" },
  );
  const unitId = project.fanCoils![0].id;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "sli-griglie.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await expect(plan.getByTestId("fan-coil-2d")).toHaveCount(1);
  await openDisclosure(page, "Modifica");
  await page
    .getByLabel("Elemento nel progetto", { exact: true })
    .selectOption(unitId);
  const toggle = page.getByRole("button", {
    name: "Mostra proprietà",
    exact: true,
  });
  if ((await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  const inspector = page.locator("#proprieta-progetto");
  const list = inspector.locator(".accessori-installazione");
  const panelRow = list.locator("li").filter({ hasText: "LC0619II" });
  const beforeCount = await list.locator("li").count();
  await panelRow.locator('input[type="checkbox"]').uncheck();
  await expect(panelRow).toHaveAttribute("data-escluso", "true");
  await expect(inspector.locator(".accessori-sezione summary")).toContainText(
    `${beforeCount - 1} di ${beforeCount} voci`,
  );
  // Con il comando scelto la scheda di collegamento entra nella lista.
  await inspector.getByRole("button", { name: /EGB749II/ }).click();
  const boardRow = list.locator("li").filter({ hasText: "ESE746II" });
  await expect(boardRow).toContainText("Scheda di collegamento");
  await expect(boardRow).toContainText("200 €");
  await expect(boardRow.locator('input[type="checkbox"]')).toBeChecked();
  await expect(inspector.locator(".accessori-scheda")).toContainText(
    "EGB749II",
  );
  // Griglie bianche: stesso prezzo, codice con 201 finale.
  await inspector
    .getByLabel("Colore griglie a profilo ricurvo")
    .selectOption("white");
  await expect(list).toContainText("DR0551II201");
  await expect(list).toContainText("DR0560II201");
  const saved = await exportPlenumFixture(page);
  expect(saved.fanCoils![0].accessoriesOff).toEqual(["LC0619II"]);
  expect(saved.fanCoils![0].controllerId).toBeTruthy();
  expect(saved.fanCoils![0].grilleColor).toBe("white");
  await page.screenshot({
    path: ".impeccable/review/sli-accessori-escluso.png",
  });

  await page.reload();
  await openDisclosure(page, "Modifica");
  await page
    .getByLabel("Elemento nel progetto", { exact: true })
    .selectOption(unitId);
  const toggle3d = page.getByRole("button", {
    name: "Mostra proprietà",
    exact: true,
  });
  if ((await toggle3d.getAttribute("aria-expanded")) !== "true")
    await toggle3d.click();
  await expect(
    page.locator("#proprieta-progetto .accessori-installazione"),
  ).toContainText("LC0619II");
  // Bianco e spunte restano anche dopo la riapertura.
  await expect(
    page.locator("#proprieta-progetto .accessori-installazione"),
  ).toContainText("DR0551II201");
  await page
    .getByLabel("Colore griglie a profilo ricurvo")
    .selectOption("grey");

  await page.getByRole("button", { name: "3D", exact: true }).click();
  const viewer = page.getByTestId("viewer-3d"),
    canvas = viewer.locator("canvas");
  await expect(canvas).toHaveAttribute("data-rendered", "true");
  await openDisclosure(viewer, "Vista 3D");
  await viewer
    .getByRole("button", { name: "Avvicina selezione", exact: true })
    .click();
  await viewer.locator("summary").filter({ hasText: "Vista 3D" }).click();
  await expect
    .poll(async () =>
      Number(
        (await canvas.getAttribute("data-camera-position"))!.split(",")[1],
      ),
    )
    .toBeLessThan(2.55);
  const move = viewer.getByRole("button", { name: "Sposta 3D", exact: true });
  if ((await move.getAttribute("aria-pressed")) === "true") await move.click();
  await canvas.screenshot({ path: info.outputPath("sli-griglie.png") });
  await canvas.screenshot({
    path: ".impeccable/review/sli-griglie-soffitto.png",
  });
});
