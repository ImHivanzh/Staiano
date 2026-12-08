import { expect, test } from "./browser-test";

test("Iside aggiornata: modello, maiolica e fiamma restano utilizzabili", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Cataloghi tecnici", exact: true })
    .click();
  await page.getByRole("tab", { name: "Riscaldamento" }).click();
  const catalog = page.getByRole("region", {
    name: "Catalogo stufe",
    exact: true,
  });
  await catalog.getByRole("button", { name: /^La Nordica Extraflame/ }).click();
  await catalog.getByRole("button", { name: /^Pellet · Idro/ }).click();
  await catalog.getByLabel("Cerca modello").fill("ISIDE IDRO");
  await catalog.getByRole("button", { name: /^ISIDE IDRO 5\.0\.16/ }).click();
  const canvas = catalog.getByTestId("model-preview").locator("canvas");
  await expect(canvas).toHaveAttribute(
    "data-model",
    "/models/stoves/nordica-iside-idro-5016-bianco.glb",
  );
  await catalog
    .getByRole("button", { name: "Accendi fiamma", exact: true })
    .click();
  await expect(
    catalog.getByRole("button", { name: "Spegni fiamma", exact: true }),
  ).toBeVisible();
  await catalog
    .getByRole("group", { name: "Finitura del produttore", exact: true })
    .getByRole("button", { name: "Pergamena", exact: true })
    .click();
  await expect(canvas).toHaveAttribute(
    "data-model",
    "/models/stoves/nordica-iside-idro-5016-pergamena.glb",
  );
  // Bounds animates the camera after the replacement model mounts.
  await page.waitForTimeout(1200);
  await canvas.screenshot({
    path: "output/verifiche-realismo/iside-browser-fiamma.png",
  });
});

test("catalogo stufe: marchio, tecnologia, modello, foto e finiture ufficiali", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Cataloghi tecnici", exact: true })
    .click();
  await page.getByRole("tab", { name: "Riscaldamento" }).click();
  const catalog = page.getByRole("region", {
    name: "Catalogo stufe",
    exact: true,
  });
  await expect(catalog).toContainText("111 modelli");
  await catalog.getByRole("button", { name: /^La Nordica Extraflame/ }).click();
  await catalog.getByRole("button", { name: /^Pellet · Ventilata/ }).click();
  await catalog.getByLabel("Cerca modello").fill("KETTY");
  await catalog.getByRole("button", { name: /^KETTY 5\.0/ }).click();
  await catalog.getByRole("button", { name: "Mostra fotografia" }).click();
  const photo = catalog.getByRole("img", {
    name: "La Nordica Extraflame KETTY 5.0",
    exact: true,
  });
  await expect(photo).toBeVisible();
  await expect(photo).toHaveJSProperty("naturalWidth", 640);
  await expect(
    catalog.getByRole("region", { name: "Dati tecnici verificati" }),
  ).toBeVisible();
  await expect(
    catalog.getByText("Ingombro nominale (L × H × P)", { exact: true }),
  ).toBeVisible();
  await expect(
    catalog.getByText("456 × 884 × 479 mm", { exact: true }),
  ).toBeVisible();
  await expect(
    catalog.getByText("Potenza nominale", { exact: true }),
  ).toBeVisible();
  const finishes = catalog.getByRole("group", {
    name: "Finitura del produttore",
    exact: true,
  });
  await finishes.getByRole("button", { name: "Nero", exact: true }).click();
  await expect(
    finishes.getByRole("button", { name: "Nero", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(catalog.getByRole("status")).toContainText(
    "Finitura scelta: Nero",
  );
  await expect(
    catalog.getByRole("link", { name: /Scheda ufficiale/ }),
  ).toHaveAttribute(
    "href",
    "https://www.lanordica-extraflame.com/it/pellet/stufe-pellet/ketty-50",
  );
});

test("vista cliente: nessun catalogo stufe, solo il progetto", async ({
  page,
}) => {
  await page.goto("/cliente");
  await expect(
    page.getByRole("button", { name: "Catalogo stufe", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Apri “Vista cliente” dal configuratore.", { exact: false }),
  ).toBeVisible();
  // La testata resta quella di prima: logo, titolo e schermo intero.
  await expect(
    page.getByRole("button", { name: "Schermo intero", exact: true }),
  ).toBeVisible();
});

test("stufa: finitura dal vivo, fiamma e link AR da 30 minuti", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Cataloghi tecnici", exact: true })
    .click();
  await page.getByRole("tab", { name: "Riscaldamento" }).click();
  const catalog = page.getByRole("region", {
    name: "Catalogo stufe",
    exact: true,
  });
  await catalog.getByRole("button", { name: /^La Nordica Extraflame/ }).click();
  await catalog.getByRole("button", { name: /^Pellet · Ventilata/ }).click();
  await catalog.getByLabel("Cerca modello").fill("KETTY");
  await catalog.getByRole("button", { name: /^KETTY 5\.0/ }).click();
  const canvas = catalog.locator("canvas");
  await expect(canvas).toHaveAttribute(
    "data-model",
    /nordica-ketty-50-bianco\.glb$/,
  );
  await catalog.getByRole("button", { name: "Nero", exact: true }).click();
  await expect(canvas).toHaveAttribute(
    "data-model",
    /nordica-ketty-50-nero\.glb$/,
  );
  await catalog.getByRole("button", { name: "Accendi fiamma" }).click();
  await expect(
    catalog.getByRole("button", { name: "Spegni fiamma" }),
  ).toHaveAttribute("aria-pressed", "true");

  await catalog
    .getByRole("button", { name: "Realtà aumentata su iPad/telefono" })
    .click();
  await expect(
    catalog.getByRole("img", { name: "QR code del link AR" }),
  ).toBeVisible();
  const link = await catalog.getByLabel("Link AR").inputValue();
  expect(link).toMatch(/^http:\/\/[\d.]+:\d+\/ar\/[\w-]{32}$/);
  // Il tablet non ha sessione: il ponte risponde con il solo token.
  const local = link.replace(/\/\/[\d.]+:/, "//127.0.0.1:");
  const bridge = await page.context().browser()!.newContext();
  const tablet = await bridge.newPage();
  await tablet.goto(local);
  await expect(tablet.locator("model-viewer")).toHaveAttribute(
    "src",
    /\/m\/0\/0\.glb$/,
  );
  await expect(tablet.getByRole("button", { name: "Nero" })).toBeVisible();
  await tablet.getByRole("button", { name: "Nero" }).click();
  await expect(tablet.locator("model-viewer")).toHaveAttribute(
    "src",
    /\/m\/0\/2\.glb$/,
  );
  // Il computer cambia variante sul link aperto: il tablet si aggiorna senza nuovo QR.
  const shown = catalog.getByRole("group", { name: "Variante mostrata" });
  const linkValue = await catalog.getByLabel("Link AR").inputValue();
  await shown.getByRole("button", { name: "Nero", exact: true }).click();
  await expect(tablet.locator("model-viewer")).toHaveAttribute(
    "src",
    /\/m\/0\/2\.glb\?v=2$/,
    { timeout: 12000 },
  );
  expect(await catalog.getByLabel("Link AR").inputValue()).toBe(linkValue);
  await bridge.close();
});
