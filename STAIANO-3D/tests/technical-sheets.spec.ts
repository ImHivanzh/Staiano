import { readFileSync } from "node:fs";
import { expect, test } from "./browser-test";
import { openDisclosure, proceedPastExportChecks } from "./ui-helpers";

test("project downloads an archive of original technical sheets and their index", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/realistic-home.hvacproj");
  await openDisclosure(page, "File");
  const downloading = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Scarica schede tecniche", exact: true })
    .click();
  await proceedPastExportChecks(page);
  const download = await downloading;
  await download.saveAs(info.outputPath("installed-technical-sheets.zip"));
  expect(download.suggestedFilename()).toMatch(/-schede-tecniche\.zip$/);
  const archive = readFileSync((await download.path())!);
  expect(archive.readUInt32LE(0)).toBe(0x04034b50);
  const nameLength = archive.readUInt16LE(26);
  expect(archive.subarray(30, 30 + nameLength).toString()).toBe(
    "INDICE-schede-tecniche.txt",
  );
  expect(archive.toString()).toContain("SHA256:");
  await expect(page.getByText(/documenti scaricati\./)).toBeVisible();
});

test("i controlli pre-esportazione si possono disattivare per il progetto", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/realistic-home.hvacproj");
  await openDisclosure(page, "File");
  const first = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Scarica schede tecniche", exact: true })
    .click();
  const gate = page.getByTestId("controlli-esportazione");
  await expect(gate).toBeVisible();
  await gate
    .getByRole("checkbox", {
      name: "Non chiedere più per questo progetto",
    })
    .check();
  await gate.getByRole("button", { name: /^Esporta/ }).click();
  await first;
  await expect(
    page.getByRole("button", { name: "Scarica schede tecniche", exact: true }),
  ).toBeEnabled();
  const second = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Scarica schede tecniche", exact: true })
    .click();
  await second;
  await expect(gate).toHaveCount(0);
  // La scelta resta nel progetto anche dopo il ricaricamento.
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  await page.reload();
  await expect(page.getByTestId("editor-2d")).toBeVisible();
  await openDisclosure(page, "File");
  const third = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Scarica schede tecniche", exact: true })
    .click();
  await third;
  await expect(gate).toHaveCount(0);
  // Riattivandoli dal menu File il riepilogo torna a comparire.
  await openDisclosure(page, "File");
  await page
    .getByRole("checkbox", { name: "Controlla prima di esportare" })
    .check();
  const fourth = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Scarica schede tecniche", exact: true })
    .click();
  await expect(gate).toBeVisible();
  await gate.getByRole("button", { name: /^Esporta/ }).click();
  await fourth;
});
