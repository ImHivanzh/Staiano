import { test, expect } from "./browser-test";
import { addRectangle, createProject } from "../src/domain/project";
import { pickPlanPoint } from "./ui-helpers";

// Bi2 Naked SLI si incassa nella parete: con 100 mm di muro il Salva resta
// spento e il messaggio deve dire quanti millimetri mancano, non «soluzione
// compatibile».
test("a parete, un modello ad incasso spiega lo spessore che manca", async ({
  page,
}) => {
  let project = createProject("SLI incasso", 35);
  project.projectSettings.externalWallThicknessM = 0.1;
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    name: "Salone",
  });
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "sli-incasso.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan
    .getByRole("button", { name: "Ventilconvettore", exact: true })
    .click();
  await pickPlanPoint(plan, 2, 0.4);
  await plan.getByTestId("draft-fanCoil").dblclick();
  const popup = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await popup
    .getByRole("group", { name: "Marca" })
    .getByRole("button", { name: /Olimpia/ })
    .click();
  await popup
    .getByRole("group", { name: "Modello" })
    .getByRole("button", {
      name: "Bi2 Naked SLI Ventilconvettori a parete e a soffitto",
      exact: true,
    })
    .click();
  await popup
    .getByRole("group", { name: "Taglia" })
    .getByRole("button")
    .first()
    .click();
  // Il pannello spiega già perché non si può posare.
  await expect(popup.getByText(/è ad incasso: vuole 142 mm/)).toBeVisible();
  // E il Salva del dialogo ripete il motivo vero, non la frase generica.
  await popup.getByRole("button", { name: "Salva", exact: true }).click();
  const alert = page.locator(".notifica-toast.errore-app");
  await expect(alert).toContainText("142 mm");
  await expect(alert).toContainText("100 mm");
  await expect(alert).not.toContainText("soluzione compatibile");
});
