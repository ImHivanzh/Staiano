import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./browser-test";

// Pillola della pagina Conto Termico: in rata unica mostra il TOTALE (niente
// €/anno), a rate mostra la rata annua effettiva (totale/anni). In entrambi i
// casi il pulsante «Torna al progetto» è presente in testa e in fondo pagina.

function baseRaw() {
  const raw = JSON.parse(
    readFileSync("tests/fixtures/realistic-home.hvacproj", "utf8"),
  );
  raw.comune = "Napoli";
  raw.provincia = "NA";
  raw.projectSettings.contotermico = {
    climateZone: "E",
    subjectType: "privato",
    eligibleSpendEuro: null,
    replacesExistingGenerator: true,
    noOtherIncentives: true,
  };
  return raw;
}

// Due VRV 33,5 kW (da estimate.test m5: privato > 15.000 €, a rate su 5 anni
// perché ΣPrated = 67 kW > 35). Versione e potenza dal catalogo generato,
// come farebbe un progetto salvato dall'app.
function vrvRaw() {
  const raw = baseRaw();
  const vrv = JSON.parse(
    readFileSync("catalog-data/generated/vrv.json", "utf8"),
  );
  const outdoor = vrv.outdoorUnits.find(
    (unit: { id: string }) => unit.id === "daikin-rxysq12ty1",
  );
  const roomId = raw.rooms[0].id;
  const system = (id: string) => ({
    id,
    type: "vrv",
    manufacturer: "Daikin",
    productId: outdoor.id,
    roomIds: [roomId],
    capacityW: outdoor.heatingW,
    airflowM3h: null,
    catalogVersion: vrv.version,
    indoorUnits: [],
    outdoorUnit: null,
    compatibilityStatus: "verified",
    linearPlan: null,
  });
  raw.hvacSystems = [system("sys-vrv-a"), system("sys-vrv-b")];
  raw.hydronicSystems = [];
  raw.airTerminals = [];
  raw.plenums = [];
  raw.ducts = [];
  return raw;
}

async function load(page: Page, raw: ReturnType<typeof baseRaw>) {
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "plan.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(raw)),
  });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    raw.name,
  );
  await expect(page.getByTestId("save-status")).toContainText("Salvato");
}

function headerAmountButton(page: Page) {
  return page
    .locator(".scenario-testata")
    .getByRole("button", { name: /apri la pagina Conto Termico/ });
}

test("rata unica: pillola col totale senza €/anno, tooltip in rata unica, Indietro in testa e in fondo", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await load(page, baseRaw());
  // Totale 1.458,42 € (≤ 15.000 €): tooltip di testata in rata unica.
  await expect(headerAmountButton(page)).toHaveAttribute(
    "title",
    /in rata unica \(vedi pagina Conto Termico\)$/,
  );
  await headerAmountButton(page).click();

  const section = page.locator('section[aria-label="Totale stimato spettante"]');
  await expect(section).toBeVisible();
  await expect(section).toContainText("in rata unica");
  await expect(section).not.toContainText("€/anno");

  const back = page.getByRole("button", { name: "Torna al progetto" });
  await expect(back).toHaveCount(2);
  await expect(back.first()).toBeVisible();
  await back.last().scrollIntoViewIfNeeded();
  await expect(back.last()).toBeVisible();
  await back.last().click();
  // Editor di nuovo visibile: la barra strumenti della planimetria
  // (.barra-strumenti è solo a stanze vuote, v. plan-settings-chrome).
  await expect(
    page.getByRole("toolbar", { name: "Strumenti della planimetria" }),
  ).toBeVisible();
});

test("a rate: pillola con rata annua effettiva e anni, tooltip su N anni", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await load(page, vrvRaw());
  // Totale 29.758,24 € su 5 anni (privato > 15.000 €): tooltip «su 5 anni».
  await expect(headerAmountButton(page)).toHaveAttribute(
    "title",
    /su 5 anni \(vedi pagina Conto Termico\)$/,
  );
  await headerAmountButton(page).click();

  const section = page.locator('section[aria-label="Totale stimato spettante"]');
  await expect(section).toBeVisible();
  await expect(section).toContainText("€/anno");
  await expect(section).toContainText("5 rate annuali");
  await expect(section).not.toContainText("in rata unica");
});
