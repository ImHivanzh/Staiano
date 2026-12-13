import { expect, test } from "./browser-test";
import { pickPlanPoint } from "./ui-helpers";

for (const width of [1920, 1024]) {
  test(`radiator catalog exposes sorted verified Ardesia sizes at ${width}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width === 1920 ? 1080 : 768 });
    await page.goto("/");
    await page.getByRole("button", { name: "Disegna manualmente" }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Crea stanza", exact: true })
      .click();
    const plan = page.getByRole("region", {
      name: "Configurazione grafica canalizzato",
    });
    await plan.getByRole("button", { name: "Radiatore", exact: true }).click();
    await pickPlanPoint(plan, 2, 0.4);
    await plan.getByTestId("draft-radiator").dblclick();
    const popup = page.getByRole("dialog", {
      name: "Configura apparecchio",
      exact: true,
    });
    await expect(popup).toContainText("Sovratemperatura acqua/ambiente");
    await expect(popup).toContainText("(75 + 65) / 2 − 20 = 50 K");
    await popup.getByRole("button", { name: "Cordivari", exact: true }).click();
    await expect(
      popup.getByRole("button", { name: "Global", exact: true }),
    ).toBeVisible();
    await popup.getByRole("button", { name: "Ardesia", exact: true }).click();
    await popup.getByRole("button", { name: "2 colonne", exact: true }).click();
    await expect(
      popup.getByRole("button", { name: "3 colonne", exact: true }),
    ).toBeVisible();
    const sizes = popup.getByRole("button", { name: /^ALTEZZA/ });
    await expect(sizes).toHaveCount(27);
    const labels = await sizes.allTextContents();
    const heights = labels.map((label) =>
      Number(label.match(/ALTEZZA\s*(\d+)/)![1]),
    );
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(labels.every((label) => /INTERASSE\s*\d+/.test(label))).toBe(true);
    await sizes.first().click();
    await expect(sizes.first()).toHaveAttribute("aria-pressed", "true");
    await expect(sizes).toHaveCount(27);
    expect(
      await popup.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await popup.screenshot({
      path: info.outputPath(`radiator-buttons-${width}.png`),
    });
  });
}

test("multiple compatible solutions stay open; a single candidate applies only on Salva", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Radiatore", exact: true }).click();
  await pickPlanPoint(plan, 2, 0.4);
  await plan.getByTestId("draft-radiator").dblclick();
  const popup = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await popup.getByRole("button", { name: "Cordivari", exact: true }).click();
  await popup.getByRole("button", { name: "Ardesia", exact: true }).click();
  await popup.getByRole("button", { name: "2 colonne", exact: true }).click();
  // Più altezze compatibili: la scelta resta aperta e nulla viene applicato.
  await popup
    .getByRole("button", { name: "Trova radiatori compatibili" })
    .click();
  await expect(popup.locator(".soluzione-radiatore")).not.toHaveCount(0);
  await expect(popup).toHaveCount(1);
  await expect(plan.getByTestId("radiator-2d")).toHaveCount(0);
  // Criteri che ammettono un solo radiatore: il calcolo parte da solo, la
  // ricerca sparisce e l'applicazione resta al comando Salva del popup.
  await popup
    .getByLabel("Potenza da coprire con questo punto (W)")
    .fill("1000");
  await popup.getByRole("button", { name: /ALTEZZA 500/ }).click();
  await expect(
    popup.getByRole("button", { name: "Trova radiatori compatibili" }),
  ).toHaveCount(0);
  await expect(
    popup.getByRole("button", { name: "Selezionata", exact: true }),
  ).toBeEnabled();
  await expect(plan.getByTestId("radiator-2d")).toHaveCount(0);
  await popup
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true })
    .click();
  await expect(popup).toHaveCount(0);
  const placed = plan.getByTestId("radiator-2d");
  await expect(placed).toHaveCount(1);
  await expect(placed.locator("rect")).toHaveClass(/scelto/);
});

test("Salva avvia il calcolo e richiede conferma dopo aver mostrato la soluzione", async ({
  page,
}) => {
  // Mantiene il calcolo in corso fino al primo clic anche sulle macchine veloci.
  await page.route("**/workers/size.worker.js", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Radiatore", exact: true }).click();
  await pickPlanPoint(plan, 2, 0.4);
  await plan.getByTestId("draft-radiator").dblclick();
  const popup = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await popup.getByRole("button", { name: "Cordivari", exact: true }).click();
  await popup.getByRole("button", { name: "Ardesia", exact: true }).click();
  await popup.getByRole("button", { name: "3 colonne", exact: true }).click();
  await popup.getByRole("button", { name: /^ALTEZZA 1800\b/ }).click();
  // Nessuna attesa del dimensionamento automatico: Salva avvia il calcolo,
  // ma il progetto non viene modificato prima che la soluzione sia visibile.
  await popup
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true })
    .click();
  await expect(popup).toHaveCount(1);
  await expect(plan.getByTestId("radiator-2d")).toHaveCount(0);
  await expect(popup.locator(".soluzione-radiatore")).not.toHaveCount(0);
  await expect(
    popup.getByRole("button", { name: "Selezionata", exact: true }),
  ).toBeEnabled();
  await popup
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true })
    .click();
  await expect(popup).toHaveCount(0);
  await expect(plan.getByTestId("radiator-2d")).toHaveCount(1);
});

test("Salva posiziona l’alternativa selezionata e non la consigliata", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Radiatore", exact: true }).click();
  await pickPlanPoint(plan, 2, 0.4);
  await plan.getByTestId("draft-radiator").dblclick();
  const popup = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await popup.getByRole("button", { name: "Cordivari", exact: true }).click();
  await popup.getByRole("button", { name: "Ardesia", exact: true }).click();
  await popup.getByRole("button", { name: "2 colonne", exact: true }).click();
  await popup
    .getByRole("button", { name: "Trova radiatori compatibili" })
    .click();
  const cards = popup.locator(".soluzione-radiatore");
  await expect(cards).not.toHaveCount(0);
  expect(await cards.count()).toBeGreaterThan(1);
  const sizeOf = async (index: number) => {
    const text = (await cards.nth(index).textContent()) ?? "";
    const dims = text.match(/(\d+)\s*×\s*(\d+)\s*×\s*(\d+)\s*mm/)!;
    const interaxis = text.match(/Interasse:\s*(\d+)\s*mm/)!;
    return {
      widthMm: Number(dims[1]),
      heightMm: Number(dims[2]),
      interaxisMm: Number(interaxis[1]),
    };
  };
  const recommended = await sizeOf(0);
  const alternative = await sizeOf(1);
  expect(alternative).not.toEqual(recommended);
  await cards
    .nth(1)
    .getByRole("button", { name: "Scegli soluzione", exact: true })
    .click();
  await expect(
    cards.nth(1).getByRole("button", { name: "Selezionata", exact: true }),
  ).toBeVisible();
  await expect(cards.nth(1)).toHaveAttribute("aria-current", "true");
  await popup
    .locator("footer")
    .getByRole("button", { name: "Salva", exact: true })
    .click();
  await expect(popup).toHaveCount(0);
  const placed = plan.getByTestId("radiator-2d");
  await expect(placed).toHaveCount(1);
  // Riaprire il radiatore posizionato: la taglia attiva deve essere quella
  // dell’alternativa scelta, non quella della soluzione consigliata.
  await placed.locator("rect").first().dblclick();
  await expect(popup).toBeVisible();
  const sizeButton = (size: { heightMm: number; interaxisMm: number }) =>
    popup.getByRole("button", {
      name: new RegExp(
        `ALTEZZA\\s*${size.heightMm}[\\s\\S]*INTERASSE\\s*${size.interaxisMm}`,
      ),
    });
  await expect(sizeButton(alternative)).toHaveAttribute("aria-pressed", "true");
  if (
    recommended.heightMm !== alternative.heightMm ||
    recommended.interaxisMm !== alternative.interaxisMm
  )
    await expect(sizeButton(recommended)).toHaveAttribute(
      "aria-pressed",
      "false",
    );
});

test("la ricerca famiglie filtra l’elenco per nome del modello", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/");
  await page.getByRole("button", { name: "Disegna manualmente" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Crea stanza", exact: true })
    .click();
  const plan = page.getByRole("region", {
    name: "Configurazione grafica canalizzato",
  });
  await plan.getByRole("button", { name: "Radiatore", exact: true }).click();
  await pickPlanPoint(plan, 2, 0.4);
  await plan.getByTestId("draft-radiator").dblclick();
  const popup = page.getByRole("dialog", {
    name: "Configura apparecchio",
    exact: true,
  });
  await popup.getByRole("button", { name: "Cordivari", exact: true }).click();
  const search = popup.getByPlaceholder("Nome del modello");
  await search.fill("ardesia");
  await expect(
    popup.getByRole("button", { name: /Ardesia/ }),
  ).toBeVisible();
  await search.fill("zzzz");
  await expect(
    popup.getByText("Nessuna famiglia corrisponde alla ricerca."),
  ).toBeVisible();
  await expect(popup.getByRole("button", { name: /Ardesia/ })).toHaveCount(0);
  await search.fill("ardesia");
  await expect(
    popup.getByRole("button", { name: /Ardesia/ }),
  ).toBeVisible();
});
