import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { expect, test } from "./browser-test";
import { projectSchema } from "../src/schemas/project";
import { dragPlanDevice, openDisclosure } from "./ui-helpers";

function projectWithoutPlenum() {
  return projectSchema.parse(
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "--input-type=module",
          "-e",
          `
    import { guidedProjectFixture, addGuidedTerminal } from './tests/guided-fixture.ts';
    import { placeMachineOnPlan } from './src/domain/ducted/graphic-installation.ts';
    let p = guidedProjectFixture();
    p.rooms[0].ceilingHeightM = 2.4;
    p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
    p = addGuidedTerminal(p, 1000);
    console.log(JSON.stringify(p));
  `,
        ],
        { encoding: "utf8" },
      ),
    ),
  );
}

async function importProject(page: Page) {
  const project = projectWithoutPlenum();
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "plenum-bocchetta.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByTestId("plenum-2d")).toHaveCount(0);
  return project;
}

async function exportProject(page: Page) {
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  const download = page.waitForEvent("download");
  await openDisclosure(page, "File");
  await page.getByRole("button", { name: "Esporta copia del progetto", exact: true }).click();
  return projectSchema.parse(
    JSON.parse(readFileSync((await (await download).path())!, "utf8")),
  );
}

test("Plenum crea il plenum della bocchetta agganciato alla bocchetta", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1600, height: 900 });
  const before = await importProject(page);
  const tool = page.getByRole("button", { name: "Plenum", exact: true });
  await tool.click();
  await page.getByTestId("terminal-supply").first().click();
  await expect(
    page.getByText(/Plenum creato e collegato alla bocchetta/),
  ).toBeVisible();
  await expect(page.getByTestId("plenum-2d")).toHaveCount(1);
  await expect(tool).toHaveAttribute("aria-pressed", "true");
  const after = await exportProject(page);
  const terminal = after.airTerminals.find(
    (item) => item.id === before.airTerminals[0].id,
  )!;
  const plenum = after.plenums.find(
    (item) => item.attachmentId === terminal.id,
  )!;
  expect(plenum).toBeDefined();
  expect(plenum.status).toBe("proposed");
  expect(terminal.plenumId).toBe(plenum.id);
  expect(after.ducts).toHaveLength(plenum.portCount ?? 1);
  await page.screenshot({ path: ".cache/plenum-bocchetta-2d.png" });
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByTestId("viewer-3d").locator("canvas")).toHaveAttribute("data-rendered", "true");
  await expect(page.getByTestId("viewer-3d").locator("canvas")).toHaveAttribute("data-duct-count", String(after.ducts!.length));
  await page.screenshot({ path: "output/verifiche-realismo/plenum-browser.png" });
});

test("cliccare di nuovo la stessa bocchetta seleziona il plenum esistente senza duplicarlo", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await importProject(page);
  const tool = page.getByRole("button", { name: "Plenum", exact: true });
  await tool.click();
  await page.getByTestId("terminal-supply").first().click();
  await expect(page.getByTestId("plenum-2d")).toHaveCount(1);
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
  await tool.click();
  // Il plenum copre la bocchetta: il secondo scelto va dato da tastiera.
  await page.getByTestId("terminal-supply").first().focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByText(/La bocchetta ha già il suo plenum/),
  ).toBeVisible();
  await expect(page.getByTestId("plenum-2d")).toHaveCount(1);
  await expect(tool).toHaveAttribute("aria-pressed", "true");
});

test("il plenum agganciato segue la bocchetta e conserva il distacco scelto", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1600, height: 900 });
  const before = await importProject(page);
  await page.getByRole("button", { name: "Plenum", exact: true }).click();
  await page.getByTestId("terminal-supply").first().click();
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  const moveTool = page.getByRole("button", { name: "Muovi (M)" });
  await moveTool.click();
  await dragPlanDevice(page, plan, plan.getByTestId("plenum-2d"), 4, 2);
  const placed = await exportProject(page);
  // Il plenum agganciato non si sposta da solo: trascinarlo muove la bocchetta.
  expect(placed.airTerminals[0].position).not.toEqual(
    before.airTerminals[0].position,
  );
  const offset = {
    x: placed.plenums[0].position.x - placed.airTerminals[0].position.x,
    y: placed.plenums[0].position.y - placed.airTerminals[0].position.y,
  };
  await moveTool.click();
  const plenum = plan.getByTestId("plenum-2d");
  const plenumBefore = await plenum.getAttribute("transform");
  await dragPlanDevice(
    page,
    plan,
    plan.getByTestId("terminal-supply").first(),
    5,
    3,
    async () => {
      // Anteprima: il plenum si muove con la bocchetta già durante il trascinamento.
      await expect(plenum).not.toHaveAttribute("transform", plenumBefore!);
    },
  );
  const after = await exportProject(page);
  expect(after.airTerminals[0].position).not.toEqual(
    before.airTerminals[0].position,
  );
  // La bocchetta trascina il plenum: il distacco scelto resta invariato.
  expect(after.plenums[0].position).not.toEqual(placed.plenums[0].position);
  expect(
    Math.hypot(
      after.plenums[0].position.x - after.airTerminals[0].position.x,
      after.plenums[0].position.y - after.airTerminals[0].position.y,
    ),
  ).toBeCloseTo(Math.hypot(offset.x, offset.y), 2);
});

test("l'EDSC-C si seleziona dalla pianta anche se il plenum ha la stessa impronta", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles(
    "tests/fixtures/edsc-plenum.hvacproj",
  );
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  // Il plenum della bocchetta ha la stessa impronta della faccia dell'EDSC-C,
  // e la copriva: la bocchetta non si poteva più scegliere dalla pianta.
  const fixture = JSON.parse(
    readFileSync("tests/fixtures/edsc-plenum.hvacproj", "utf8"),
  );
  const terminalId = fixture.airTerminals[0].id as string;
  const plenumId = (
    fixture.plenums as { id: string; attachmentId: string }[]
  ).find((item) => item.attachmentId === terminalId)!.id;
  const terminal = plan.locator(`[data-device-id="${terminalId}"]`);
  const plenum = plan.locator(`[data-device-id="${plenumId}"]`);
  await expect(terminal).toHaveCount(1);
  await expect(plenum).toHaveCount(1);
  // Il plenum si disegna sotto la bocchetta: è il corpo che in opera sta sopra il pannello.
  expect(
    await plan.evaluate(
      (node, ids) => {
        const body = node.querySelector(`[data-device-id="${ids.plenum}"]`)!;
        const face = node.querySelector(`[data-device-id="${ids.terminal}"]`)!;
        return !!(
          body.compareDocumentPosition(face) & Node.DOCUMENT_POSITION_FOLLOWING
        );
      },
      { terminal: terminalId, plenum: plenumId },
    ),
  ).toBe(true);
  // Cliccando la faccia si modifica la bocchetta.
  const box = (await terminal.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, {
    clickCount: 2,
  });
  await expect(terminal.locator("circle, rect").first()).toHaveClass(/scelto/);
  await expect(
    page.getByRole("dialog", { name: "Configura bocchetta", exact: true }),
  ).toBeVisible();
  // Il plenum resta raggiungibile: la scheda della bocchetta lo apre.
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Apri il plenum PL\d/).first()).toBeAttached();
});
