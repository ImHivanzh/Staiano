import { test, expect } from "./browser-test";
import { addRectangle, createProject } from "../src/domain/project";
import { pickPlanPoint } from "./ui-helpers";

// Due ventilconvettori nella stessa stanza: il secondo deve ricevere la sua
// quota del carico, non zero perché il primo la copre già.
test("propone la taglia al secondo apparecchio della stanza", async ({
  page,
}) => {
  let project = createProject("Quota ventilconvettori", 35);
  project.projectSettings.externalWallThicknessM = 0.3;
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    name: "Salone",
  });
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "quota-ventilconvettori.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  const popup = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  const place = async (x: number) => {
    await plan
      .getByRole("button", { name: "Ventilconvettore", exact: true })
      .click();
    await pickPlanPoint(plan, x, 0.4);
    await plan.getByTestId("draft-fanCoil").click();
    if (!(await popup.isVisible()))
      await plan.getByTestId("draft-fanCoil").click();
    await popup
      .getByRole("group", { name: "Marca" })
      .getByRole("button", { name: /Olimpia/ })
      .click();
    // Il selettore dei tubi c'è solo quando la marca ne ha due: con Olimpia
    // parte già da 2 tubi.
    const pipes = popup.getByRole("button", { name: "2 tubi", exact: true });
    if (await pipes.count()) await pipes.click();
  };
  // Primo apparecchio: la taglia più grande della prima famiglia a parete.
  await place(1);
  await popup
    .getByRole("group", { name: "Modello" })
    .getByRole("button")
    .first()
    .click();
  await popup
    .getByRole("group", { name: "Taglia" })
    .getByRole("button")
    .last()
    .click();
  await popup.getByRole("button", { name: "Salva", exact: true }).click();
  // Secondo apparecchio nella stessa stanza.
  await place(3);
  await popup
    .getByRole("group", { name: "Modello" })
    .getByRole("button")
    .first()
    .click();
  await expect(popup.getByLabel("Ventilconvettore consigliato")).toBeVisible();
  await expect(popup.getByText(/2 apparecchi/)).toBeVisible();
  await expect(popup.getByText(/Nessuna taglia di questo modello/)).toHaveCount(
    0,
  );
});
