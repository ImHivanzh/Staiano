import { expect, test } from "./browser-test";
import { openDisclosure } from "./ui-helpers";

test("i piani si sovrappongono in 3D, si nascondono e si spostano sopra/sotto", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 950 });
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
  await page.getByLabel("Nome del nuovo piano").fill("Primo piano");
  await page
    .locator(".gestione-piano")
    .getByRole("button", { name: "Aggiungi piano" })
    .click();
  await expect(page.getByText("Quota 3 m")).toBeVisible();
  await page
    .getByRole("button", { name: "Sposta prima Primo piano", exact: true })
    .click();
  // Spostato in basso: scambia la quota con il piano terra.
  await expect(page.getByText("Quota 3 m")).toBeVisible();
  await expect(page.getByText("Quota 0 m")).toBeVisible();
  await page.getByRole("button", { name: "Planimetria", exact: true }).click();
  // Nome accessibile «Piano attivo: <voce>»: match substring (non exact).
  const floorTrigger = page.getByRole("combobox", {
    name: "Piano attivo",
  });
  await expect(floorTrigger).toContainText("Primo piano");
  await floorTrigger.click();
  await page
    .getByRole("option", { name: "Piano terra", exact: true })
    .click();
  await expect(floorTrigger).toContainText("Piano terra");
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await openDisclosure(page, "Vista 3D");
  const toggle = page.getByRole("button", { name: "Primo piano", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("selettore piano da tastiera: frecce, Home/End, type-ahead, Invio, Spazio, Escape, Tab e click fuori", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 950 });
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
  await page.getByLabel("Nome del nuovo piano").fill("Primo piano");
  await page
    .locator(".gestione-piano")
    .getByRole("button", { name: "Aggiungi piano" })
    .click();
  await page.getByRole("button", { name: "Planimetria", exact: true }).click();

  // Nome accessibile «Piano attivo: <voce>»: match substring (non exact).
  const trigger = page.getByRole("combobox", { name: "Piano attivo" });
  // Il nome accessibile resta interrogabile anche via getByLabel.
  await expect(page.getByLabel("Piano attivo: Primo piano")).toHaveCount(1);
  const listbox = page.getByRole("listbox", { name: "Piano attivo" });
  await expect(trigger).toContainText("Primo piano");

  await trigger.focus();
  await expect(trigger).toBeFocused();
  // Apertura da tastiera: evidenzia la voce selezionata (Primo piano).
  await page.keyboard.press("ArrowDown");
  await expect(listbox).toBeVisible();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  const primoId = await page
    .getByRole("option", { name: "Primo piano", exact: true })
    .getAttribute("id");
  const terraId = await page
    .getByRole("option", { name: "Piano terra", exact: true })
    .getAttribute("id");
  expect(primoId).toBeTruthy();
  expect(terraId).toBeTruthy();
  await expect(trigger).toHaveAttribute(
    "aria-controls",
    (await listbox.getAttribute("id")) ?? "",
  );
  await expect(trigger).toHaveAttribute("aria-activedescendant", primoId!);
  // ArrowUp → Piano terra; End → Primo piano; Home → Piano terra.
  await page.keyboard.press("ArrowUp");
  await expect(trigger).toHaveAttribute("aria-activedescendant", terraId!);
  await page.keyboard.press("End");
  await expect(trigger).toHaveAttribute("aria-activedescendant", primoId!);
  await page.keyboard.press("Home");
  await expect(trigger).toHaveAttribute("aria-activedescendant", terraId!);
  // Type-ahead «p»: dalla voce successiva (Piano terra) → Primo piano.
  await page.keyboard.press("p");
  await expect(trigger).toHaveAttribute("aria-activedescendant", primoId!);
  // «pp» entro 500 ms: stesso carattere ripetuto, cerca per «p» e cicla → Piano terra.
  await page.keyboard.press("p");
  await expect(trigger).toHaveAttribute("aria-activedescendant", terraId!);
  await page.keyboard.press("ArrowUp");
  // Invio seleziona Piano terra e chiude.
  await page.keyboard.press("Enter");
  await expect(listbox).toHaveCount(0);
  await expect(trigger).toContainText("Piano terra");
  await expect(trigger).toBeFocused();

  // Escape chiude senza cambiare (End evidenzia Primo piano, resta Piano terra).
  await page.keyboard.press("ArrowDown");
  await expect(listbox).toBeVisible();
  await page.keyboard.press("End");
  await page.keyboard.press("Escape");
  await expect(listbox).toHaveCount(0);
  await expect(trigger).toContainText("Piano terra");

  // Click fuori chiude senza cambiare.
  await page.keyboard.press("ArrowDown");
  await expect(listbox).toBeVisible();
  await page.getByRole("heading", { level: 1 }).click();
  await expect(listbox).toHaveCount(0);
  await expect(trigger).toContainText("Piano terra");

  // Spazio seleziona la voce evidenziata (End → Primo piano) e chiude.
  await trigger.focus();
  await page.keyboard.press("ArrowDown");
  await expect(listbox).toBeVisible();
  await page.keyboard.press("End");
  await page.keyboard.press("Space");
  await expect(listbox).toHaveCount(0);
  await expect(trigger).toContainText("Primo piano");
  await expect(trigger).toBeFocused();

  // Tab chiude senza cambiare selezione (ArrowUp evidenzia Piano terra).
  await page.keyboard.press("ArrowDown");
  await expect(listbox).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Tab");
  await expect(listbox).toHaveCount(0);
  await expect(trigger).toContainText("Primo piano");
});
