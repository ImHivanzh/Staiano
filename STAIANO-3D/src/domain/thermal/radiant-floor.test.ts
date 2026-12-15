import { expect, it } from "vitest";
import { designRadiantFloor } from "./radiant-floor";
import type { RadiantFloorInput } from "./radiant-floor";

it("caso nominale fattibile con i valori di default", () => {
  const design = designRadiantFloor({ areaM2: 20, requiredPowerW: 1000 });
  expect(design.activeAreaM2).toBeCloseTo(18, 6);
  expect(design.requiredHeatFluxWm2).toBeCloseTo(55.56, 1);
  expect(design.surfaceTempC).toBeCloseTo(25.27, 1);
  expect(design.meanWaterTempRequiredC).toBeCloseTo(30.83, 1);
  expect(design.supplyTempRequiredC).toBeCloseTo(33.33, 1);
  expect(design.availableMeanWaterTempC).toBeCloseTo(32.5, 6);
  expect(design.availablePowerW).toBeGreaterThan(1000);
  expect(design.availablePowerW).toBeCloseTo(1162, 0);
  expect(design.pipeSpacingMm).toBe(150);
  expect(design.totalPipeLengthM).toBeCloseTo(120, 6);
  expect(design.circuits).toBe(2);
  expect(design.circuitLengthM).toBeCloseTo(60, 6);
  expect(design.circuitAreaM2).toBeCloseTo(9, 6);
  expect(design.flowPerCircuitLmin).toBeCloseTo(1.433, 2);
  expect(design.totalFlowLmin).toBeCloseTo(2.867, 2);
  expect(design.waterDeltaTK).toBeCloseTo(5, 6);
  expect(design.feasible).toBe(true);
  expect(design.warnings).toEqual([]);
});

it("infattibile quando la potenza disponibile non basta alle temperature impostate", () => {
  const design = designRadiantFloor({ areaM2: 20, requiredPowerW: 2000 });
  expect(design.feasible).toBe(false);
  expect(design.warnings.length).toBeGreaterThan(0);
  expect(design.availablePowerW).toBeLessThan(2000);
  expect(design.supplyTempRequiredC).toBeGreaterThan(35);
  expect(design.meanWaterTempRequiredC).toBeGreaterThan(
    design.availableMeanWaterTempC,
  );
});

it("infattibile sopra il limite di temperatura superficiale", () => {
  const design = designRadiantFloor({ areaM2: 20, requiredPowerW: 2000 });
  expect(design.surfaceTempC).toBeGreaterThan(29);
  expect(design.feasible).toBe(false);
  expect(design.warnings.some((warning) => /superficiale/.test(warning))).toBe(
    true,
  );

  const limited = designRadiantFloor({
    areaM2: 20,
    requiredPowerW: 1000,
    maxSurfaceTempC: 24,
  });
  expect(limited.feasible).toBe(false);
  expect(
    limited.warnings.some((warning) => /superficiale/.test(warning)),
  ).toBe(true);
  expect(limited.availablePowerW).toBeCloseTo(8.92 * 4 ** 1.1 * 18, 6);
});

it("rispetta lo spacing manuale e la lunghezza massima dei circuiti", () => {
  const design = designRadiantFloor({
    areaM2: 20,
    requiredPowerW: 1000,
    pipeSpacingMm: 200,
  });
  expect(design.pipeSpacingMm).toBe(200);
  expect(design.totalPipeLengthM).toBeCloseTo(18 / 0.2, 6);
  expect(design.circuits).toBe(Math.max(1, Math.ceil(90 / 100)));

  const shortCircuits = designRadiantFloor({
    areaM2: 20,
    requiredPowerW: 1000,
    maxCircuitLengthM: 50,
  });
  expect(shortCircuits.circuits).toBe(
    Math.ceil(shortCircuits.totalPipeLengthM / 50),
  );
  expect(shortCircuits.circuitLengthM).toBeLessThanOrEqual(50);
});

it("conteggia mandata e ritorno al collettore per ogni circuito", () => {
  const design = designRadiantFloor({ areaM2: 20, requiredPowerW: 1000, pipeSpacingMm: 200, connectionLengthPerCircuitM: 15 });
  expect(design.circuits).toBe(2);
  expect(design.totalPipeLengthM).toBeCloseTo(120);
  expect(design.circuitLengthM).toBeCloseTo(60);
  expect(() => designRadiantFloor({ areaM2: 20, requiredPowerW: 1000, connectionLengthPerCircuitM: 100 })).toThrow(/collegamento/i);
  expect(() => designRadiantFloor({ areaM2: 20, requiredPowerW: 1000, connectionLengthPerCircuitM: -1 })).toThrow(/collegamento/i);
});

it("mantiene le invarianti su portate e potenza disponibile", () => {
  const design = designRadiantFloor({ areaM2: 20, requiredPowerW: 1000 });
  expect(design.flowPerCircuitLmin * design.circuits).toBeCloseTo(
    design.totalFlowLmin,
    6,
  );

  const hotterSupply = designRadiantFloor({
    areaM2: 20,
    requiredPowerW: 1000,
    supplyTempC: 40,
  });
  expect(hotterSupply.availablePowerW).toBeGreaterThan(design.availablePowerW);
});

it("con resistenza nulla la temperatura media richiesta coincide con la superficie", () => {
  const design = designRadiantFloor({
    areaM2: 20,
    requiredPowerW: 1000,
    pipeToSurfaceResistanceM2KperW: 0,
  });
  expect(design.meanWaterTempRequiredC).toBeCloseTo(design.surfaceTempC, 9);
  // La superficie è limitata a 29 °C anche con acqua più calda.
  expect(design.availablePowerW).toBeCloseTo(8.92 * 9 ** 1.1 * 18, 6);
  expect(design.feasible).toBe(false);
  expect(design.warnings.some((warning) => /a regime/.test(warning))).toBe(true);
});

it("con temperatura media disponibile sotto l'interno la potenza disponibile e' nulla", () => {
  const design = designRadiantFloor({
    areaM2: 20,
    requiredPowerW: 1000,
    indoorTempC: 20,
    supplyTempC: 21,
    returnTempC: 0,
  });
  expect(design.availableMeanWaterTempC).toBeCloseTo(10.5, 6);
  expect(design.availablePowerW).toBe(0);
  expect(design.feasible).toBe(false);
  expect(design.warnings.length).toBeGreaterThan(0);
});

it("seleziona lo spacing automatico ai confini esatti del flusso termico", () => {
  const cases: Array<[number, number]> = [
    [10, 250],
    [30, 250],
    [30.01, 200],
    [45, 200],
    [45.01, 150],
    [70, 150],
    [70.01, 100],
    [120, 100],
  ];
  for (const [heatFluxWm2, expectedSpacingMm] of cases) {
    const design = designRadiantFloor({
      areaM2: 10,
      requiredPowerW: heatFluxWm2 * 10,
      activeAreaFraction: 1,
    });
    expect(design.requiredHeatFluxWm2).toBeCloseTo(heatFluxWm2, 6);
    expect(design.pipeSpacingMm).toBe(expectedSpacingMm);
  }
});

it("ai confini di superficie, temperatura media e potenza resta fattibile", () => {
  const nominal = designRadiantFloor({ areaM2: 20, requiredPowerW: 1000 });

  const surfaceBoundary = designRadiantFloor({
    areaM2: 20,
    requiredPowerW: 1000,
    maxSurfaceTempC: nominal.surfaceTempC,
    supplyTempC: nominal.meanWaterTempRequiredC + 2.5,
    returnTempC: nominal.meanWaterTempRequiredC - 2.5,
  });
  expect(surfaceBoundary.feasible).toBe(true);
  expect(surfaceBoundary.warnings).toEqual([]);

  const meanTempBoundary = designRadiantFloor({
    areaM2: 20,
    requiredPowerW: 1000,
    supplyTempC: nominal.meanWaterTempRequiredC + 2.5,
    returnTempC: nominal.meanWaterTempRequiredC - 2.5,
  });
  expect(meanTempBoundary.feasible).toBe(true);
  expect(meanTempBoundary.warnings).toEqual([]);

  const powerBoundary = designRadiantFloor({
    areaM2: 20,
    requiredPowerW: nominal.availablePowerW,
  });
  expect(powerBoundary.availablePowerW).toBeCloseTo(
    nominal.availablePowerW,
    6,
  );
  expect(powerBoundary.feasible).toBe(true);
  expect(powerBoundary.warnings).toEqual([]);
});

it("feasible coincide con l'assenza di warning in casi fattibili, infattibili e di confine", () => {
  const nominal = designRadiantFloor({ areaM2: 20, requiredPowerW: 1000 });
  const cases: RadiantFloorInput[] = [
    { areaM2: 20, requiredPowerW: 1000 },
    { areaM2: 20, requiredPowerW: 1000, maxSurfaceTempC: 24 },
    { areaM2: 20, requiredPowerW: 1500 },
    { areaM2: 20, requiredPowerW: 2000 },
    { areaM2: 20, requiredPowerW: 1000, maxSurfaceTempC: nominal.surfaceTempC },
    { areaM2: 20, requiredPowerW: nominal.availablePowerW },
    {
      areaM2: 20,
      requiredPowerW: 1000,
      pipeToSurfaceResistanceM2KperW: 0,
    },
    {
      areaM2: 20,
      requiredPowerW: 1000,
      supplyTempC: 21,
      returnTempC: 0,
    },
  ];
  for (const input of cases) {
    const design = designRadiantFloor(input);
    expect(design.feasible).toBe(design.warnings.length === 0);
  }
});

it("con input estremi finiti non produce mai output non finiti", () => {
  const tinyResistance = designRadiantFloor({
    areaM2: 20,
    requiredPowerW: 1000,
    pipeToSurfaceResistanceM2KperW: 1e-320,
  });
  for (const value of Object.values(tinyResistance)) {
    if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
  }
  const zeroResistancePower = 8.92 * 9 ** 1.1 * 18;
  expect(
    Math.abs(tinyResistance.availablePowerW - zeroResistancePower) /
      zeroResistancePower,
  ).toBeLessThan(1e-6);
  expect(tinyResistance.feasible).toBe(false);

  expect(() =>
    designRadiantFloor({
      areaM2: 20,
      requiredPowerW: 1000,
      pipeSpacingMm: Number.MIN_VALUE,
    }),
  ).toThrow(/fuori intervallo/i);
  expect(() =>
    designRadiantFloor({
      areaM2: 20,
      requiredPowerW: 1000,
      maxCircuitLengthM: Number.MIN_VALUE,
    }),
  ).toThrow(/fuori intervallo/i);
  expect(() =>
    designRadiantFloor({
      areaM2: Number.MIN_VALUE,
      requiredPowerW: 1000,
    }),
  ).toThrow(/fuori intervallo/i);
});

it("lancia errori per gli ingressi non validi", () => {
  const base = { areaM2: 20, requiredPowerW: 1000 };
  for (const value of [0, -1, NaN, Infinity]) {
    expect(() => designRadiantFloor({ ...base, areaM2: value })).toThrow(
      /superficie/i,
    );
    expect(() =>
      designRadiantFloor({ ...base, requiredPowerW: value }),
    ).toThrow(/potenza/i);
    expect(() =>
      designRadiantFloor({ ...base, maxCircuitLengthM: value }),
    ).toThrow(/circuito/i);
  }
  expect(() =>
    designRadiantFloor({ ...base, supplyTempC: 30, returnTempC: 30 }),
  ).toThrow(/mandata/i);
  expect(() =>
    designRadiantFloor({ ...base, supplyTempC: 30, returnTempC: 35 }),
  ).toThrow(/mandata/i);
  expect(() => designRadiantFloor({ ...base, indoorTempC: 35 })).toThrow(
    /interna/i,
  );
  for (const value of [NaN, Infinity, -Infinity]) {
    expect(() => designRadiantFloor({ ...base, indoorTempC: value })).toThrow(
      /finite/i,
    );
    expect(() => designRadiantFloor({ ...base, supplyTempC: value })).toThrow(
      /finite/i,
    );
    expect(() => designRadiantFloor({ ...base, returnTempC: value })).toThrow(
      /finite/i,
    );
    expect(() =>
      designRadiantFloor({ ...base, maxSurfaceTempC: value }),
    ).toThrow(/finite/i);
  }
  for (const value of [0, 1.5, NaN, Infinity]) {
    expect(() =>
      designRadiantFloor({ ...base, activeAreaFraction: value }),
    ).toThrow(/attiva/i);
  }
  for (const value of [-0.01, NaN, Infinity, -Infinity]) {
    expect(() =>
      designRadiantFloor({ ...base, pipeToSurfaceResistanceM2KperW: value }),
    ).toThrow(/resistenza/i);
  }
  for (const value of [0, -100, NaN, Infinity]) {
    expect(() => designRadiantFloor({ ...base, pipeSpacingMm: value })).toThrow(
      /passo/i,
    );
  }
});

