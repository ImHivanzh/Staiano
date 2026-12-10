import { afterAll, beforeAll, expect, it, vi } from "vitest";
import {
  AR_BRIDGE_CLOSE_GRACE_MS,
  ArBridgeError,
  arNotFoundHtml,
  arPresence,
  arResponse,
  createArHouseLink,
  createArLink,
  createArRoomLink,
  extendArLink,
  isLanAddress,
  recordGuideAck,
  revokeArLink,
  setArHouseRooms,
  setArRoom,
  setArVariant,
  setVrGuide,
  validateItems,
  validateRooms,
  vrGuide,
  vrInfo,
  vrUrl,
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

// Deve restare il primo test del file: lo stato del ponte è condiviso tra i
// test e la grazia scatta solo quando non resta nessun link.
it("dopo la revoca dell'ultimo link il ponte resta vivo nella grazia e chiude oltre", async () => {
  const first = await createArLink(items);
  const url = base(first);
  expect((await fetch(url)).status).toBe(200);
  vi.useFakeTimers();
  try {
    expect(revokeArLink(first.token)).toBe(true);
    vi.advanceTimersByTime(AR_BRIDGE_CLOSE_GRACE_MS - 1000);
    // Entro la grazia il telefono riceve il 404 dello scaduto, non un refused.
    expect((await fetch(url)).status).toBe(404);
    // Un nuovo link entro la grazia annulla la chiusura già programmata.
    const second = await createArLink(items);
    expect(second.port).toBe(first.port);
    vi.advanceTimersByTime(AR_BRIDGE_CLOSE_GRACE_MS + 1000);
    expect((await fetch(base(second))).status).toBe(200);
    expect(revokeArLink(second.token)).toBe(true);
    vi.advanceTimersByTime(AR_BRIDGE_CLOSE_GRACE_MS + 1000);
  } finally {
    vi.useRealTimers();
  }
  await expect(fetch(url)).rejects.toThrow();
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
    expiresAt: expect.any(Number),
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
    expiresAt: expect.any(Number),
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
    ackedGuideVersion: 0,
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

it("l'URL VR esiste solo su origini HTTPS non loopback", () => {
  expect(vrUrl("tok", "http://localhost:3015")).toBeNull();
  expect(vrUrl("tok", "http://127.0.0.1:3015")).toBeNull();
  expect(vrUrl("tok", "https://127.0.0.1")).toBeNull();
  expect(vrUrl("tok", "https://[::1]")).toBeNull();
  expect(vrUrl("tok", "http://hvac.internal.staianopoint.com")).toBeNull();
  expect(vrUrl("tok", null)).toBeNull();
  expect(vrUrl("tok", "https://hvac.internal.staianopoint.com")).toBe(
    "https://hvac.internal.staianopoint.com/vr/tok",
  );
});

it("la proroga sposta la scadenza oltre l'originale e il link resta vivo", async () => {
  const link = await createArRoomLink("Cucina", glb, 60_000);
  const extended = extendArLink(link.token);
  expect(extended?.expiresAt).toBeGreaterThan(link.expiresAt);
  expect(extendArLink("manca")).toBeNull();
  expect(revokeArLink(link.token)).toBe(true);
  expect(extendArLink(link.token)).toBeNull();
});

it("la revoca chiude il link: pagina e letture rispondono non trovato", async () => {
  const link = await createArHouseLink("Casa", glb, rooms);
  expect((await fetch(base(link))).status).toBe(200);
  expect(revokeArLink(link.token)).toBe(true);
  expect((await fetch(base(link))).status).toBe(404);
  expect(vrInfo(link.token)).toBeNull();
  expect(revokeArLink(link.token)).toBe(false);
});

it("i GLB portano ETag e 304; lo state resta no-store senza ETag", async () => {
  const link = await createArLink(items);
  const first = await fetch(`${base(link)}/m/0/0.glb`);
  const etag = first.headers.get("etag");
  expect(etag).toBeTruthy();
  expect(first.headers.get("cache-control")).toContain("must-revalidate");
  expect((await first.arrayBuffer()).byteLength).toBeGreaterThan(1000);
  const second = await fetch(`${base(link)}/m/0/0.glb`, {
    headers: { "if-none-match": etag! },
  });
  expect(second.status).toBe(304);
  expect((await second.arrayBuffer()).byteLength).toBe(0);
  const state = await fetch(`${base(link)}/state`);
  expect(state.headers.get("cache-control")).toContain("no-store");
  expect(state.headers.get("etag")).toBeNull();
  // GLB in memoria (casa/stanza): stessa cache, hash del buffer.
  const room = await createArRoomLink("Cucina", glb);
  const served = await arResponse(room.token, ["m", "0", "0.glb"], null);
  expect(served?.etag).toBeTruthy();
  const cached = await arResponse(room.token, ["m", "0", "0.glb"], served!.etag);
  expect(cached).toMatchObject({ notModified: true, body: "" });
});

it("la presenza avanza con gli accessi del dispositivo, non con la lettura PC", async () => {
  const link = await createArRoomLink("Cucina", glb);
  expect(arPresence(link.token)?.lastSeenAt).toBeNull();
  expect(arPresence(link.token)?.ackedGuideVersion).toBe(0);
  expect(arPresence("manca")).toBeNull();
  await fetch(`${base(link)}/state`);
  const seen = arPresence(link.token);
  expect(seen?.lastSeenAt).toBeTypeOf("number");
  expect(seen?.expiresAt).toBe(link.expiresAt);
  // La lettura PC (presenza compresa la conferma guida) non la sposta mai:
  // il poll ack del PC non deve fingere un visore presente.
  expect(arPresence(link.token)?.lastSeenAt).toBe(seen?.lastSeenAt);
  expect(arPresence(link.token)?.ackedGuideVersion).toBe(0);
});

it("la conferma del visore avanza solo con versioni più recenti già emesse", async () => {
  const { token } = await createArHouseLink("Casa", glb, rooms);
  // Nessuna guida ancora (version 0): anche la 1 è futura e va rifiutata.
  expect(recordGuideAck(token, 1)).toBe(false);
  expect(arPresence(token)?.ackedGuideVersion).toBe(0);
  setVrGuide(token, "r1");
  setVrGuide(token, "r2");
  setVrGuide(token, "r1");
  expect(recordGuideAck(token, 2)).toBe(2);
  expect(recordGuideAck(token, 1)).toBe(2);
  expect(recordGuideAck(token, 3)).toBe(3);
  expect(vrInfo(token)?.ackedGuideVersion).toBe(3);
  // Futura oltre la guida corrente (version 3): rifiutata, conferma invariata.
  expect(recordGuideAck(token, 4)).toBe(false);
  expect(arPresence(token)?.ackedGuideVersion).toBe(3);
  expect(recordGuideAck("manca", 1)).toBeNull();
});

it("le stanze nel body oltre 12 KB sono conservate intere e lette dal visore", async () => {
  const many = Array.from({ length: 200 }, (_, index) => ({
    id: `room-${index}`,
    name: `Stanza numero ${index} molto lunga`,
    x: index * 1.25,
    z: -index * 0.5,
  }));
  // Oltre la vecchia soglia di troncamento dell'header (~12 KB).
  expect(JSON.stringify(many).length).toBeGreaterThan(12_000);
  const clean = validateRooms(many);
  const { token } = await createArHouseLink("Casa Grande", glb, []);
  expect(setArHouseRooms(token, many)).toEqual({ rooms: clean, count: 200 });
  expect(vrInfo(token)?.rooms).toEqual(clean);
  expect(setArHouseRooms("manca", many)).toBeNull();
  expect(() => setArHouseRooms(token, [{ id: "x" }])).toThrow(ArBridgeError);
});

it("la pagina non trovato è brandizzata con l'invito a ricreare il QR", () => {
  const page = arNotFoundHtml();
  expect(page).toContain("Link non trovato o scaduto");
  expect(page).toContain("ricrea il QR dall'app");
});
