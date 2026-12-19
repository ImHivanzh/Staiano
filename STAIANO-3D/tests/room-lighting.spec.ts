import { execFileSync } from "node:child_process";
import { test, expect } from "./browser-test";
import { openInspector } from "./ui-helpers";

test.use({ expectedHttpError: { status: 404, path: "/api/projects?id=" } });

test("illuminazione: apparecchio di catalogo, mappa isolux nel pannello e in 3D, persistenza", async ({
  page,
}) => {
  test.setTimeout(120000);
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
    const p=createProject(); console.log(JSON.stringify(addRectangle(p,p.floors[0].id,{width:5,length:4,height:2.7,name:'Soggiorno'})));
  `,
      ],
      { encoding: "utf8" },
    ),
  );
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "luci.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const openRoomPanel = async () => {
    await page.getByRole("button", { name: /Soggiorno/ }).click();
    const show = page.getByRole("button", {
      name: "Mostra proprietà",
      exact: true,
    });
    if ((await show.getAttribute("aria-expanded")) !== "true")
      await show.click();
    await openInspector(page, "Modifica stanza");
  };
  await openRoomPanel();
  await expect(
    page.getByLabel("Illuminamento medio richiesto (lx)"),
  ).toHaveValue("150");
  // FANEU00027516 = INC-SINKRO-5X2, 1425 lm, 10 W, 45° (catalogo p. 90).
  await page
    .getByLabel("Apparecchio", { exact: true })
    .selectOption("FANEU00027516");
  await expect(page.getByLabel("Flusso per apparecchio (lm)")).toHaveValue(
    "1425",
  );
  await expect(
    page.getByText(/catalogo Intec Indoor 2026, p\. 90/),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Proponi disposizione", exact: true })
    .click();
  const posed = page.getByText(/Posati \d+ apparecchi/);
  await expect(posed).toBeVisible();
  await expect(page.getByTestId("isolux-map")).toContainText("uniformità");
  await page.getByTestId("isolux-map").scrollIntoViewIfNeeded();
  await page.screenshot({ path: "tmp/preview/illuminazione-pannello.png" });
  await page.reload();
  await openRoomPanel();
  await expect(page.getByText(/Posati \d+ apparecchi/)).toBeVisible();
  await expect(page.getByLabel("Apparecchio", { exact: true })).toHaveValue(
    "FANEU00027516",
  );
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await page.getByText("Alto", { exact: true }).click();
  await page.getByText("Vista 3D", { exact: true }).click();
  await page.getByRole("button", { name: "Mappa luce" }).click();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: "tmp/preview/illuminazione-3d-mappa.png" });
});
