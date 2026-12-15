import { mkdirSync, readFileSync } from "node:fs";
import { expect, test } from "./browser-test";
import { pickPlanPoint } from "./ui-helpers";

test("pavimento radiante: pannello salva e persiste, consumi per tipologia in Controlli", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  mkdirSync("tmp/preview", { recursive: true });
  const fixture = JSON.parse(
    readFileSync(".cache/guided-ui-fixtures.json", "utf8"),
  ).empty;
  for (const key of [
    "hvacSystems",
    "installations",
    "airTerminals",
    "plenums",
    "ducts",
    "fanCoils",
    "radiators",
    "hydronicSystems",
    "ductedDrafts",
    "heatPumpDrafts",
    "equipmentDrafts",
    "floorHeatingSystems",
  ])
    fixture[key] = [];
  fixture.rooms.forEach((room: { systemType: string }) => {
    room.systemType = "none";
  });
  await page.goto("/");
  // Sul dev server l'idratazione può arrivare dopo il load: senza questo
  // wait il change del file input si perde prima del mount React.
  await page.waitForLoadState("networkidle");
  await page.getByTestId("project-file").setInputFiles({
    name: "radiant.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Seleziona", exact: true }).click();
  const room = fixture.rooms[0];
  await pickPlanPoint(plan, room.centroid.x, room.centroid.y);
  await expect(page.getByTestId("room-area")).toContainText("48,00");

  await page
    .getByRole("button", { name: "Pavimento radiante", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: /Pavimento radiante — Soggiorno/,
  });
  await expect(dialog).toBeVisible();
  await dialog
    .getByLabel("Temperatura di mandata", { exact: true })
    .fill("38");
  await expect(dialog).toContainText("Temperatura di mandata richiesta");
  await expect(dialog).toContainText("Circuiti");
  // (a) A 38 °C la fixture è non fattibile (superficie > 29 °C): Salva resta
  // abilitato di proposito — la configurazione si salva, la validation avvisa.
  await expect(dialog).toContainText("Non fattibile");
  const saveButton = dialog.getByRole("button", {
    name: "Salva pavimento radiante",
    exact: true,
  });
  await expect(saveButton).toBeEnabled();
  // (b) Input invalido (ritorno ≥ mandata): Salva disabilitato finché non torna valido.
  await dialog
    .getByLabel("Temperatura di ritorno", { exact: true })
    .fill("40");
  await expect(saveButton).toBeDisabled();
  await dialog
    .getByLabel("Temperatura di ritorno", { exact: true })
    .fill("30");
  await expect(saveButton).toBeEnabled();
  await dialog.screenshot({ path: "tmp/preview/radiant-pannello.png" });

  await dialog
    .getByRole("button", { name: "Salva pavimento radiante", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");

  // Riapertura: i valori salvati tornano nel pannello.
  await page
    .getByRole("button", { name: "Pavimento radiante", exact: true })
    .click();
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByLabel("Temperatura di mandata", { exact: true }),
  ).toHaveValue("38");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();

  // (d) Selettore Controlli ancorato alla navigazione principale (stabile,
  // niente .first() sull'ambiguità con gli altri pulsanti Controlli). La
  // scheda si verifica PRIMA della rimozione: dopo, l'impianto non esiste più.
  await page
    .getByRole("navigation", { name: "Navigazione principale" })
    .getByRole("button", { name: /^Controlli/ })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Consumi e costi per tipologia (stima)",
    }),
  ).toBeVisible();
  const card = page.locator(
    "section[aria-label='Consumi e costi per tipologia (stima)']",
  );
  await expect(card).toContainText("Pavimento radiante");
  await expect(
    card.getByRole("columnheader", { name: "Costo €/a" }),
  ).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await card.screenshot({ path: "tmp/preview/consumi-tipologie.png" });

  // (c) Rimozione: si torna in Planimetria (selezione stanza conservata),
  // conferma inline, salvataggio, valori tornati ai default.
  await page
    .getByRole("navigation", { name: "Navigazione principale" })
    .getByRole("button", { name: "Planimetria", exact: true })
    .click();
  await expect(page.getByTestId("room-area")).toContainText("48,00");
  await page
    .getByRole("button", { name: "Pavimento radiante", exact: true })
    .click();
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByLabel("Temperatura di mandata", { exact: true }),
  ).toHaveValue("38");
  await dialog
    .getByRole("button", { name: "Rimuovi pavimento radiante", exact: true })
    .click();
  await expect(dialog).toContainText(
    "Rimuovere il pavimento radiante della stanza?",
  );
  await dialog
    .getByRole("button", { name: "Sì, rimuovi", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  await page
    .getByRole("button", { name: "Pavimento radiante", exact: true })
    .click();
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByLabel("Temperatura di mandata", { exact: true }),
  ).toHaveValue("35");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
});
