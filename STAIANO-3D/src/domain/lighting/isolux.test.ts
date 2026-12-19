import { describe, expect, it } from "vitest";
import { peakIntensityCd, cosineExponent } from "./photometry";
import { computeIsolux, isoluxColor } from "./point-by-point";

const room = (w: number, h: number) => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];

describe("fotometria parametrica", () => {
  it("120° è lambertiana (n = 1) e il flusso torna", () => {
    expect(cosineExponent(120)).toBeCloseTo(1, 6);
    // Lambert: Φ = π·I0.
    expect(peakIntensityCd(1000, 120)).toBeCloseTo(1000 / Math.PI, 6);
  });
});

describe("punto per punto", () => {
  it("sotto un solo apparecchio: E = I0/h² mantenuto", () => {
    const field = computeIsolux({
      polygon: room(40, 40),
      ceilingM: 2.7,
      areaM2: 1600,
      perimeterM: 160,
      fixtures: [
        { x: 20.125, y: 20.125, elevationM: 2.7, lumens: 1000, beamDeg: 60 },
      ],
      interreflections: false,
      stepM: 0.25,
    });
    const col = Math.floor(20.125 / field.stepM);
    const nadir = field.values[col * field.cols + col];
    const h = 2.7 - 0.85;
    expect(nadir).toBeCloseTo(peakIntensityCd(1000 * 0.8, 60) / (h * h), 0);
  });

  it("la luce diretta conserva il flusso: ∫E dA ≈ Φ (locale molto grande)", () => {
    const field = computeIsolux({
      polygon: room(60, 60),
      ceilingM: 2.7,
      areaM2: 3600,
      perimeterM: 240,
      fixtures: [
        { x: 30.1, y: 30.1, elevationM: 2.7, lumens: 1000, beamDeg: 100 },
      ],
      interreflections: false,
      maintenanceFactor: 1,
      stepM: 0.25,
    });
    const total =
      [...field.values].reduce((sum, v) => sum + (Number.isNaN(v) ? 0 : v), 0) *
      field.stepM ** 2;
    expect(total).toBeGreaterThan(950);
    expect(total).toBeLessThanOrEqual(1005);
  });

  it("griglia regolare di faretti: uniformità plausibile e media vicina al metodo del flusso", () => {
    const fixtures = [] as {
      x: number;
      y: number;
      elevationM: number;
      lumens: number;
      beamDeg: number;
    }[];
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++)
        fixtures.push({
          x: 0.625 + i * 1.25,
          y: 0.667 + j * 1.333,
          elevationM: 2.7,
          lumens: 600,
          beamDeg: 100,
        });
    const field = computeIsolux({
      polygon: room(5, 4),
      ceilingM: 2.7,
      areaM2: 20,
      perimeterM: 18,
      fixtures,
    });
    expect(field.uniformity).toBeGreaterThan(0.5);
    expect(field.uniformity).toBeLessThanOrEqual(1);
    // Metodo del flusso (UF 0,73) a 12 apparecchi: ~210 lx. Il punto per punto non si scosta oltre il 20%.
    expect(field.meanLux).toBeGreaterThan(190);
    expect(field.meanLux).toBeLessThan(270);
    expect(field.maxLux).toBeGreaterThanOrEqual(field.meanLux);
  });

  it("celle fuori dal poligono sono NaN (pianta a L)", () => {
    const polygon = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 6 },
      { x: 0, y: 6 },
    ];
    const field = computeIsolux({
      polygon,
      ceilingM: 2.7,
      areaM2: 20,
      perimeterM: 24,
      fixtures: [{ x: 1, y: 1, elevationM: 2.7, lumens: 600 }],
    });
    const col = Math.floor(5 / field.stepM);
    const row = Math.floor(5 / field.stepM);
    expect(Number.isNaN(field.values[row * field.cols + col])).toBe(true);
  });
});

describe("scala colori", () => {
  it("è continua e saturata agli estremi", () => {
    expect(isoluxColor(0)).toEqual([30, 40, 120]);
    expect(isoluxColor(5)).toEqual([220, 60, 50]);
    const [r, g] = isoluxColor(1);
    expect(r).toBeCloseTo(130);
    expect(g).toBeCloseTo(210);
  });
});
