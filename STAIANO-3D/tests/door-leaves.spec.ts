import { mkdirSync, readFileSync } from "node:fs";
import { expect, test } from "./browser-test";
import { openDisclosure } from "./ui-helpers";
import { Object3D, PerspectiveCamera, Vector3 } from "three";
import type { Page } from "@playwright/test";

// Su un dev server dedicato manca il progetto di ripristino (GET /api/projects?id=… 404):
// rumore ambientale di questa corsa, non un errore dell'app.
test.use({
  expectedHttpError: { status: 404, path: "/api/projects?id=" },
});

test("porte 3D con ante, livello Porte attivabile per vedere il vano vuoto", async ({
  page,
}, info) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/realistic-home.hvacproj");
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.getByTestId("viewer-3d").locator("canvas");
  await expect(canvas).toHaveAttribute("data-rendered", "true", {
    timeout: 30000,
  });
  await expect(canvas).not.toHaveAttribute("data-door-leaves", "0");
  await page.screenshot({ path: info.outputPath("porte-con-ante.png") });
  await openDisclosure(page, "Vista 3D");
  const layer = page.getByRole("button", { name: "Porte", exact: true });
  await expect(layer).toHaveAttribute("aria-pressed", "true");
  await layer.click();
  await expect(layer).toHaveAttribute("aria-pressed", "false");
  await expect(canvas).toHaveAttribute("data-door-leaves", "0");
  await page.screenshot({ path: info.outputPath("porte-vano-vuoto.png") });
  await layer.click();
  await expect(canvas).not.toHaveAttribute("data-door-leaves", "0");
});

/** Centro mondo dell'anta (a 60% dell'altezza) dalla fixture, come la costruisce DoorLeaf. */
function doorLeafCentres() {
  const fixture = JSON.parse(
    readFileSync("tests/fixtures/realistic-home.hvacproj", "utf8"),
  );
  const opening = fixture.openings.find(
    (o: { type: string }) => o.type === "door",
  );
  const wall = fixture.walls.find(
    (w: { id: string }) => w.id === opening.wallId,
  );
  const length = Math.hypot(
    wall.end.x - wall.start.x,
    wall.end.y - wall.start.y,
  );
  const left = Math.max(0, opening.offsetM);
  const right = Math.min(length, opening.offsetM + opening.widthM);
  const top = Math.min(
    fixture.projectSettings.defaultHeightM ?? 2.7,
    opening.heightM,
  );
  const rim = Math.min(0.05, (right - left) / 8, top / 8);
  const width = Math.max(0.2, right - left - rim * 2 - 0.01);
  const height = Math.max(0.5, top - rim - 0.01);
  const centreAt = (angle: number) => {
    const wallGroup = new Object3D();
    wallGroup.position.set(wall.start.x, 0, wall.start.y);
    wallGroup.rotation.set(
      0,
      -Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x),
      0,
    );
    const leafGroup = new Object3D();
    leafGroup.position.set(left + rim, 0, 0);
    leafGroup.rotation.set(0, angle, 0);
    const centre = new Object3D();
    centre.position.set(width / 2, height * 0.6, 0);
    wallGroup.add(leafGroup);
    leafGroup.add(centre);
    wallGroup.updateMatrixWorld(true);
    return centre.getWorldPosition(new Vector3());
  };
  return {
    id: opening.id as string,
    allIds: fixture.openings
      .filter((o: { type: string }) => o.type === "door")
      .map((o: { id: string }) => o.id)
      .sort(),
    open: centreAt(-1.22),
    closed: centreAt(0),
  };
}

async function projectPoint(
  page: Page,
  canvas: ReturnType<Page["locator"]>,
  target: Vector3,
) {
  const box = (await canvas.boundingBox())!;
  const camera = new PerspectiveCamera(
    Number(await canvas.getAttribute("data-camera-fov")),
    box.width / box.height,
    0.02,
    2000,
  );
  camera.position.fromArray(
    (await canvas.getAttribute("data-camera-position"))!
      .split(",")
      .map(Number),
  );
  camera.quaternion.fromArray(
    (await canvas.getAttribute("data-camera-quaternion"))!
      .split(",")
      .map(Number),
  );
  camera.updateMatrixWorld();
  const point = target.clone().project(camera);
  return {
    x: box.x + ((point.x + 1) * box.width) / 2,
    y: box.y + ((1 - point.y) * box.height) / 2,
    box,
  };
}

/**
 * Pan (tasto destro) finché il punto mondo è centrato, poi zoom a quota
 * fissa. Solo in preview. Pan/zoom partono da un'area vuota in basso a
 * destra del canvas: etichette e card DOM sopra la scena ruberebbero il
 * gesto iniziato sul punto esatto. Il pan converge (dx,dy → 0) e sposta
 * il target sul punto: lo zoom successivo lo tiene centrato.
 */
async function framePoint(
  page: Page,
  canvas: ReturnType<Page["locator"]>,
  target: Vector3,
) {
  const box = (await canvas.boundingBox())!;
  const gx = box.x + box.width - 120;
  const gy = box.y + box.height - 180;
  for (let i = 0; i < 8; i++) {
    const pt = await projectPoint(page, canvas, target);
    const dx = pt.x - (pt.box.x + pt.box.width / 2);
    const dy = pt.y - (pt.box.y + pt.box.height / 2);
    if (Math.abs(dx) < 5 && Math.abs(dy) < 5) break;
    await page.mouse.move(gx, gy);
    await page.mouse.down({ button: "right" });
    await page.mouse.move(gx - dx, gy - dy, { steps: 8 });
    await page.mouse.up({ button: "right" });
    await page.waitForTimeout(800);
  }
  await page.mouse.move(gx, gy);
  for (let s = 0; s < 12; s++) {
    await page.mouse.wheel(0, -700);
    await page.waitForTimeout(350);
  }
  // Il damping degli OrbitControls trascina ancora la camera: leggi le
  // coordinate solo a regime, altrimenti il click finisce sul muro accanto.
  await page.waitForTimeout(1500);
  return projectPoint(page, canvas, target);
}

/** Orbita iniziale verso sud-ovest: da lì l'anta (che sporge a ovest del tramezzo) è di fronte, non occlusa. */
async function orbitSouthWest(page: Page, canvas: ReturnType<Page["locator"]>) {
  const box = (await canvas.boundingBox())!;
  const start = { x: box.x + 320, y: box.y + 700 };
  for (let i = 0; i < 2; i++) {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x - 500, start.y, { steps: 20 });
    await page.mouse.up();
    await page.waitForTimeout(1800);
  }
}

test("F4: porte chiuse di default, click sull'anta la riapre/richiude (anteprima e render), reset all'uscita", async ({
  page,
}) => {
  test.setTimeout(300000);
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/realistic-home.hvacproj");
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
  await page.getByRole("button", { name: "3D", exact: true }).click();
  const canvas = page.getByTestId("viewer-3d").locator("canvas");
  await expect(canvas).toHaveAttribute("data-rendered", "true", {
    timeout: 30000,
  });
  await page.waitForTimeout(1500);
  const door = doorLeafCentres();
  const hud = page.locator('div[data-photo="on"]');
  // F4#1 anteprima: le porte partono CHIUSE di default (tutte); inquadra l'anta chiusa.
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Anteprima render");
  const closedIds = async () =>
    ((await canvas.getAttribute("data-closed-doors")) ?? "")
      .split(",")
      .filter(Boolean)
      .sort();
  await expect
    .poll(async () => await closedIds(), { timeout: 10000 })
    .toEqual(door.allIds);
  mkdirSync("tmp/preview/closure2", { recursive: true });
  await orbitSouthWest(page, canvas);
  const closedPoint = await framePoint(page, canvas, door.closed);
  await canvas.screenshot({
    path: "tmp/preview/closure2/doors-f4-closed.png",
  });

  // Drag-orbit partito dall'anta chiusa: niente toggle (guardia anti-drag), resta chiusa.
  // Verso sinistra: +90° porterebbe la camera a est del tramezzo, anta chiusa occlusa.
  await page.mouse.move(closedPoint.x, closedPoint.y);
  await page.mouse.down();
  await page.mouse.move(closedPoint.x - 90, closedPoint.y, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  await expect
    .poll(async () => await closedIds(), { timeout: 10000 })
    .toEqual(door.allIds);
  await framePoint(page, canvas, door.closed);

  // Click sull'anta chiusa: si riapre a 70° (le altre restano chiuse).
  const closedNow = await projectPoint(page, canvas, door.closed);
  await page.mouse.click(closedNow.x, closedNow.y);
  await expect
    .poll(async () => await closedIds(), { timeout: 10000 })
    .toEqual(door.allIds.filter((id: string) => id !== door.id));
  await page.waitForTimeout(800);
  await canvas.screenshot({
    path: "tmp/preview/closure2/doors-f4-open.png",
  });

  // Secondo click sull'anta aperta: si richiude nel telaio.
  const openNow = await projectPoint(page, canvas, door.open);
  await page.mouse.click(openNow.x, openNow.y);
  await expect
    .poll(async () => await closedIds(), { timeout: 10000 })
    .toEqual(door.allIds);

  // Vai al render: il click in render riapre/chiude senza chiudere la foto.
  await page.keyboard.press("F4");
  await expect(hud).toContainText(/Path tracing|campioni|denoise/, {
    timeout: 60000,
  });
  await page.waitForTimeout(1500);
  const closedInRender = await projectPoint(page, canvas, door.closed);
  await page.mouse.click(closedInRender.x, closedInRender.y);
  await expect
    .poll(async () => (await closedIds()).includes(door.id), {
      timeout: 10000,
    })
    .toBe(false);
  await expect(hud).toHaveCount(1);
  await page.waitForTimeout(1500);
  const openInRender = await projectPoint(page, canvas, door.open);
  await page.mouse.click(openInRender.x, openInRender.y);
  await expect
    .poll(async () => (await closedIds()).includes(door.id), {
      timeout: 10000,
    })
    .toBe(true);
  await expect(hud).toHaveCount(1);

  // Esc render→anteprima conserva lo stato impostato a mano (qui: chiusa);
  // Esc dall'anteprima esce e resetta; al rientro in F4 torna chiusa di default.
  await page.keyboard.press("Escape");
  await expect(hud).toContainText("Anteprima render");
  await expect
    .poll(async () => (await closedIds()).includes(door.id), {
      timeout: 10000,
    })
    .toBe(true);
  await page.keyboard.press("Escape");
  await expect(hud).toHaveCount(0, { timeout: 10000 });
  await expect(canvas).not.toHaveAttribute("data-closed-doors", /.+/);
  await page.keyboard.press("F4");
  await expect(hud).toContainText("Anteprima render");
  await expect
    .poll(async () => await closedIds(), { timeout: 10000 })
    .toEqual(door.allIds);
  await page.keyboard.press("Escape");
  await expect(hud).toHaveCount(0, { timeout: 10000 });
});
