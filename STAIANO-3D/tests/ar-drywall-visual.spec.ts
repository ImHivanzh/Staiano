import { test, expect } from './browser-test';
import { openDisclosure } from './ui-helpers';
import { readFileSync } from 'node:fs';

// La stanza 1:1 si esporta centrata sul centroide: la camera si ricava dalla
// fixture, non da coordinate scritte a mano.
const fixture = 'tests/fixtures/ar-edls-drywall.hvacproj';
const project = JSON.parse(readFileSync(fixture, 'utf8')) as {
  rooms: { centroid: { x: number; y: number } }[];
  airTerminals: { use: string; position: { x: number; y: number }; elevationM: number }[];
};
const centre = project.rooms[0].centroid;
const spot = (use: string) => {
  const terminal = project.airTerminals.find((item) => item.use === use)!;
  return [
    +(terminal.position.x - centre.x).toFixed(3),
    terminal.elevationM,
    +(terminal.position.y - centre.y).toFixed(3),
  ].join('m ') + 'm';
};
const supply = spot('supply');
const ripresa = spot('return');

test('visualizza feritoia incassata in AR', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/');
  await page.getByTestId('project-file').setInputFiles(fixture);
  await expect(page.locator('.nome-stanza')).toHaveCount(1);
  await openDisclosure(page, 'File');
  await page.getByRole('button', { name: 'Realtà aumentata', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Realtà aumentata' });
  await d.getByRole('button', { name: /Stanza in scala 1:1/ }).click();
  await d.getByRole('button', { name: 'Crea QR per la stanza 1:1' }).click();
  await expect(page.getByAltText('QR code del link AR')).toBeVisible({ timeout: 60000 });
  const link = new URL(await page.getByLabel('Link AR').inputValue());
  const ar = await page.context().newPage();
  await ar.setViewportSize({ width: 1440, height: 950 });
  await ar.goto(`http://127.0.0.1:${link.port}${link.pathname}`);
  await ar.waitForFunction(() => Boolean((document.querySelector('#mv') as HTMLElement & { loaded: boolean })?.loaded), { timeout: 60000 });
  for (const [label, target, orbit] of [
    ['front', supply, '0deg 90deg 1.6m'],
    ['front-close', supply, '0deg 90deg 0.7m'],
    ['return-close', ripresa, '0deg 90deg 0.7m'],
    ['side', supply, '50deg 72deg 2.4m'],
    ['back', supply, '180deg 90deg 1.8m'],
    ['overview', 'auto auto auto', '0deg 60deg 8m'],
  ]) {
    await ar.evaluate(([target, orbit]) => {
      const mv = document.querySelector('#mv')!;
      // Il raggio minimo automatico di model-viewer è il raggio del modello:
      // senza questo limite i primi piani vengono bloccati a ~5 m.
      mv.setAttribute('min-camera-orbit', '0deg 0deg 0.15m');
      mv.setAttribute('max-camera-orbit', '90deg 180deg 20m');
      mv.setAttribute('camera-target', target);
      mv.setAttribute('camera-orbit', orbit);
      mv.setAttribute('field-of-view', '45deg');
    }, [target, orbit]);
    await ar.waitForTimeout(3000);
    await ar.screenshot({ path: `tmp/preview/ar-edls-drywall-${label}.png` });
  }
  await ar.close();
});
