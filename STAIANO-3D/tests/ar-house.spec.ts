import { expect, test } from "./browser-test";
import { openDisclosure } from "./ui-helpers";
import { mkdir } from "node:fs/promises";

test("tutta la casa si condivide in AR con un link da 30 minuti", async ({
  page,
  request,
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
  await page.getByRole("button", { name: "Planimetria", exact: true }).click();
  await openDisclosure(page, "File");
  await page
    .getByRole("button", { name: "Realtà aumentata", exact: true })
    .click();
  const ar = page.getByRole("dialog", { name: "Realtà aumentata" });
  await mkdir("tmp/preview", { recursive: true });
  await page.screenshot({ path: "tmp/preview/ar-plastico.png" });
  await expect(
    ar.getByRole("button", { name: /Plastico della casa/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await ar.getByRole("button", { name: /Stanza in scala 1:1/ }).click();
  await expect(ar.getByLabel("Stanza da mostrare")).toBeVisible();
  await expect(ar.getByText(/Confronta pareti e angoli/)).toBeVisible();
  await page.screenshot({ path: "tmp/preview/ar-stanza.png" });
  await ar.getByRole("button", { name: /Plastico della casa/ }).click();
  await page.getByRole("button", { name: "Crea QR per il plastico" }).click();
  await expect(page.getByAltText("QR code del link AR")).toBeVisible({
    timeout: 60000,
  });
  const link = new URL(await page.getByLabel("Link AR").inputValue());
  const base = `http://127.0.0.1:${link.port}${link.pathname}`;
  expect((await request.get(base)).status()).toBe(200);
  const glb = Buffer.from(
    await (await request.get(`${base}/m/0/0.glb`)).body(),
  );
  expect(glb.toString("latin1", 0, 4)).toBe("glTF");
  const json = JSON.parse(
    glb.toString("utf8", 20, 20 + glb.readUInt32LE(12)),
  ) as { nodes: { name?: string }[] };
  const names = json.nodes.map((node) => node.name);
  expect(names).toContain("Piano terra");
  expect(names).toContain("Primo piano");
  // Stanze guida inviate nel body (POST /api/ar/house-rooms), lette dal visore.
  // Il link nasce senza stanze: se la POST nel body fallisse, qui sarebbe [].
  // Questa spec crea a mano una sola stanza, con nome predefinito "Soggiorno".
  const token = link.pathname.split("/").filter(Boolean).pop()!;
  const info = (await (
    await request.get(
      `${new URL(page.url()).origin}/api/vr/${token}/info`,
    )
  ).json()) as { kind: string; rooms: { id: string; name: string }[] };
  expect(info.kind).toBe("house");
  expect(Array.isArray(info.rooms)).toBe(true);
  expect(info.rooms.length).toBeGreaterThan(0);
  expect(info.rooms.map((room) => room.name)).toEqual(["Soggiorno"]);
  expect(info.rooms.every((room) => room.id.length > 0)).toBe(true);
});
