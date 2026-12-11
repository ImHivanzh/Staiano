import { expect, test } from "./browser-test";

test("header comandi icon-only a 1440 e reset overflow in stampa", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  // >=1100px: Condivisione e Commenti sono solo icona, dentro il viewport.
  for (const selector of [".comando-condivisione", ".comando-commenti"]) {
    const box = await page.locator(selector).boundingBox();
    expect(box, `${selector} deve essere presente`).not.toBeNull();
    expect(box!.width).toBeLessThanOrEqual(40);
    expect(box!.x + box!.width).toBeLessThanOrEqual(1440);
  }
  const fileBox = await page
    .locator(".menu-progetto > summary")
    .first()
    .boundingBox();
  expect(fileBox, "il comando File deve essere presente").not.toBeNull();
  expect(fileBox!.x).toBeGreaterThanOrEqual(0);
  expect(fileBox!.x + fileBox!.width).toBeLessThanOrEqual(1440);

  // Stampa: il reset overflow del blocco @media print deve vincere.
  await page.emulateMedia({ media: "print" });
  const overflow = await page.evaluate(() => {
    const app = document.querySelector(".hvac-app");
    const content = document.querySelector(".contenuto-hvac");
    return {
      app: app ? getComputedStyle(app).overflowX : null,
      content: content ? getComputedStyle(content).overflowX : null,
      printMatches: matchMedia("print").matches,
    };
  });
  expect(overflow.printMatches).toBe(true);
  expect(overflow.app).toBe("visible");
  expect(overflow.content).toBe("visible");
  // Se una scheda catalogo/tabella e' montata, il suo overflow-x in
  // stampa deve essere visible nonostante overflow-x:auto a schermo.
  const catalogOverflow = await page.evaluate(() => {
    const el = document.querySelector(".tabella-scroll, .catalogo-scheda");
    return el ? getComputedStyle(el).overflowX : null;
  });
  if (catalogOverflow !== null) expect(catalogOverflow).toBe("visible");
  await page.emulateMedia({ media: "screen" });
});
