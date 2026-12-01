import { readFileSync } from "node:fs";
import { expect, test } from "./browser-test";

/**
 * Il ricalcolo dopo un rilascio dura pochi millisecondi: lo skeleton deve
 * restare visibile il tempo minimo e coprire anche il corpo dell'apparecchio.
 */
test("Muovi: skeleton su apparecchio e percorsi durante il ricalcolo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const project = JSON.parse(
    readFileSync("tests/fixtures/unconfigured-connections.json", "utf8"),
  );
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "skeleton.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Muovi (M)", exact: true }).click();
  const body = plan.getByTestId("draft-machine").locator("rect").first();
  const box = await body.boundingBox();
  if (!box) throw new Error("Macchina non visibile in pianta");
  await page.evaluate(() => {
    const seen = { piano: false, corpo: false, attesa: false, colore: false };
    (window as unknown as { __skeleton: typeof seen }).__skeleton = seen;
    let frames = 0;
    const loop = () => {
      const loading = document.querySelector(".pianta.ricalcolo-percorsi");
      if (loading) seen.piano = true;
      const device = loading?.querySelector(
        "[data-point-id] rect, [data-device-id] rect",
      );
      if (device) {
        seen.corpo = true;
        // Skeleton = segnaposto grigio applicato dal foglio, non il colore del corpo.
        if (getComputedStyle(device).fill === "rgb(231, 236, 239)")
          seen.colore = true;
      }
      if (document.querySelector(".attesa-operazione")) seen.attesa = true;
      if (++frames < 600) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    box.x + box.width / 2 + 60,
    box.y + box.height / 2 + 20,
    { steps: 10 },
  );
  await page.mouse.up();
  await page.waitForFunction(
    () => {
      const seen = (
        window as unknown as {
          __skeleton: {
            piano: boolean;
            corpo: boolean;
            attesa: boolean;
            colore: boolean;
          };
        }
      ).__skeleton;
      return seen.piano && seen.corpo && seen.attesa && seen.colore;
    },
    undefined,
    { timeout: 10_000 },
  );
  const seen = await page.evaluate(
    () =>
      (
        window as unknown as {
          __skeleton: {
            piano: boolean;
            corpo: boolean;
            attesa: boolean;
            colore: boolean;
          };
        }
      ).__skeleton,
  );
  expect(seen).toEqual({
    piano: true,
    corpo: true,
    attesa: true,
    colore: true,
  });
  // A skeleton finito la pianta torna normale e il progetto resta salvabile.
  await expect
    .poll(
      () =>
        page.evaluate(
          () => document.querySelectorAll(".pianta.ricalcolo-percorsi").length,
        ),
      { timeout: 5_000 },
    )
    .toBe(0);
  await expect(page.getByTestId("save-status")).toHaveText("Salvato");
});

test("Lo skeleton non trasforma il fronte della macchina in una freccia gigante", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  const project = JSON.parse(
    readFileSync("tests/fixtures/realistic-home.hvacproj", "utf8"),
  );
  await page.goto("/");
  await page.getByTestId("project-file").setInputFiles({
    name: "fronte.hvacproj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(project)),
  });
  const arrow = page
    .getByTestId("split-2d")
    .first()
    .locator('path[fill="#00aeef"]')
    .first();
  await expect(arrow).toBeVisible();
  const before = (await arrow.boundingBox())!;
  await arrow.evaluate((element) => {
    element.closest(".pianta")?.classList.add("ricalcolo-percorsi");
  });
  // Il segnaposto cambia solo il riempimento: aggiungere uno `stroke` darebbe
  // alla freccia piena lo spessore predefinito di una unità (un metro in pianta).
  await expect
    .poll(() => arrow.evaluate((element) => getComputedStyle(element).stroke))
    .toBe("none");
  const during = (await arrow.boundingBox())!;
  expect(Math.abs(during.width - before.width)).toBeLessThan(4);
  expect(Math.abs(during.height - before.height)).toBeLessThan(4);
  await arrow.evaluate((element) => {
    element.closest(".pianta")?.classList.remove("ricalcolo-percorsi");
  });
});
