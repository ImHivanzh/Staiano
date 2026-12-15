import { expect, it, vi } from "vitest";
import { PerspectiveCamera } from "three";
import type { Room } from "@/schemas/project";

const callbacks = vi.hoisted(() => ({
  frame: null as ((state: unknown) => void) | null,
}));
vi.mock("@react-three/fiber", () => ({
  useFrame: (frame: (state: unknown) => void) => {
    callbacks.frame = frame;
  },
}));
vi.mock("react", () => ({
  useRef: <T>(value: T) => ({ current: value }),
  useMemo: <T>(run: () => T) => run(),
  useLayoutEffect: (run: () => void) => run(),
}));
import { roomLabelPoint } from "@/domain/geometry/room-label";
import {
  RoomLabelProjection,
  roomLabelElevationM,
  roomLabelPointAvoidingWithRetry,
} from "./RoomLabels";

it("projects labels once while stationary and updates them after camera movement or resizing", () => {
  const writes = vi.fn();
  const style = new Proxy(
    { transform: "", visibility: "" },
    {
      set(target, key, value) {
        writes(key, value);
        Reflect.set(target, key, value);
        return true;
      },
    },
  );
  const label = { style } as unknown as HTMLButtonElement;
  RoomLabelProjection({
    rooms: [
      {
        id: "room",
        centroid: { x: 1, y: 2 },
        polygon: [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
          { x: 2, y: 4 },
          { x: 0, y: 4 },
        ],
      } as Room,
    ],
    elements: { current: new Map([["room", label]]) },
  });
  const camera = new PerspectiveCamera(40, 2, 0.01, 100);
  camera.position.set(6, 8, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const size = { width: 1000, height: 500 };
  callbacks.frame!({ camera, size });
  const initial = style.transform;
  expect(writes).toHaveBeenCalledTimes(2);
  for (let frame = 0; frame < 120; frame++) callbacks.frame!({ camera, size });
  expect(writes).toHaveBeenCalledTimes(2);
  camera.position.x += 2;
  camera.updateMatrixWorld();
  callbacks.frame!({ camera, size });
  expect(style.transform).not.toBe(initial);
  expect(writes).toHaveBeenCalledTimes(4);
  callbacks.frame!({ camera, size: { width: 1200, height: 500 } });
  expect(writes).toHaveBeenCalledTimes(6);
});

it("quota di proiezione: metà altezza stanza clampata fra 0,6 e 1,2 m", () => {
  expect(roomLabelElevationM(2)).toBe(0.9);
  expect(roomLabelElevationM(1)).toBe(0.6);
  expect(roomLabelElevationM(4)).toBe(1.2);
  expect(roomLabelElevationM(undefined)).toBe(1.2);
  // Fallback 2,7 m: clamp(0.45 * 2.7, 0.6, 1.2) = clamp(1.215) = 1.2.
  expect(roomLabelElevationM(null)).toBe(1.2);
  expect(roomLabelElevationM(Number.NaN)).toBe(1.2);
  expect(roomLabelElevationM(0)).toBe(1.2);
  expect(roomLabelElevationM(-2)).toBe(1.2);
  expect(roomLabelElevationM(Infinity)).toBe(1.2);
  expect(roomLabelElevationM(2.7)).toBe(1.2);
});

it("retry con impronta ridotta quando la base ricade sul device in una stanza stretta", () => {
  // Larga 1,2 m: il footprint di default (1,3 x 0,8 m) non ci sta mai
  // con tutti gli angoli dentro, quindi roomLabelPointAvoiding ripiega
  // sulla base; con metà impronta il candidato libero esiste.
  const polygon = [
    { x: 0, y: 0 },
    { x: 1.2, y: 0 },
    { x: 1.2, y: 4 },
    { x: 0, y: 4 },
  ];
  const base = roomLabelPoint(polygon);
  const obstacle = { x: base.x, y: base.y, radius: 0.3 };
  const point = roomLabelPointAvoidingWithRetry(polygon, [obstacle]);
  expect(point).not.toEqual(base);
  expect(
    Math.abs(point.x - obstacle.x) >= 0.3 ||
      Math.abs(point.y - obstacle.y) >= 0.3,
  ).toBe(true);
  // Fuori dall'ostacolo anche con il criterio più largo del retry riuscito
  // (almeno mezza impronta ridotta + raggio su un asse, o distanza > raggio).
  expect(
    Math.abs(point.x - obstacle.x) >= 0.15 + obstacle.radius ||
      Math.abs(point.y - obstacle.y) >= 0.15 + obstacle.radius,
  ).toBe(true);
});

it("sposta verticalmente l'etichetta più lontana invece di nasconderla se due si sovrappongono", () => {
  const room = (id: string, x: number) =>
    ({
      id,
      centroid: { x, y: 2 },
      polygon: [
        { x: x - 1, y: 0 },
        { x: x + 1, y: 0 },
        { x: x + 1, y: 4 },
        { x: x - 1, y: 4 },
      ],
    }) as Room;
  const make = () =>
    ({
      style: { transform: "", visibility: "" },
      offsetWidth: 120,
      offsetHeight: 40,
      getAttribute: () => null,
    }) as unknown as HTMLButtonElement;
  const near = make(),
    far = make();
  RoomLabelProjection({
    rooms: [room("near", 0), room("far", 0.05)],
    elements: {
      current: new Map([
        ["near", near],
        ["far", far],
      ]),
    },
  });
  const camera = new PerspectiveCamera(40, 2, 0.01, 100);
  camera.position.set(0, 8, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  callbacks.frame!({ camera, size: { width: 1000, height: 500 } });
  expect(near.style.visibility).toBe("visible");
  expect(far.style.visibility).toBe("visible");
  const yOf = (transform: string) =>
    Number(/translate\([\d.]+px,([\d.]+)px\)/.exec(transform)?.[1]);
  expect(Math.abs(yOf(far.style.transform) - yOf(near.style.transform))).toBeGreaterThanOrEqual(40);
});

it("ancora l'etichetta fuori da un dispositivo della stanza quando gli ostacoli sono passati", () => {
  const polygon = [
    { x: 0, y: 0 },
    { x: 8, y: 0 },
    { x: 8, y: 6 },
    { x: 0, y: 6 },
  ];
  const room = {
    id: "room",
    centroid: { x: 4, y: 3 },
    polygon,
    heightM: 2.7,
  } as Room;
  const make = () =>
    ({
      style: { transform: "", visibility: "" },
      offsetWidth: 120,
      offsetHeight: 40,
      getAttribute: () => null,
    }) as unknown as HTMLButtonElement;
  const plain = make(),
    avoiding = make();
  const camera = new PerspectiveCamera(40, 2, 0.01, 100);
  camera.position.set(0, 8, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const size = { width: 1000, height: 500 };
  RoomLabelProjection({
    rooms: [room],
    elements: { current: new Map([["room", plain]]) },
  });
  callbacks.frame!({ camera, size });
  const base = roomLabelPoint(polygon);
  RoomLabelProjection({
    rooms: [room],
    elements: { current: new Map([["room", avoiding]]) },
    obstacles: new Map([["room", [{ x: base.x, y: base.y, radius: 0.3 }]]]),
  });
  callbacks.frame!({ camera, size });
  expect(avoiding.style.visibility).toBe("visible");
  expect(avoiding.style.transform).not.toBe(plain.style.transform);
});

it("etichetta fissata (pinned): resta alla posizione naturale e ha priorità sulla sovrapposta", () => {
  const room = (id: string, x: number) =>
    ({
      id,
      centroid: { x, y: 2 },
      polygon: [
        { x: x - 1, y: 0 },
        { x: x + 1, y: 0 },
        { x: x + 1, y: 4 },
        { x: x - 1, y: 4 },
      ],
    }) as Room;
  const make = (pinned: boolean) =>
    ({
      style: { transform: "", visibility: "" },
      offsetWidth: 120,
      offsetHeight: 40,
      getAttribute: (name: string) =>
        pinned && name === "aria-pressed" ? "true" : null,
    }) as unknown as HTMLButtonElement;
  const camera = new PerspectiveCamera(40, 2, 0.01, 100);
  camera.position.set(0, 8, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const size = { width: 1000, height: 500 };
  // Da sola: la posizione naturale della fissata.
  const solo = make(true);
  RoomLabelProjection({
    rooms: [room("pinned", 0)],
    elements: { current: new Map([["pinned", solo]]) },
  });
  callbacks.frame!({ camera, size });
  expect(solo.style.visibility).toBe("visible");
  const natural = solo.style.transform;
  // Sovrapposta a un'altra (la normale viene prima nell'elenco): la
  // fissata resta dov'è e vince; l'altra si sposta o si nasconde.
  const pinned = make(true),
    other = make(false);
  RoomLabelProjection({
    rooms: [room("other", 0.05), room("pinned", 0)],
    elements: {
      current: new Map([
        ["other", other],
        ["pinned", pinned],
      ]),
    },
  });
  callbacks.frame!({ camera, size });
  expect(pinned.style.visibility).toBe("visible");
  expect(pinned.style.transform).toBe(natural);
});

it("Tier-2: nessun offset dentro il poligono proiettato, la pill lontana resta visibile spostata fuori bordo", () => {
  const make = () =>
    ({
      style: { transform: "", visibility: "" },
      offsetWidth: 120,
      offsetHeight: 40,
      getAttribute: () => null,
    }) as unknown as HTMLButtonElement;
  const near = make(),
    far = make();
  const rooms = [
    {
      id: "near",
      centroid: { x: 0, y: 2 },
      polygon: [
        { x: -1, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 4 },
        { x: -1, y: 4 },
      ],
    },
    // Striscia sottile (0,2 m di profondità): proiettata è una fascia
    // stretta, gli offset verticali (±44 px e oltre) escono dal poligono,
    // quindi nessun Tier-1; senza device in mezzo il Tier-2 deve tenere
    // la pill visibile, spostata.
    {
      id: "far",
      centroid: { x: 0.05, y: 2 },
      polygon: [
        { x: -0.95, y: 1.9 },
        { x: 1.05, y: 1.9 },
        { x: 1.05, y: 2.1 },
        { x: -0.95, y: 2.1 },
      ],
    },
  ] as Room[];
  RoomLabelProjection({
    rooms,
    elements: {
      current: new Map([
        ["near", near],
        ["far", far],
      ]),
    },
  });
  const camera = new PerspectiveCamera(40, 2, 0.01, 100);
  camera.position.set(0, 8, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  callbacks.frame!({ camera, size: { width: 1000, height: 500 } });
  expect(near.style.visibility).toBe("visible");
  expect(far.style.visibility).toBe("visible");
  const yOf = (transform: string) =>
    Number(/translate\([\d.]+px,([\d.]+)px\)/.exec(transform)?.[1]);
  expect(Math.abs(yOf(far.style.transform) - yOf(near.style.transform))).toBeGreaterThanOrEqual(40);
});

it("Tier-2: un device grande della stanza adiacente blocca tutti i candidati, la pill lontana si nasconde", () => {
  const make = () =>
    ({
      style: { transform: "", visibility: "" },
      offsetWidth: 120,
      offsetHeight: 40,
      getAttribute: () => null,
    }) as unknown as HTMLButtonElement;
  const near = make(),
    far = make();
  const rooms = [
    {
      id: "near",
      centroid: { x: 0, y: 2 },
      polygon: [
        { x: -1, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 4 },
        { x: -1, y: 4 },
      ],
    },
    {
      id: "far",
      centroid: { x: 0.05, y: 2 },
      polygon: [
        { x: -0.95, y: 1.9 },
        { x: 1.05, y: 1.9 },
        { x: 1.05, y: 2.1 },
        { x: -0.95, y: 2.1 },
      ],
    },
  ] as Room[];
  RoomLabelProjection({
    rooms,
    elements: {
      current: new Map([
        ["near", near],
        ["far", far],
      ]),
    },
    // Device ENORME (raggio 3 m) registrato sulla stanza "near" ma centrato
    // sull'ancora di "far": in Tier-1 non conta (ostacoli propri di far =
    // nessuno), in Tier-2 deve bloccare ogni candidato a ±132 px.
    obstacles: new Map([["near", [{ x: 0.05, y: 2, radius: 3 }]]]),
  });
  const camera = new PerspectiveCamera(40, 2, 0.01, 100);
  camera.position.set(0, 8, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  callbacks.frame!({ camera, size: { width: 1000, height: 500 } });
  expect(near.style.visibility).toBe("visible");
  expect(far.style.visibility).toBe("hidden");
});

it("al bordo canvas: nessun candidato valido entro il canvas, la seconda si nasconde", () => {
  const room = (id: string, x: number) =>
    ({
      id,
      centroid: { x, y: 2 },
      polygon: [
        { x: x - 1, y: 0 },
        { x: x + 1, y: 0 },
        { x: x + 1, y: 4 },
        { x: x - 1, y: 4 },
      ],
    }) as Room;
  const make = () =>
    ({
      style: { transform: "", visibility: "" },
      offsetWidth: 120,
      offsetHeight: 40,
      getAttribute: () => null,
    }) as unknown as HTMLButtonElement;
  const near = make(),
    far = make();
  RoomLabelProjection({
    rooms: [room("near", 0), room("far", 0.05)],
    elements: {
      current: new Map([
        ["near", near],
        ["far", far],
      ]),
    },
  });
  const camera = new PerspectiveCamera(40, 2, 0.01, 100);
  camera.position.set(0, 8, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  // Canvas alto 70 px con pill da 40 px: i centri clampati stanno in
  // 30 px, meno del passo (44 px), quindi ogni candidato verso l'esterno
  // è scartato o ricade sulla prima pill e non resta posto per la seconda.
  const size = { width: 1000, height: 70 };
  callbacks.frame!({ camera, size });
  expect(near.style.visibility).toBe("visible");
  expect(far.style.visibility).toBe("hidden");
});
