import { expect, test } from "./browser-test";
import { createProject, addRectangle } from "../src/domain/project";
import { fanCoilCatalog } from "../src/domain/catalogs/fan-coils";
import { exportPlenumFixture } from "./plenum-ui-fixture";
import { pickPlanPoint } from "./ui-helpers";

/** FCZ PO collegata: la taglia provvisoria resta NON VALIDA finché non si sceglie. */
test("dopo il collegamento la FCZ PO resta NON VALIDA e non salva la taglia più piccola", async ({
  page,
}) => {
  test.setTimeout(120000);
  const empty = createProject();
  const layout = addRectangle(empty, empty.floors[0].id, {
    width: 5,
    length: 4,
    height: 2.7,
    name: "Sala",
  });
  // FCZ PO senza mobile: a soffitto sta solo nel vuoto di un controsoffitto.
  const room = layout.rooms[0];
  const bottomWall = layout.walls.find(
    (wall) =>
      room.wallIds.includes(wall.id) &&
      Math.abs(wall.start.y) < 1e-6 &&
      Math.abs(wall.end.y) < 1e-6,
  )!;
  const wallLength = Math.hypot(
    bottomWall.end.x - bottomWall.start.x,
    bottomWall.end.y - bottomWall.start.y,
  );
  const project = {
    ...layout,
    rooms: layout.rooms.map((item) =>
      item.id === room.id
        ? {
            ...item,
            ceilingBands: [
              {
                id: "band-controsoffitto",
                name: "Controsoffitto",
                wallId: bottomWall.id,
                offsetM: 0.05,
                lengthM: wallLength - 0.1,
                depthM: 3.9,
                elevationM: 2,
              },
            ],
          }
        : item,
    ),
  };
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "fcz-po-non-valida.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan
    .getByRole("button", { name: "Ventilconvettore", exact: true })
    .click();
  await pickPlanPoint(plan, 2, 0.8);
  await plan.getByTestId("draft-fanCoil").dblclick();
  const equipment = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await equipment.getByRole("button", { name: "Aermec", exact: true }).click();
  await equipment.getByRole("button", { name: "2 tubi", exact: true }).click();
  await equipment
    .getByRole("group", { name: "Modello" })
    .getByRole("button", { name: /FCZ PO Ventilconvettori canalizzabili/ })
    .click();
  // Senza bocchette la taglia è solo un ingombro: si salva come provvisoria.
  await expect(equipment.getByTestId("fan-coil-size-pending")).toBeVisible();
  await equipment
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true })
    .click();
  await expect(equipment).toHaveCount(0);

  // Una bocchetta collegata: ora la macchina ha un carico da coprire.
  await plan.getByRole("button", { name: "Bocchetta", exact: true }).click();
  await pickPlanPoint(plan, 2.5, 2.4);
  await expect(plan.getByTestId("draft-terminal")).toHaveCount(1);
  await plan.getByRole("button", { name: "Collega", exact: true }).click();
  await plan.getByTestId("fan-coil-2d").locator("rect").first().click();
  await expect(plan.getByTestId("pending-connection")).toHaveCount(1);
  await page.keyboard.press("Escape");

  // Centro del corpo coperto in pianta: Invio attiva come il doppio clic.
  await plan.getByTestId("fan-coil-2d").focus();
  await page.keyboard.press("Enter");
  await expect(equipment).toBeVisible();
  await expect(equipment.getByTestId("fan-coil-size-invalid")).toBeVisible();
  // Nessuna taglia risulta selezionata: la provvisoria non è una scelta.
  await expect(
    equipment
      .getByRole("group", { name: "Taglia" })
      .locator('[aria-pressed="true"]'),
  ).toHaveCount(0);
  // Salvare senza scegliere non chiude e non accetta la più piccola.
  await equipment
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true })
    .click();
  await expect(equipment).toBeVisible();
  await expect(
    page.getByText(/La macchina è in stato NON VALIDO/),
  ).toBeVisible();
  await equipment
    .getByTestId("fan-coil-size-invalid")
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: "tmp/preview/fan-coil-non-valida.png" });

  const recommendation = equipment.getByRole("button", {
    name: /Usa taglia consigliata/,
  });
  await expect(recommendation).toBeVisible();
  const recommendedModel = (await recommendation.innerText()).match(
    /Usa taglia consigliata: (\S+)/,
  )?.[1];
  await recommendation.click();
  await expect(equipment.getByTestId("fan-coil-size-invalid")).toHaveCount(0);
  await equipment
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true })
    .click();
  await expect(equipment).toHaveCount(0);

  const saved = await exportPlenumFixture(page);
  expect(saved.fanCoils?.[0].sizePending).toBeFalsy();
  // Non basta azzerare il flag: deve essere salvata la taglia scelta, non la provvisoria.
  expect(saved.fanCoils?.[0].productId).toBe(
    fanCoilCatalog.products.find((product) => product.model === recommendedModel)
      ?.id,
  );
  // La taglia confermata non deve perdere la distribuzione appena collegata.
  const air = saved.hvacSystems.find((system) => system.fanCoilId);
  expect(air).toBeDefined();
  expect(
    saved.ductedDrafts?.filter(
      (draft) => draft.kind === "terminal" && draft.machineId === air!.id,
    ),
  ).toHaveLength(1);
});
