import { expect, it } from "vitest";
import { fanCoilCatalog } from "./fan-coils";

const product = (id: string) => {
  const found = fanCoilCatalog.products.find((item) => item.id === id);
  if (!found) throw new Error(`Missing fan coil ${id}`);
  return found;
};

it("adds the five sizes of Innova OSMO SL and OSMO RS from the 2026 catalogue", () => {
  const sl = fanCoilCatalog.products.filter((p) => p.family === "OSMO SL");
  const rs = fanCoilCatalog.products.filter((p) => p.family === "OSMO RS");
  expect(sl).toHaveLength(5);
  expect(rs).toHaveLength(5);
  expect(product("innova-osmo-sl-200-2t")).toMatchObject({
    manufacturer: "Innova",
    model: "SL 200",
    pipes: "2",
    widthMm: 680,
    heightMm: 580,
    depthMm: 129,
    mountings: ["wall", "ceiling"],
    sourceMetadata: {
      sha256:
        "971c298fe9adb547d50a3c7d4c68d2d73327b4ce783c189165cc722a4221ba72",
      page: 32,
    },
    operatingPoints: [
      {
        label: "Massima · 0 Pa",
        coolingW: 910,
        heatingW: 1020,
        airflowM3h: 146,
        noiseDbA: 41,
      },
    ],
  });
  expect(product("innova-osmo-sl-1000-2t").widthMm).toBe(1480);
  expect(product("innova-osmo-rs-800-2t")).toMatchObject({
    depthMm: 129,
    mountings: ["wall"],
    operatingPoints: [
      { coolingW: 3300, heatingW: 3810, airflowM3h: 567, noiseDbA: 46 },
    ],
  });
});

it("adds Innova FÄRNA SMALL and BIG from the 2026 catalogue", () => {
  expect(
    fanCoilCatalog.products.filter((p) => p.family === "FÄRNA"),
  ).toHaveLength(2);
  expect(product("innova-farna-small-2t")).toMatchObject({
    widthMm: 650,
    heightMm: 440,
    depthMm: 131,
    mountings: ["wall"],
    operatingPoints: [
      { coolingW: 1500, heatingW: 1800, airflowM3h: 272, noiseDbA: 42 },
    ],
  });
  expect(product("innova-farna-big-2t")).toMatchObject({
    widthMm: 793,
    heightMm: 540,
    operatingPoints: [
      { coolingW: 2800, heatingW: 3060, airflowM3h: 422, noiseDbA: 41 },
    ],
  });
});

it("adds Innova DUCTO and DUCTO THIN, which were missing next to DUCTO MULTI", () => {
  const ducto = fanCoilCatalog.products.filter((p) => p.family === "Ducto");
  const thin = fanCoilCatalog.products.filter((p) => p.family === "Ducto THIN");
  expect(ducto).toHaveLength(5);
  expect(thin).toHaveLength(5);
  expect(product("innova-ducto-fnc-400")).toMatchObject({
    model: "FNC 400",
    widthMm: 590,
    heightMm: 240,
    depthMm: 695,
    mountings: ["wall", "ceiling"],
    operatingPoints: [
      { coolingW: 2940, heatingW: 3240, airflowM3h: 390, noiseDbA: 43 },
    ],
  });
  expect(product("innova-ducto-thin-fnc-1200")).toMatchObject({
    model: "FNC THIN 1200",
    widthMm: 1440,
    heightMm: 185,
    depthMm: 575,
    operatingPoints: [
      { coolingW: 3970, heatingW: 5360, airflowM3h: 870, noiseDbA: 49 },
    ],
  });
});

it("adds the ten Aermec FCZ four-pipe models published in the same sheet", () => {
  const four = fanCoilCatalog.products.filter(
    (p) => p.manufacturer === "Aermec" && p.family === "FCZ" && p.pipes === "4",
  );
  expect(four).toHaveLength(10);
  expect(product("aermec-fcz101")).toMatchObject({
    model: "FCZ101",
    widthMm: 640,
    heightMm: 486,
    depthMm: 220,
    mountings: ["wall", "ceiling"],
    operatingPoints: [
      {
        label: "Bassa",
        coolingW: 650,
        heatingW: 750,
        airflowM3h: 110,
        noiseDbA: 23,
      },
      {
        label: "Media",
        coolingW: 840,
        heatingW: 1010,
        airflowM3h: 160,
        noiseDbA: 30,
      },
      {
        label: "Alta",
        coolingW: 1000,
        heatingW: 1170,
        airflowM3h: 200,
        noiseDbA: 37,
      },
    ],
  });
  expect(product("aermec-fcz1001")).toMatchObject({
    widthMm: 1320,
    heightMm: 591,
    operatingPoints: [
      { coolingW: 5690, heatingW: 4850, airflowM3h: 900, noiseDbA: 48 },
      { coolingW: 6880, heatingW: 5560, airflowM3h: 1120, noiseDbA: 53 },
      { coolingW: 7620, heatingW: 6080, airflowM3h: 1300, noiseDbA: 58 },
    ],
  });
});

it("adds the recessed FCZ versions PR, POR and PPC published on page 2", () => {
  const pr = fanCoilCatalog.products.filter((p) => p.family === "FCZ PR");
  const por = fanCoilCatalog.products.filter((p) => p.family === "FCZ POR");
  const ppc = fanCoilCatalog.products.filter((p) => p.family === "FCZ PPC");
  expect(pr).toHaveLength(26);
  expect(por).toHaveLength(21);
  expect(ppc).toHaveLength(19);
  expect(product("aermec-fcz100pr")).toMatchObject({
    family: "FCZ PR",
    model: "FCZ100PR",
    pipes: "2",
    widthMm: 452,
    heightMm: 216,
    depthMm: 453,
    mountings: ["wall", "ceiling"],
    features: expect.arrayContaining(["Attacchi idraulici lato destro"]),
  });
  expect(product("aermec-fcz200por")).toMatchObject({
    family: "FCZ POR",
    model: "FCZ200POR",
  });
  expect(product("aermec-fcz100ppc")).toMatchObject({
    family: "FCZ PPC",
    model: "FCZ100PPC",
    features: expect.arrayContaining(["Depuratore Cold Plasma"]),
  });
  // Stesse prestazioni della versione base: il codice cambia, non la resa.
  expect(product("aermec-fcz100pr").operatingPoints).toEqual(
    product("aermec-fcz100p").operatingPoints,
  );
  expect(product("aermec-fcz100ppc").operatingPoints).toEqual(
    product("aermec-fcz100p").operatingPoints,
  );
});

it("adds the Olimpia Bi2 Air 1100/1400/1600 sizes from the January 2026 catalogue", () => {
  expect(product("olimpia-bi2-air-1100")).toMatchObject({
    family: "Bi2 Air",
    model: "SL AIR 1100 DC TR",
    widthMm: 1345,
    heightMm: 599,
    depthMm: 179,
    mountings: ["wall", "ceiling"],
    operatingPoints: [
      {
        label: "Bassa",
        coolingW: 2430,
        heatingW: 2600,
        airflowM3h: 460,
        noiseDbA: 30,
      },
      {
        label: "Media",
        coolingW: 3240,
        heatingW: 3400,
        airflowM3h: 610,
        noiseDbA: 41,
      },
      {
        label: "Alta",
        coolingW: 3850,
        heatingW: 4110,
        airflowM3h: 765,
        noiseDbA: 46,
      },
    ],
  });
  expect(product("olimpia-bi2-air-1600")).toMatchObject({
    widthMm: 1415,
    operatingPoints: [
      { coolingW: 3280, heatingW: 3280 },
      { coolingW: 4090, heatingW: 4160 },
      { coolingW: 4850, heatingW: 5050 },
    ],
  });
});
