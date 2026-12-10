import { expect, test } from "./browser-test";
import { openDisclosure } from "./ui-helpers";

test("la stanza selezionata si condivide in AR a grandezza reale", async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/realistic-home.hvacproj");
  await expect(page.locator(".nome-stanza")).toHaveCount(4);
  await page.getByRole("button", { name: /^Camera 17,52/ }).click();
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
  const linkInput = page.getByLabel("Link AR");
  const before = await linkInput.inputValue();
  const token = link.pathname.split("/").filter(Boolean).pop()!;
  const vrLink = page.getByRole("link", { name: "Apri in VR (Meta Quest)" });
  await expect(vrLink).toBeVisible();
  const vrHref = (await vrLink.getAttribute("href"))!;
  expect(vrHref).toContain(`/vr/${token}`);
  // Due QR distinti: AR (telefono/tablet) e VR (da puntare sul visore).
  const vrQr = page.getByRole("img", { name: "QR code VR" });
  await expect(vrQr).toBeVisible();
  const arQrSrc = await page
    .getByRole("img", { name: "QR code del link AR" })
    .getAttribute("src");
  const vrQrSrc = await vrQr.getAttribute("src");
  expect(vrQrSrc).toBeTruthy();
  expect(vrQrSrc).not.toBe(arQrSrc);
  expect((await vrQr.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(120);
  expect(await page.getByLabel("Link VR").inputValue()).toContain(
    `/vr/${token}`,
  );
  // Il telefono resta aperto sullo stesso link mentre il computer cambia stanza.
  const arPage = await page.context().newPage();
  await arPage.goto(base);
  await expect(arPage.locator("#title")).toHaveText("Camera");
  await expect(arPage.locator("#mv")).toHaveAttribute("src", /\/m\/0\/0\.glb$/);
  await switcher.selectOption({ label: "Cucina" });
  await expect(switcher.locator("option:checked")).toHaveText("Cucina", {
    timeout: 60000,
  });
  // Il telefono si aggiorna da solo, senza scansionare un nuovo QR.
  await expect(arPage.locator("#title")).toHaveText("Cucina", {
    timeout: 12000,
  });
  await expect(arPage.locator("#mv")).toHaveAttribute("src", /\?v=2$/);
  await switcher.selectOption({ label: "Studio" });
  await expect(switcher.locator("option:checked")).toHaveText("Studio", {
    timeout: 60000,
  });
  await expect(arPage.locator("#title")).toHaveText("Studio", {
    timeout: 12000,
  });
  await expect(arPage.locator("#mv")).toHaveAttribute("src", /\?v=3$/);
  expect(await linkInput.inputValue()).toBe(before);
  await dialog.getByRole("button", { name: "Chiudi realtà aumentata" }).click();
  await openDisclosure(page, "File");
  await page
    .getByRole("button", { name: "Realtà aumentata", exact: true })
    .click();
  await expect(
    dialog.getByLabel("Stanza da mostrare").locator("option:checked"),
  ).toHaveText("Studio");
  await expect(dialog.getByLabel("Link AR")).toHaveValue(before);
  await expect(
    dialog.getByRole("link", { name: "Apri in VR (Meta Quest)" }),
  ).toHaveAttribute("href", vrHref);
  const state = (await (await request.get(`${base}/state`)).json()) as {
    version: number;
    label: string;
    kind: string;
  };
  expect(state).toMatchObject({ label: "Studio", kind: "room" });
  expect(state.version).toBe(3);
  await page.screenshot({
    path: testInfo.outputPath("room-switch.png"),
    fullPage: true,
  });
  const html = await (await request.get(base)).text();
  expect(html).toContain('"kind":"room"');
  expect(html).toContain('"scalable":false');
  expect(html).toContain("Stanza a grandezza reale");
  const glb = Buffer.from(
    await (await request.get(`${base}/m/0/0.glb`)).body(),
  );
  expect(glb.toString("latin1", 0, 4)).toBe("glTF");
  // Misura vera letta dal visualizzatore: la stanza non è rimpicciolita a plastico.
  await arPage.goto(base);
  const size = await arPage.evaluate(async () => {
    const mv = document.getElementById("mv") as HTMLElement & {
      loaded: boolean;
      getDimensions(): { x: number; y: number; z: number };
    };
    if (!mv.loaded)
      await new Promise<void>((done) =>
        mv.addEventListener("load", () => done(), { once: true }),
      );
    return mv.getDimensions();
  });
  // Stanza di oltre 3 m per lato, altezza 2,7 m: metri veri, non un modello da tavolo.
  expect(size.x).toBeGreaterThan(3);
  expect(size.z).toBeGreaterThan(3);
  expect(size.y).toBeGreaterThan(2);
  const placed = await arPage.evaluate(() => {
    const mv = document.getElementById("mv") as HTMLElement & {
      getBoundingBoxCenter(): { x: number; y: number; z: number };
    };
    return {
      center: mv.getBoundingBoxCenter(),
      scale: mv.getAttribute("ar-scale"),
    };
  });
  // Origine in pianta al centro stanza (non al bbox, che include apparecchi sporgenti)
  // e pavimento a filo: il modello appoggia, non galleggia.
  expect(Math.abs(placed.center.y - size.y / 2)).toBeLessThan(0.1);
  expect(placed.scale).toBe("fixed");
  await arPage.waitForTimeout(1500);
  await arPage.screenshot({
    path: testInfo.outputPath("room-ar.png"),
    fullPage: true,
  });
  // La stessa stanza si apre anche in VR, dentro l'ambiente, alla misura vera.
  await arPage.goto(vrHref);
  await expect(arPage.getByRole("heading", { level: 1 })).toHaveText(
    "Studio in realtà virtuale",
  );
  await expect(arPage.getByText(/Stanza a grandezza reale/)).toBeVisible({
    timeout: 30000,
  });
  await expect(arPage.getByRole("button", { name: "Scala 1:1" })).toHaveCount(
    0,
  );
  await arPage.waitForTimeout(1500);
  await arPage.screenshot({
    path: testInfo.outputPath("room-vr.png"),
    fullPage: false,
  });
  await arPage.close();
});

test("la stanza scelta in planimetria non resta quella vecchia nella AR", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto("/");
  await page
    .getByTestId("project-file")
    .setInputFiles("tests/fixtures/realistic-home.hvacproj");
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
  await dialog.getByRole("button", { name: "Chiudi realtà aumentata" }).click();
  // Il dialogo resta montato: senza il fix la stanza resta congelata a Camera.
  await expect(page.getByRole("button", { name: /^Cucina\b/ })).toHaveCount(1);
  await page.getByRole("button", { name: /^Cucina\b/ }).click();
  await openDisclosure(page, "File");
  await page
    .getByRole("button", { name: "Realtà aumentata", exact: true })
    .click();
  const roomMode = dialog.getByRole("button", { name: /Stanza in scala 1:1/ });
  if ((await roomMode.getAttribute("aria-pressed")) !== "true")
    await roomMode.click();
  await expect(switcher.locator("option:checked")).toHaveText("Cucina");
});
