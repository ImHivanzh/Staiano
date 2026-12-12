import { execFileSync } from "node:child_process";
import { expect, test } from "./browser-test";
import { chooseFanCoilModel, openDisclosure } from "./ui-helpers";
import { exportPlenumFixture } from "./plenum-ui-fixture";
import type { Project } from "../src/schemas/project";

function fixture(
  mounting: "wall" | "ceiling",
  model: string,
  air = true,
): Project {
  return JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `
    import {createProject,addRectangle} from './src/domain/project.ts';
    import {applyFanCoil} from './src/domain/fan-coils/apply.ts';
    import {ensureFanCoilAirSystem} from './src/domain/fan-coils/air.ts';
    let p=createProject();p=addRectangle(p,p.floors[0].id,{width:8,length:6,height:2.7,name:'Sala'});
    p.rooms[0].ceilingHeightM=2.2;
    p=applyFanCoil(p,p.rooms[0].id,'${model}',{mounting:'${mounting}'});
    if(${air})p=ensureFanCoilAirSystem(p,p.fanCoils[0].id).project;
    console.log(JSON.stringify(p));
  `,
      ],
      { encoding: "utf8" },
    ),
  );
}

async function open(page: import("@playwright/test").Page, project: Project) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "swap.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await expect(plan.getByTestId("fan-coil-2d")).toHaveCount(1);
  return plan;
}

test("plenum sul ventilconvettore con distribuzione aria ma senza attacco dichiarato", async ({
  page,
}) => {
  const project = fixture("wall", "aermec-fcz100p");
  const plan = await open(page, project);
  await plan.getByRole("button", { name: "Plenum", exact: true }).click();
  await plan
    .getByTestId("fan-coil-2d")
    .locator("rect")
    .first()
    .click({ position: { x: 4, y: 4 } });
  await expect(plan.getByTestId("plenum-2d")).toHaveCount(1);
  await expect(page.getByText("Plenum creato e collegato alla macchina.")).toBeVisible();
  const saved = await exportPlenumFixture(page);
  expect(saved.plenums).toHaveLength(1);
});

for (const [mounting, small, big, label] of [
  ["wall", "aermec-fcz100p", "aermec-fcz900p", "FCZ900P"],
  ["ceiling", "aermec-fcz200po", "aermec-fcz900po", "FCZ900PO"],
] as const)
  test(`cambio a modello più grande (${mounting}) salva senza errore e aggiorna la portata`, async ({
    page,
  }) => {
    const project = fixture(mounting, small);
    const before = project.hvacSystems[0].airflowM3h;
    const plan = await open(page, project);
    await plan.getByTestId("fan-coil-2d").locator("rect").first().dblclick();
    const dialog = page.getByRole("dialog", {
      name: "Configura apparecchio",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("group", { name: "Taglia" }).getByRole("button", { name: new RegExp(`^${label} `) }).click();
    await dialog
      .locator("footer")
      .getByRole("button", { name: "Salva", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    const saved = await exportPlenumFixture(page);
    const unit = saved.fanCoils![0];
    expect(unit.id).toBe(project.fanCoils![0].id);
    expect(unit.productId).toBe(big);
    expect(saved.hvacSystems[0].airflowM3h).not.toBe(before);
  });

test("Backspace fuori dai campi non chiede di eliminare la stanza, Canc sì", async ({
  page,
}) => {
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
  await page.getByTestId("room-area").click();
  await page.keyboard.press("Backspace");
  expect(dialogs).toEqual([]);
  await openDisclosure(page, "Modifica stanza");
  const height = page.getByRole("spinbutton", {
    name: "Altezza stanza",
    exact: true,
  });
  await height.click();
  await page.keyboard.press("Backspace");
  await page.keyboard.type("2.9");
  await expect(height).toHaveValue("2.9");
  expect(dialogs).toEqual([]);
  await page.locator("body").click({ position: { x: 2, y: 2 } });
  await page.keyboard.press("Delete");
  await expect.poll(() => dialogs.length).toBe(1);
  expect(dialogs[0]).toContain("Eliminare la selezione");
});

test("cambio a un modello più profondo: la faccia posteriore resta a parete, il corpo cresce verso l'interno", async ({
  page,
}) => {
  const project = fixture("wall", "innova-airleaf-sl-200-2t", false);
  const old = project.fanCoils![0];
  const plan = await open(page, project);
  await plan.getByTestId("fan-coil-2d").locator("rect").first().dblclick();
  const dialog = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await chooseFanCoilModel(dialog, {
    manufacturer: "Aermec",
    pipes: "2",
    model: "FCZ",
    taglia: "aermec-fcz100",
  });
  await dialog
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  const unit = (await exportPlenumFixture(page)).fanCoils![0];
  expect(unit.id).toBe(old.id);
  expect(unit.productId).toBe("aermec-fcz100");
  expect(unit.wallId).toBe(old.wallId);
  const grown = (unit.depthMm - old.depthMm) / 1000;
  expect(
    Math.hypot(unit.position.x - old.position.x, unit.position.y - old.position.y),
  ).toBeCloseTo(grown / 2, 2);
});
