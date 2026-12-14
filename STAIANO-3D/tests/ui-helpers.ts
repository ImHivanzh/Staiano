import { execFileSync } from "node:child_process";
import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { projectSchema } from "../src/schemas/project";

// Due EGA6 1000×300 a parete alta sul lato sud: fixture della cassa da bocchetta
// (matita-da-bocchetta.spec.ts, ducted-plan-flow.spec.ts).
export function ega6WallProject() {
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
    import { guidedProjectFixture } from './tests/guided-fixture.ts';
    import { placeMachineOnPlan } from './src/domain/ducted/graphic-installation.ts';
    import { airTerminalCatalog } from './src/domain/catalogs/air-terminals.ts';
    import { addOperatorTerminal } from './src/domain/air-terminals/operator.ts';
    import { movePlacedDevice } from './src/domain/geometry/move-device.ts';
    let p = guidedProjectFixture();
    p = { ...p, rooms: p.rooms.map((room) => ({ ...room, heightM: 3.5, ceilingHeightM: 2.5 })) };
    p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 2, y: 2 });
    const variant = airTerminalCatalog.families
      .find((f) => f.familyCode === "EGA6")
      .variants.find((v) => v.widthMm === 1000 && v.heightMm === 300);
    if (!variant) throw new Error("EGA6 1000x300 non trovato");
    const operatingPointIndex = variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "return"),
    );
    for (const x of [2.5, 5.5]) {
      p = addOperatorTerminal(p, {
        familyCode: "EGA6",
        variantId: variant.id,
        operatingPointIndex,
        roomId: p.rooms[0].id,
        systemId: p.hvacSystems[0].id,
        use: "return",
        mounting: "wall",
        wallLevel: "high",
        lengthMm: 1000,
      });
      const id = p.airTerminals.at(-1).id;
      p = movePlacedDevice(p, id, { x, y: 0.2 }, {
        enabled: true, grid: false, stepM: 0.1, toleranceM: 0.12,
        orthogonal: false, angle45: false, parallel: false,
      });
    }
    process.stdout.write(JSON.stringify(p) + String.fromCharCode(10));
  `,
        ],
        { encoding: "utf8" },
      ),
    ),
  );
}

export function terminalLengthButton(
  scope: Page | Locator,
  length: number,
  module = 1,
) {
  return scope
    .getByRole("group", {
      name:
        module === 1
          ? /^Lunghezza (singola bocchetta|modulo 1)$/
          : `Lunghezza modulo ${module}`,
      exact: true,
    })
    .getByRole("button", { name: `${length} mm`, exact: true });
}
export async function pickTerminalLength(
  scope: Page | Locator,
  length: number,
  module = 1,
) {
  const moduleButton = scope.getByRole("button", {
    name: `Seleziona modulo ${module}`,
    exact: true,
  });
  if (await moduleButton.count()) await moduleButton.click();
  await terminalLengthButton(scope, length, module).click();
}

export async function pickPlanPoint(scope: Locator, x: number, y: number) {
  const svg = scope.getByTestId("editor-2d");
  const position = await svg.evaluate(
    (node, point) => {
      const at = new DOMPoint(point.x, point.y).matrixTransform(
        (node as SVGSVGElement).getScreenCTM()!,
      );
      const bounds = node.getBoundingClientRect();
      return { x: at.x - bounds.left, y: at.y - bounds.top };
    },
    { x, y },
  );
  await svg.click({ position });
}

/**
 * Sceglie marca, tubi, modello e (se serve) taglia nel pannello ventilconvettori.
 * Dopo la scelta del modello la taglia consigliata è già selezionata; quando
 * nessuna taglia copre il fabbisogno si sceglie esplicitamente la prima.
 */
export async function chooseFanCoilModel(
  scope: Page | Locator,
  options: {
    manufacturer?: string;
    pipes?: "2" | "4";
    model?: string;
    taglia?: string;
  } = {},
) {
  await scope
    .getByRole("button", {
      name: options.manufacturer ?? "Aermec",
      exact: true,
    })
    .click();
  const pipes = options.pipes ?? options.taglia?.match(/-(2|4)t$/)?.[1] ?? "2";
  // 2 tubi è di serie: gli altri circuiti si aprono dal pannello.
  const pipesButton = scope.getByRole("button", {
    name: `${pipes} tubi`,
    exact: true,
  });
  if (!(await pipesButton.count()))
    await scope.getByRole("button", { name: /^Mostra anche .* tubi$/ }).click();
  await pipesButton.click();
  const models = scope.getByRole("group", { name: "Modello" });
  const model = models.getByText(options.model ?? "FCZ", { exact: true });
  // Aermec: con 2 tubi restano di serie FCZ P e FCZ PO, le altre famiglie si aprono.
  if (!(await model.count()))
    await scope.getByRole("button", { name: /^Mostra anche [A-Z]/ }).click();
  await model.click();
  const taglia = scope.getByRole("group", { name: "Taglia" });
  const pending = scope.getByTestId("fan-coil-size-pending");
  // Canalizzato (FCZ): la taglia si sceglie dopo il collegamento, nessun gruppo da cliccare.
  await taglia.or(pending).first().waitFor();
  if (await pending.count()) {
    if (options.taglia)
      throw new Error(
        `${options.model ?? "FCZ"}: taglia scelta solo dopo il collegamento`,
      );
    return;
  }
  if (options.taglia) {
    await taglia.locator(`[data-product-id="${options.taglia}"]`).click();
    return;
  }
  if (!(await taglia.locator('[aria-pressed="true"]').count()))
    await taglia.getByRole("button").first().click();
}

export async function addPlanTerminal(
  page: Page,
  x: number,
  y: number,
  code: string,
  lengths: number[] = [],
  use: "supply" | "return" = "supply",
  machineIndex = 0,
) {
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Bocchetta", exact: true }).click();
  await pickPlanPoint(plan, x, y);
  await plan.getByRole("button", { name: "Collega", exact: true }).click();
  await plan.getByTestId("draft-terminal").last().click();
  await plan
    .getByRole("button", { name: /^Macchina UI/ })
    .nth(machineIndex)
    .locator("rect")
    .first()
    .click();
  await page.keyboard.press("Escape");
  await plan.getByTestId("draft-terminal").last().dblclick();
  await configurePlanTerminal(page, code, lengths, use);
  return plan;
}

/** Completa la bozza nel popup già aperto. */
export async function configurePlanTerminal(
  page: Page,
  code: string,
  lengths: number[] = [],
  use: "supply" | "return" = "supply",
) {
  const popup = page.getByRole("dialog", {
    name: "Scegli bocchetta sul punto",
  });
  // Le bozze nascono mandata: la ripresa si imposta qui, nella scheda.
  if (use === "return")
    await popup
      .getByRole("group", { name: "Funzione delle bocchette" })
      .getByRole("button", { name: "Ripresa", exact: true })
      .click();
  await chooseTerminalModel(popup, code);
  const ceiling = popup
    .getByRole("group", { name: "Montaggio terminale" })
    .getByRole("button", { name: "Soffitto", exact: true });
  if (await ceiling.count()) await ceiling.click();
  if (lengths.length) {
    await pickTerminalLength(popup, lengths[0]);
    for (let index = 1; index < lengths.length; index++) {
      await popup
        .getByRole("button", { name: "Aggiungi modulo nello stesso punto" })
        .click();
      await pickTerminalLength(popup, lengths[index], index + 1);
    }
  }
  const colors = popup.getByRole("group", {
    name: "Colore scelto",
    exact: true,
  });
  if (await colors.count()) await colors.getByRole("button").first().click();
  else await popup.getByLabel("Colore scelto", { exact: true }).fill("RAL9016");
  await popup
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true })
    .click();
  await expect(popup).toHaveCount(0);
}

/** Supera il riepilogo dei controlli pre-esportazione quando compare. */
export async function proceedPastExportChecks(
  page: Page,
  timeout = 2000,
): Promise<boolean> {
  const gate = page.getByTestId("controlli-esportazione");
  try {
    await gate.waitFor({ state: "visible", timeout });
  } catch {
    return false;
  }
  await gate.getByRole("button", { name: /^Esporta( comunque)?$/ }).click();
  return true;
}

/** Exercise the real disclosure control; do not force hidden inputs visible. */
export async function openDisclosure(scope: Page | Locator, name: string) {
  const summary = scope
    .locator(`summary[aria-label=${JSON.stringify(name)}]`)
    .or(scope.locator("summary").filter({ hasText: name }))
    .first();
  const open = await summary.evaluate(
    (node) => (node.parentElement as HTMLDetailsElement).open,
  );
  if (!open) await summary.click();
}

export async function openInspector(
  page: Page,
  name:
    | "Modifica stanza"
    | "Configura impianto"
    | "Posizione"
    | "Dettagli tecnici"
    | "Colori e finiture",
) {
  await openDisclosure(page.locator(".proprieta"), name);
  if (name === "Configura impianto")
    await page
      .locator(".proprieta")
      .getByRole("button", {
        name: /^(?:Vista |Configura impianto$)/,
        exact: true,
      })
      .click();
  if (name === "Configura impianto") {
    const current = page
      .getByRole("dialog", { name: /^(?:Vista |Configura impianto$)/ })
      .getByLabel("Impianto corrente");
    if ((await current.inputValue()) === "") {
      await page
        .getByRole("button", { name: "Nuovo impianto", exact: true })
        .click();
      await page
        .getByRole("dialog", { name: "Nuovo impianto", exact: true })
        .getByRole("button", { name: "Crea impianto e apri vista" })
        .click();
    }
    const traditional = page
      .getByRole("dialog", { name: /^(?:Vista |Configura impianto$)/ })
      .locator("summary")
      .filter({ hasText: "Configurazione da modulo e dettagli tecnici" })
      .first();
    if (await traditional.isVisible())
      await openDisclosure(
        page.getByRole("dialog", { name: /^(?:Vista |Configura impianto$)/ }),
        "Configurazione da modulo e dettagli tecnici",
      );
  }
}

export async function openAppearance(page: Page) {
  await openDisclosure(page.getByTestId("viewer-3d"), "Aspetto");
}

export async function chooseTerminalModel(scope: Page | Locator, code: string) {
  const traditional = scope
    .locator("summary")
    .filter({ hasText: "Configurazione da modulo e dettagli tecnici" })
    .first();
  if (await traditional.isVisible())
    await openDisclosure(scope, "Configurazione da modulo e dettagli tecnici");
  const another = scope.getByRole("button", {
    name: "Aggiungi un’altra bocchetta",
    exact: true,
  });
  const change = scope.getByRole("button", {
    name: "Cambia modello bocchetta",
    exact: true,
  });
  if (await another.isVisible()) await another.click();
  else if (await change.isVisible()) await change.click();
  const model = scope.getByRole("button", {
    name: `Scegli ${code}`,
    exact: true,
  });
  if (!(await model.first().isVisible()))
    await openDisclosure(scope, "Tutti i modelli Ecoclima");
  await model.first().click();
}

export async function dragPlanDevice(
  page: Page,
  scope: Locator,
  device: Locator,
  x: number,
  y: number,
  duringDrag?: () => Promise<void>,
) {
  const start = await device.locator("rect").first().boundingBox();
  if (!start) throw new Error("Device is not visible");
  const end = await scope.getByTestId("editor-2d").evaluate(
    (node, point) => {
      const at = new DOMPoint(point.x, point.y).matrixTransform(
        (node as SVGSVGElement).getScreenCTM()!,
      );
      return { x: at.x, y: at.y };
    },
    { x, y },
  );
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 12 });
  await duringDrag?.();
  await page.mouse.up();
}
