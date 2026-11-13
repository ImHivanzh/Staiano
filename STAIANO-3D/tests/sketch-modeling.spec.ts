import { execFileSync } from "node:child_process";
import { test, expect } from "./browser-test";
import { exportPlenumFixture } from "./plenum-ui-fixture";

test("modellazione libera: rettangolo, tira/spingi con misura digitata, annulla", async ({
  page,
}) => {
  const project = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `
    import {createProject,addRectangle} from './src/domain/project.ts';
    const p=createProject(); console.log(JSON.stringify(addRectangle(p,p.floors[0].id,{width:8,length:12,height:3,name:'Sala'})));
  `,
      ],
      { encoding: "utf8" },
    ),
  );
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "modello.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  // La modellazione vive solo nella vista ibrida: il 3D con sopra le quote e i codici della pianta.
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await expect(page.getByTestId("sketch-toggle")).toHaveCount(0);
  await page.getByRole("button", { name: "Ibrida", exact: true }).click();
  await expect(page.getByTestId("hybrid-view").locator("svg")).toHaveCount(0);
  await expect(page.getByTestId("plan-annotation-wall").first()).toBeVisible();
  await expect(page.locator("canvas").first()).toBeVisible();
  await page.waitForTimeout(2000);
  await page.waitForTimeout(1500);
  await expect(page.getByTestId("sketch-palette")).toBeVisible();

  const box = (await page.locator("canvas").first().boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx - 80, cy);
  await page.keyboard.press("r");
  await page.mouse.click(cx - 80, cy);
  // Con questa camera (diagonale) lo spostamento (+64, +72) px vale circa 4 x 2 m sul pavimento.
  await page.mouse.move(cx - 16, cy + 72);
  await page.mouse.click(cx - 16, cy + 72);

  await page.keyboard.press("p");
  await page.mouse.move(cx - 48, cy + 36);
  await page.mouse.click(cx - 48, cy + 36);
  await page.mouse.move(cx - 48, cy - 60);
  await page.keyboard.type("2,5");
  await expect(page.getByTestId("sketch-measure")).toHaveText("2,5");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("sketch-measure")).toHaveText("");
  await page.waitForTimeout(1500);

  const saved = await exportPlenumFixture(page);
  expect(saved.solids).toHaveLength(1);
  expect(saved.solids![0].heightM).toBeCloseTo(2.5);
  expect(saved.solids![0].baseZ).toBeCloseTo(0);

  // Fuori da un gesto Ctrl+Z è l'annulla del progetto: torna la faccia piana.
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(1500);
  const undone = await exportPlenumFixture(page);
  expect(undone.solids![0].heightM).toBe(0);
});
