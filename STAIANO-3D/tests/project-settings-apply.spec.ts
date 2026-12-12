import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./browser-test";
import { openDisclosure } from "./ui-helpers";
import type { Project } from "../src/schemas/project";

// Lazy: il globalSetup genera il fixture dopo la collection (v. alternative-button).
function guidedLegacy() {
  return JSON.parse(readFileSync(".cache/guided-ui-fixtures.json", "utf8"))
    .empty;
}

// Caricamento fixture come in tests/ducted-plan-flow.spec.ts (load su "empty").
async function load(page: Page) {
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "plan.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(guidedLegacy())),
  });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    guidedLegacy().name,
  );
}

async function openSettings(page: Page) {
  await openDisclosure(page, "File");
  await page
    .getByRole("button", { name: "Impostazioni progetto e piani" })
    .click();
  // h2 della pagina (l'h1 di testata ha lo stesso testo).
  await expect(
    page.getByRole("heading", { level: 2, name: "Impostazioni progetto" }),
  ).toBeVisible();
}

async function backToProject(page: Page) {
  await page.getByRole("button", { name: "Torna al progetto" }).click();
}

async function snapshot(page: Page): Promise<Project> {
  const waiting = page.waitForEvent("download");
  await openDisclosure(page, "File");
  await page
    .getByRole("button", { name: "Esporta copia del progetto", exact: true })
    .click();
  return JSON.parse(readFileSync((await (await waiting).path())!, "utf8"));
}

const uPareteEsterna = { name: "U parete esterna (W/m²K)", exact: true };
// Secondo pulsante Applica (barra in basso): nome accessibile distinto.
const applyBar = { name: "Applica le impostazioni dalla barra in basso" };

test("(a) i beta salvati sopravvivono al ritorno al Convenzionale applicato dalla barra in basso", async ({
  page,
}) => {
  await load(page);
  await openSettings(page);
  // Convenzionale (default del fixture): nessun parametro beta nel form.
  await expect(page.getByText("Parametri beta", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole("spinbutton", uPareteEsterna)).toHaveCount(0);

  // UNI 12831: imposto un valore U distinto e lo salvo (primo pulsante).
  await page.getByRole("radio", { name: /UNI 12831 semplificato/ }).click();
  await page.getByRole("spinbutton", uPareteEsterna).fill("1.23");
  // Solo il primo pulsante matcha «Applica impostazioni» (substring).
  await page.getByRole("button", { name: "Applica impostazioni" }).click();
  await expect(page.getByTestId("save-status")).toContainText("Salvato");

  // Torno al Convenzionale: i beta spariscono dal form...
  await page.getByRole("radio", { name: /Convenzionale/ }).click();
  await expect(page.getByText("Parametri beta", { exact: true })).toHaveCount(
    0,
  );
  await expect(page.getByRole("spinbutton", uPareteEsterna)).toHaveCount(0);
  // ...e applico dal SECONDO pulsante (barra in basso, aria-label distinto).
  await page.getByRole("button", applyBar).click();
  await expect(page.getByTestId("save-status")).toContainText("Salvato");

  // Salvato: metodo convenzionale, beta conservati.
  const saved = await snapshot(page);
  expect(saved.projectSettings.thermalMethod).toBe("conventional");
  expect(saved.projectSettings.thermalBeta.uExternalWallWm2k).toBe(1.23);

  // Rientrando in UNI il valore beta è conservato.
  await backToProject(page);
  await openSettings(page);
  await page.getByRole("radio", { name: /UNI 12831 semplificato/ }).click();
  await expect(page.getByRole("spinbutton", uPareteEsterna)).toHaveValue(
    "1.23",
  );
});

test("(b) col comune la zona è quella del comune, disabilitata, e resta salvata dopo Applica dalla barra", async ({
  page,
}) => {
  await load(page);
  await openSettings(page);
  const zoneSelect = page.locator('select[name="ct_climateZone"]');
  await expect(zoneSelect).toBeEnabled();

  // Selezione Napoli (NA) · Zona C dal campo comune.
  await page.getByPlaceholder("Cerca il comune").fill("Napoli");
  await page
    .getByRole("option", { name: /Napoli \(NA\)/ })
    .first()
    .click();
  await expect(zoneSelect).toBeDisabled();
  await expect(zoneSelect).toHaveValue("C");

  // Applico dal secondo pulsante (barra in basso).
  await page.getByRole("button", applyBar).click();
  await expect(page.getByTestId("save-status")).toContainText("Salvato");

  const saved = await snapshot(page);
  expect(saved.comune).toBe("Napoli");
  expect(saved.provincia).toBe("NA");
  expect(saved.projectSettings.contotermico.climateZone).toBe("C");

  // Dopo Applica e riapertura impostazioni: zona C e select ancora disabilitata.
  await backToProject(page);
  await openSettings(page);
  await expect(page.getByPlaceholder("Cerca il comune")).toHaveValue(
    "Napoli (NA)",
  );
  await expect(zoneSelect).toBeDisabled();
  await expect(zoneSelect).toHaveValue("C");
});

test("(c) con la barra Applica presente, «Applica spessori a tutti i muri» applica spessori e impostazioni (submitter)", async ({
  page,
}) => {
  await load(page);
  await openSettings(page);
  // Barra in basso presente: il pulsante muri deve comunque essere
  // riconosciuto come submitter (value «walls»), non scartato o confuso.
  await expect(page.getByRole("button", applyBar)).toBeVisible();
  await page
    .getByRole("group", { name: "Misura Spessore muri esterni", exact: true })
    .getByRole("combobox")
    .selectOption("mm");
  await page
    .getByRole("spinbutton", { name: "Spessore muri esterni (mm)" })
    .fill("450");
  await page
    .getByRole("button", { name: "Applica spessori a tutti i muri" })
    .click();
  await expect(page.getByTestId("save-status")).toContainText("Salvato");
  // Nessun errore visibile nella pagina (l'alert dell'overlay dev di
  // Next è fuori da <main> e non è un errore dell'app).
  await expect(page.locator("main [role=\"alert\"]:visible")).toHaveCount(0);

  // Salvato: impostazione applicata e muri esterni del fixture (0,30 m)
  // portati a 0,45 m nello stesso commit.
  const saved = await snapshot(page);
  expect(saved.projectSettings.externalWallThicknessM).toBe(0.45);
  const esterni = saved.walls.filter((wall) => wall.type === "ESTERNO");
  expect(esterni.length).toBeGreaterThan(0);
  expect(esterni.every((wall) => wall.thickness === 0.45)).toBe(true);
});
