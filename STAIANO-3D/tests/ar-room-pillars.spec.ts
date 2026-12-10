import { expect, test } from "./browser-test";
import { openDisclosure } from "./ui-helpers";
import { mkdir, readFile } from "node:fs/promises";

type Pt = { x: number; y: number };
type FixtureRoom = { name: string; floorId: string; polygon: Pt[] };

test("export stanza 1:1: solo i pilastri della stanza, trave a cavallo inclusa", async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 950 });

  // Fixture senza pilastri: ne iniettiamo tre prima del load.
  const fixture = JSON.parse(
    await readFile("tests/fixtures/realistic-home.hvacproj", "utf8"),
  ) as {
    rooms: FixtureRoom[];
    floors: { id: string }[];
    pillars?: unknown[];
  };
  const byName = (name: string) =>
    fixture.rooms.find((r) => r.name === name)!;
  const centroid = (pts: Pt[]) => ({
    x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
    y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
  });
  const camera = byName("Camera");
  const soggiorno = byName("Soggiorno");
  const floorId = camera.floorId;
  const cameraC = centroid(camera.polygon);
  const soggiornoC = centroid(soggiorno.polygon);
  // Trave a cavallo del muro Camera/Soggiorno: centro sul filo tra i due poligoni.
  const gapX =
    (Math.max(...soggiorno.polygon.map((p) => p.x)) +
      Math.min(...camera.polygon.map((p) => p.x))) /
    2;

  const drywallInCamera = "pilastro-camera-ar";
  const drywallInSoggiorno = "pilastro-soggiorno-ar";
  const beamStraddle = "trave-cavallo-ar";
  const basePillar = {
    floorId,
    rotation: 0,
    locked: false,
  };
  fixture.pillars = [
    {
      ...basePillar,
      id: drywallInCamera,
      kind: "drywall",
      position: cameraC,
      widthMm: 400,
      depthMm: 400,
      heightMm: 2700,
    },
    {
      ...basePillar,
      id: drywallInSoggiorno,
      kind: "drywall",
      position: soggiornoC,
      widthMm: 400,
      depthMm: 400,
      heightMm: 2700,
    },
    {
      ...basePillar,
      id: beamStraddle,
      kind: "beam",
      position: { x: gapX, y: cameraC.y },
      widthMm: 1000,
      depthMm: 400,
      heightMm: 300,
    },
  ];

  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "realistic-home-pilastri.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
  await page.getByRole("button", { name: /^Camera\b/ }).click();
  await openDisclosure(page, "File");
  await page
    .getByRole("button", { name: "Realtà aumentata", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Realtà aumentata" });
  await dialog.getByRole("button", { name: /Stanza in scala 1:1/ }).click();
  const switcher = dialog.getByLabel("Stanza da mostrare");
  await expect(switcher.locator("option:checked")).toHaveText("Camera");
  await dialog
    .getByRole("button", { name: "Crea QR per la stanza 1:1" })
    .click();
  await expect(page.getByAltText("QR code del link AR")).toBeVisible({
    timeout: 60000,
  });
  const link = new URL(await page.getByLabel("Link AR").inputValue());
  const base = `http://127.0.0.1:${link.port}${link.pathname}`;

  const glb = Buffer.from(
    await (await request.get(`${base}/m/0/0.glb`)).body(),
  );
  expect(glb.toString("latin1", 0, 4)).toBe("glTF");
  const json = JSON.parse(
    glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)),
  ) as { nodes: { name?: string }[] };
  const names = json.nodes.map((node) => node.name ?? "");
  expect(names).toContain(`Finto pilastro ${drywallInCamera}`);
  expect(names).toContain(`Trave ${beamStraddle}`);
  expect(names.some((n) => n.includes(drywallInSoggiorno))).toBe(false);

  // Screenshot visivo: pagina AR della stanza con i soli pilastri legittimi.
  const arPage = await page.context().newPage();
  await arPage.goto(base);
  await expect(arPage.locator("#title")).toHaveText("Camera");
  await arPage.evaluate(async () => {
    const mv = document.getElementById("mv") as HTMLElement & {
      loaded: boolean;
    };
    if (!mv.loaded)
      await new Promise<void>((done) =>
        mv.addEventListener("load", () => done(), { once: true }),
      );
  });
  await arPage.waitForTimeout(1500);
  await mkdir("tmp/preview", { recursive: true });
  await arPage.screenshot({ path: "tmp/preview/ar-pilastri.png" });
  await arPage.screenshot({ path: testInfo.outputPath("ar-pilastri.png") });
  await arPage.close();
});
