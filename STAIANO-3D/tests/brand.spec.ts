import { expect, test } from "./browser-test";

test("il configuratore si presenta come Auris", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1680, height: 1050 });
  await page.goto("/");
  await expect(page).toHaveTitle("Auris | Configuratore HVAC");
  await expect(page.getByText("Auris", { exact: true }).first()).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("configuratore-aurum.png"),
    fullPage: true,
  });
});
