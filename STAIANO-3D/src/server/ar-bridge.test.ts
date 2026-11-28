import { afterAll, beforeAll, expect, it } from "vitest";
import {
  ArBridgeError,
  createArHouseLink,
  createArLink,
  isLanAddress,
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

const glb = Buffer.concat([Buffer.from("glTF"), Buffer.alloc(8)]);
const rooms = [
  { id: "r1", name: "Salotto", x: -1.2, z: 0.5 },
  { id: "r2", name: "Cucina", x: 1, z: -0.25 },
];

it("conserva le stanze e parte senza guida", async () => {
  const { token } = await createArHouseLink("Casa Test", glb, rooms);
  expect(vrInfo(token)).toEqual({ label: "Casa Test", rooms });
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
  expect(() =>
    validateRooms([{ id: "r1", name: "X", x: "1", z: 0 }]),
  ).toThrow(ArBridgeError);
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
