import { test, expect } from "./browser-test";
import { openDisclosure } from "./ui-helpers";

test.use({ expectedHttpError: { status: 404, path: "/api/projects?id=" } });

test("posizione per progetto, import e visualizzazione 3D del contesto", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const latitude = 41.9;
  const longitude = 12.5;
  const query = {
    latitude: String(latitude),
    longitude: String(longitude),
    radius: "150",
  };
  await page.route("**/api/site-buildings?*", async (route) => {
    expect(
      Object.fromEntries(new URL(route.request().url()).searchParams),
    ).toEqual(query);
    await route.fulfill({
      json: {
        latitude,
        longitude,
        radiusM: 150,
        items: [
          {
            id: "way/123",
            footprint: [
              { east: -9, north: -6 },
              { east: -4, north: -6 },
              { east: -4, north: -10 },
              { east: -9, north: -10 },
            ],
            heightM: 6,
            heightSource: "estimated",
          },
          {
            id: "relation/124/0",
            footprint: [
              { east: 5, north: 8 },
              { east: 14, north: 8 },
              { east: 14, north: 1 },
              { east: 5, north: 1 },
            ],
            holes: [
              [
                { east: 7, north: 6 },
                { east: 12, north: 6 },
                { east: 12, north: 3 },
                { east: 7, north: 3 },
              ],
            ],
            heightM: 7,
            heightSource: "height",
          },
        ],
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
  const openSettings = async () => {
    await openDisclosure(page, "File");
    await page
      .getByRole("button", { name: "Impostazioni progetto e piani" })
      .click();
  };
  await openSettings();
  await page
    .getByRole("button", { name: "Imposta posizione e contesto" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Posizione e contesto" });
  await dialog
    .getByLabel("Coordinate o link")
    .fill(
      "https://www.openstreetmap.org/?mlat=41.9&mlon=12.5#map=19/41.9/12.5",
    );
  await dialog.getByRole("button", { name: "Usa punto" }).click();
  await expect(dialog.getByLabel("Latitudine (°)")).toHaveValue("41.9");
  await dialog.getByLabel("Nord geografico (°)").fill("25");
  await dialog.getByRole("button", { name: "Importa edifici" }).click();
  await expect(
    dialog.getByText("2 di 2 visibili", { exact: false }),
  ).toBeVisible();
  await dialog.getByLabel("Edificio da verificare").selectOption("way/123");
  await dialog.getByLabel("Altezza edificio (m)").fill("8.5");
  await dialog.getByRole("button", { name: "Salva edificio" }).click();
  await expect(dialog.getByText("Altezza inserita")).toBeVisible();
  await page.screenshot({ path: "tmp/preview/posizione-e-contesto.png" });
  await dialog.getByRole("button", { name: "Chiudi configurazione" }).click();
  await page.getByRole("button", { name: "Torna al progetto" }).click();
  await expect(page.getByText("Salvato", { exact: true })).toBeVisible();
  await page.reload();
  await openSettings();
  await page
    .getByRole("button", { name: "Modifica posizione e contesto" })
    .click();
  await expect(dialog.getByLabel("Nord geografico (°)")).toHaveValue("25");
  await dialog.getByLabel("Edificio da verificare").selectOption("way/123");
  await expect(dialog.getByLabel("Altezza edificio (m)")).toHaveValue("8.5");
  await dialog.getByRole("button", { name: "Chiudi configurazione" }).click();
  await page.getByRole("button", { name: "Torna al progetto" }).click();
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await page.getByText("Alto", { exact: true }).click();
  await openDisclosure(page, "Vista 3D");
  await expect(
    page.getByRole("button", { name: "Edifici circostanti" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Edifici circostanti" }).click();
  await expect(
    page.getByRole("button", { name: "Edifici circostanti" }),
  ).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Edifici circostanti" }).click();
  await page.getByRole("button", { name: "Inquadra contesto" }).click();
  await expect(
    page.getByRole("button", { name: "Inquadra casa" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await openDisclosure(page, "Aspetto");
  await page.getByRole("button", { name: "Sole geografico" }).click();
  await expect(
    page.getByRole("button", { name: "Sole geografico" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator("canvas").first()).toBeVisible();
  await expect(
    page.getByRole("img", { name: /Bussola geografica/ }),
  ).toBeVisible();
  await page.screenshot({ path: "tmp/preview/contesto-edifici-3d.png" });
});

test("importa le sagome da un file OpenStreetMap senza usare la rete", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const actualOsm = process.env.STAIANO_SITE_TEST_OSM;
  const fixture = `<?xml version="1.0"?>
  <osm version="0.6">
    <node id="1" lat="41.90006" lon="12.50009"/>
    <node id="2" lat="41.90006" lon="12.50021"/>
    <node id="3" lat="41.90015" lon="12.50021"/>
    <node id="4" lat="41.90015" lon="12.50009"/>
    <way id="5"><nd ref="1"/><nd ref="2"/><nd ref="3"/><nd ref="4"/><nd ref="1"/>
      <tag k="building" v="yes"/><tag k="height" v="9"/>
    </way>
  </osm>`;
  let onlineRequests = 0;
  await page.route("**/api/site-buildings?*", (route) => {
    onlineRequests++;
    return route.abort();
  });
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
  await openDisclosure(page, "File");
  await page
    .getByRole("button", { name: "Impostazioni progetto e piani" })
    .click();
  await page
    .getByRole("button", { name: "Imposta posizione e contesto" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Posizione e contesto" });
  await dialog.getByLabel("Latitudine (°)").fill("41.9");
  await dialog.getByLabel("Longitudine (°)").fill("12.5");
  await openDisclosure(dialog, "Importa da file OpenStreetMap");
  await dialog.getByLabel("File OpenStreetMap (.osm)").setInputFiles(
    actualOsm ?? {
      name: "edifici.osm",
      mimeType: "application/xml",
      buffer: Buffer.from(fixture),
    },
  );
  await dialog.getByRole("button", { name: "Importa file" }).click();
  await expect(
    dialog.getByText("Posizione ed edifici salvati.", { exact: false }),
  ).toBeVisible();
  expect(onlineRequests).toBe(0);
  if (!actualOsm) {
    await expect(
      dialog.getByText("1 di 1 visibili", { exact: false }),
    ).toBeVisible();
    await dialog.getByLabel("Edificio da verificare").selectOption("way/5");
    await expect(dialog.getByLabel("Altezza edificio (m)")).toHaveValue("9");
  } else {
    await expect(dialog.getByText(/[1-9]\d* di \d+ visibili/)).toBeVisible();
    await dialog.getByRole("button", { name: "Chiudi configurazione" }).click();
    await page.getByRole("button", { name: "Torna al progetto" }).click();
    await page.getByRole("button", { name: "3D", exact: true }).click();
    await page.getByText("Alto", { exact: true }).click();
    await openDisclosure(page, "Vista 3D");
    await page.getByRole("button", { name: "Inquadra contesto" }).click();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("img", { name: /Bussola geografica/ }),
    ).toBeVisible();
    await page.screenshot({ path: "tmp/preview/edifici-roma-3d.png" });
  }
});
