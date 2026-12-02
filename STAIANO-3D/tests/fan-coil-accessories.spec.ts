import { test, expect } from "./browser-test";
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
  await plan.getByTestId("fan-coil-2d").click();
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
