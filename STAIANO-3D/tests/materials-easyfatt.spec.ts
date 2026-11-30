import { test, expect } from "./browser-test";
import { dossierFixture } from "../src/services/pdf/fixture";
import { readFile } from "node:fs/promises";
import { unzipSync, strFromU8 } from "three/addons/libs/fflate.module.js";
import { openDisclosure } from "./ui-helpers";

test("Easyfatt exports every material grouped by room, including items without codes", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles({
      name: "materiali.hvacproj",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(dossierFixture())),
    });
  await openDisclosure(page, "File");
  const prices = page.getByRole("checkbox", {
    name: "Includi prezzi di listino",
  });
  await expect(prices).not.toBeChecked();
  await prices.check();
  await expect(prices).toBeChecked();
  const waiting = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Materiali per Danea Easyfatt · Excel" })
    .click();
  const gate = page.getByTestId("controlli-esportazione");
  await expect(gate).toBeVisible();
  await expect(gate).toContainText("Controlli");
  await gate.getByRole("button", { name: /^Esporta/ }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/);
  const files = unzipSync(
    new Uint8Array(await readFile((await download.path())!)),
  );
  const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
  expect(sheet).toContain("**STANZA: SOGGIORNO**");
  expect(sheet).toContain("**STANZA: CAMERA MATRIMONIALE**");
  const radiator = [
    ...sheet.matchAll(/<row r="(\d+)">([\s\S]*?)<\/row>/g),
  ].find(
    (entry) =>
      entry[2].includes("CORDIVARI") &&
      !entry[2].includes("STAFFE") &&
      !entry[2].includes("VALVOLA") &&
      !entry[2].includes("DETENTORE") &&
      !entry[2].includes("KIT"),
  )!;
  expect(radiator).toBeDefined();
  expect(radiator[2]).toContain(`<c r="A${radiator[1]}"/>`);
});
