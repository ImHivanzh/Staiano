import { afterAll, beforeAll, expect, it } from "vitest";
import {
  ArBridgeError,
  createArHouseLink,
  createArLink,
  createArRoomLink,
  isLanAddress,
  setArRoom,
  setArVariant,
  setVrGuide,
  validateItems,
  validateRooms,
  vrGuide,
  vrInfo,
} from "./ar-bridge";

const model = "/models/stoves/nordica-ketty-50-bianco.glb";
const items = [
  { label: "Ketty 50", variants: [{ label: "Bianco", url: model }] },
];
const base = (link: { port: number; token: string }) =>
  `http://127.0.0.1:${link.port}/ar/${link.token}`;

beforeAll(() => {
  process.env.STAIANO_AR_PORT = "0";
});
afterAll(() => {
  delete process.env.STAIANO_AR_PORT;
});

it("serve pagina, libreria e modello solo con il token", async () => {
  const link = await createArLink(items);
  const page = await fetch(base(link));
  expect(page.status).toBe(200);
  expect(await page.text()).toContain("<model-viewer");
  const glb = await fetch(`${base(link)}/m/0/0.glb`);
  expect(glb.headers.get("content-type")).toBe("model/gltf-binary");
  expect((await glb.arrayBuffer()).byteLength).toBeGreaterThan(1000);
  expect((await fetch(`${base(link)}/mv.js`)).status).toBe(200);
  expect((await fetch(`${base(link)}/inter.woff2`)).status).toBe(200);
  expect((await fetch(`${base(link)}/logo.svg`)).status).toBe(200);
  expect((await fetch(`${base(link)}/m/0/9.glb`)).status).toBe(404);
  expect((await fetch(`${base(link)}x`)).status).toBe(404);
  expect((await fetch(`http://127.0.0.1:${link.port}/`)).status).toBe(404);
});

it("il link scade", async () => {
  const link = await createArLink(items, 400);
  expect((await fetch(base(link))).status).toBe(200);
  await new Promise((done) => setTimeout(done, 500));
  expect((await fetch(base(link))).status).toBe(404);
});

it("rifiuta percorsi fuori dai modelli", () => {
  for (const url of [
    "/models/../package.json",
    "/models/stoves/x.txt",
    "/models/stoves/non-esiste.glb",
    "/public/models/stoves/nordica-ketty-50-bianco.glb",
  ])
    expect(() =>
      validateItems([{ label: "x", variants: [{ label: "x", url }] }]),
    ).toThrow();
});

it("accetta solo indirizzi di rete locale", () => {
  for (const ok of [
    "192.168.1.5",
    "10.0.0.2",
    "172.20.1.1",
    "::ffff:192.168.0.9",
    "127.0.0.1",
  ])
    expect(isLanAddress(ok)).toBe(true);
  for (const no of ["8.8.8.8", "172.32.0.1", "2001:db8::1", undefined])
    expect(isLanAddress(no)).toBe(false);
});

it("serve il GLB della casa dalla memoria e rifiuta file non GLB", async () => {
  const glb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(32)]);
  const link = await createArHouseLink("Casa Rossi", glb);
  const served = await fetch(`${base(link)}/m/0/0.glb`);
  expect(served.headers.get("content-type")).toBe("model/gltf-binary");
  expect(Buffer.from(await served.arrayBuffer()).equals(glb)).toBe(true);
  expect(await (await fetch(base(link))).text()).toContain('"scalable":true');
  await expect(
    createArHouseLink("x", Buffer.from("non e un glb")),
  ).rejects.toThrow();
});

it("la stanza 1:1 ha un link dedicato, scala fissa e avviso di grandezza reale", async () => {
  const glb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(32)]);
  const link = await createArRoomLink("Cucina", glb);
  const page = await (await fetch(base(link))).text();
  expect(page).toContain('"scalable":false');
  expect(page).toContain('"kind":"room"');
  expect(page).toContain('"label":"Cucina"');
  expect(page).toContain("Stanza a grandezza reale");
  expect(await (await fetch(`${base(link)}/m/0/0.glb`)).status).toBe(200);
  await expect(
    createArRoomLink("x", Buffer.from("non e un glb")),
  ).rejects.toThrow();
});

it("cambia la stanza sul link aperto senza cambiare token", async () => {
  const glb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(32)]);
  const link = await createArRoomLink("Cucina", glb);
  const state = async () => (await fetch(`${base(link)}/state`)).json();
  expect(await state()).toEqual({
    version: 1,
    item: 0,
    variant: 0,
    label: "Cucina",
    kind: "room",
  });
  expect(setArRoom(link.token, "Salotto", glb)).toEqual({
    version: 2,
    label: "Salotto",
  });
  expect(await state()).toEqual({
    version: 2,
    item: 0,
    variant: 0,
    label: "Salotto",
    kind: "room",
  });
  expect(setArRoom("manca", "Salotto", glb)).toBeNull();
  expect(() => setArRoom(link.token, "x", Buffer.from("no"))).toThrow(
    ArBridgeError,
  );
});

it("solo il link di una stanza accetta il cambio stanza", async () => {
  const glb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(8)]);
  const { token } = await createArHouseLink("Casa", glb);
  expect(() => setArRoom(token, "Salotto", glb)).toThrow(ArBridgeError);
});

it("cambia la variante sul link aperto senza nuovo token", async () => {
  const link = await createArLink([
    {
      label: "Stufa",
      variants: [
        { label: "Bianco", url: model },
        { label: "Nero", url: model },
      ],
    },
  ]);
  const state = async () => (await fetch(`${base(link)}/state`)).json();
  expect(await state()).toMatchObject({ version: 1, item: 0, variant: 0 });
  expect(setArVariant(link.token, 1)).toMatchObject({
    version: 2,
    item: 0,
    variant: 1,
    label: "Stufa",
    variantLabel: "Nero",
  });
  expect(await state()).toMatchObject({
    version: 2,
    variant: 1,
    label: "Stufa",
  });
  expect(setArVariant("manca", 1)).toBeNull();
  expect(() => setArVariant(link.token, 4)).toThrow(ArBridgeError);
  expect(() => setArVariant(link.token, 0, 3)).toThrow(ArBridgeError);
});

const glb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(8)]);
const rooms = [
  { id: "r1", name: "Salotto", x: -1.2, z: 0.5 },
  { id: "r2", name: "Cucina", x: 1, z: -0.25 },
];

it("conserva le stanze e parte senza guida", async () => {
  const { token } = await createArHouseLink("Casa Test", glb, rooms);
  expect(vrInfo(token)).toEqual({
    label: "Casa Test",
    rooms,
    kind: "house",
  });
  expect(vrGuide(token)).toEqual({ version: 0, roomId: null, label: "" });
});

it("incrementa la versione e imposta la stanza richiesta", async () => {
  const { token } = await createArHouseLink("Casa Test", glb, rooms);
  expect(setVrGuide(token, "r2")).toEqual({
    version: 1,
    roomId: "r2",
    label: "Cucina",
  });
  expect(setVrGuide(token, "r1")?.version).toBe(2);
  expect(vrGuide(token)).toEqual({
    version: 2,
    roomId: "r1",
    label: "Salotto",
  });
});

it("rifiuta una stanza inesistente senza cambiare la guida", async () => {
  const { token } = await createArHouseLink("Casa Test", glb, rooms);
  expect(() => setVrGuide(token, "missing")).toThrow(ArBridgeError);
  expect(vrGuide(token)?.version).toBe(0);
});

it("rifiuta stanze malformate o oltre il limite", async () => {
  expect(validateRooms([])).toEqual([]);
  expect(() => validateRooms([{ id: "r1", name: "X", x: NaN, z: 0 }])).toThrow(
    ArBridgeError,
  );
  expect(() => validateRooms([{ id: "r1", name: "X", x: "1", z: 0 }])).toThrow(
    ArBridgeError,
  );
  expect(() =>
    validateRooms(
      Array.from({ length: 201 }, (_, index) => ({
        id: `r${index}`,
        name: "Stanza",
        x: 0,
        z: 0,
      })),
    ),
  ).toThrow(ArBridgeError);
  await expect(
    createArHouseLink("Casa", glb, [{ id: "r1", name: "", x: Infinity, z: 0 }]),
  ).rejects.toThrow(ArBridgeError);
});

it("dopo la scadenza le letture e i comandi rispondono null", async () => {
  const { token } = await createArHouseLink("Casa", glb, rooms, 1);
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(vrInfo(token)).toBeNull();
  expect(vrGuide(token)).toBeNull();
  expect(setVrGuide(token, "r1")).toBeNull();
});

it("limita i link attivi anche per creazioni concorrenti e libera spazio alla scadenza", async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 70 }, () => createArRoomLink("Stanza", glb, 500)),
  );
  const accepted = results.filter((result) => result.status === "fulfilled");
  const rejected = results.filter((result) => result.status === "rejected");
  expect(accepted.length).toBeLessThanOrEqual(64);
  expect(rejected.length).toBeGreaterThan(0);
  expect(rejected.every((result) => result.reason instanceof ArBridgeError)).toBe(
    true,
  );
  await new Promise((resolve) => setTimeout(resolve, 600));
  await expect(createArRoomLink("Nuova stanza", glb, 10)).resolves.toBeDefined();
});

it("limita i byte dei modelli anche durante la sostituzione di una stanza", async () => {
  const large = Buffer.alloc(60 * 1024 * 1024);
  large.write("glTF");
  const links = await Promise.all(
    Array.from({ length: 4 }, () => createArRoomLink("Stanza", large, 5000)),
  );
  const extra = Buffer.alloc(17 * 1024 * 1024);
  extra.write("glTF");
  await expect(createArHouseLink("Casa", extra, [], 5000)).rejects.toThrow(
    ArBridgeError,
  );
  const replacement = Buffer.alloc(77 * 1024 * 1024);
  replacement.write("glTF");
  expect(() => setArRoom(links[0].token, "Nuova stanza", replacement)).toThrow(
    ArBridgeError,
  );
  expect(vrInfo(links[0].token)?.label).toBe("Stanza");
  expect(setArRoom(links[0].token, "Nuova stanza", glb)?.label).toBe(
    "Nuova stanza",
  );
  await expect(createArHouseLink("Casa", extra, [], 5000)).resolves.toBeDefined();
});
