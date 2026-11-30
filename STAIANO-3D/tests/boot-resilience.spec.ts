import { test, expect } from "./browser-test";

// L'archivio locale appeso non deve lasciare la pagina senza via d'uscita:
// dopo 15 s compare "Riprova" e, se la risposta arriva più tardi, l'app si apre
// comunque da sola.
test("una sessione che non risponde mostra Riprova e si riprende", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.route("**/api/auth/session", () => {});
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Riprova" })).toBeVisible({
    timeout: 40_000,
  });
  await page.unroute("**/api/auth/session");
  await page.getByRole("button", { name: "Riprova" }).click();
  await expect(
    page.getByRole("heading", { name: /Da misure reali/ }),
  ).toBeVisible({ timeout: 40_000 });
});

test("un archivio lento si apre da solo quando risponde", async ({ page }) => {
  test.setTimeout(150_000);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/auth/session", async (route) => {
    await gate;
    // In sviluppo StrictMode può annullare la prima richiesta: continuarla
    // quando il browser l'ha già scartata non deve far fallire il test.
    await route.continue().catch(() => {});
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Riprova" })).toBeVisible({
    timeout: 40_000,
  });
  release();
  await expect(
    page.getByRole("heading", { name: /Da misure reali/ }),
  ).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("button", { name: "Riprova" })).toBeHidden();
});
