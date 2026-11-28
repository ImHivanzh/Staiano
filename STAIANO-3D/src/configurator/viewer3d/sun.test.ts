import { describe, expect, it } from "vitest";
import {
  DEFAULT_SUN_SETTINGS,
  SEASONS,
  clockLabel,
  skyColors,
  solarPosition,
  sunCaption,
  sunElevation,
  sunLight,
  type SunSettings,
} from "./sun";

const at = (overrides: Partial<SunSettings> = {}): SunSettings => ({
  hour: 12,
  dayOfYear: 80,
  latitude: 41.9,
  northDeg: 0,
  ...overrides,
});

/** Rosso meno blu: positivo = colore caldo. */
const luma = (hex: string) => {
  const value = parseInt(hex.slice(1), 16);
  return ((value >> 16) & 255) - (value & 255);
};

describe("solarPosition", () => {
  it("mette il sole a sud e in alto all'equinozio di mezzogiorno", () => {
    const sun = solarPosition(at());
    expect(sun.elevationDeg).toBeGreaterThan(47.1);
    expect(sun.elevationDeg).toBeLessThan(49.1);
    expect(Math.abs(sun.azimuthDeg - 180)).toBeLessThanOrEqual(2);
  });

  it("alza il solstizio d'estate di circa 47° rispetto all'inverno", () => {
    const summer = solarPosition(at({ dayOfYear: 172 }));
    const winter = solarPosition(at({ dayOfYear: 355 }));
    expect(summer.elevationDeg - winter.elevationDeg).toBeCloseTo(46.9, 0);
  });

  it("sorge a est alle 6 con elevazione nulla all'equinozio", () => {
    const sun = solarPosition(at({ hour: 6 }));
    expect(Math.abs(sun.elevationDeg)).toBeLessThanOrEqual(2);
    expect(Math.abs(sun.azimuthDeg - 90)).toBeLessThanOrEqual(3);
  });

  it("restituisce una direzione unitaria", () => {
    for (const hour of [0, 4.5, 6, 12, 17.25, 24]) {
      for (const dayOfYear of [1, 80, 172, 265, 355]) {
        const [dx, dy, dz] = solarPosition(at({ hour, dayOfYear })).direction;
        expect(Math.hypot(dx, dy, dz)).toBeCloseTo(1, 6);
        expect(dy).toBeGreaterThan(0);
      }
    }
  });

  it("ruota la direzione di scena di northDeg lasciando l'azimuth geografico", () => {
    const east = solarPosition(at({ hour: 6 }));
    const northEast = solarPosition(at({ hour: 6, northDeg: 90 }));
    // alle 6 il sole è a est: +X. Ruotando il nord di 90° la stessa ora cade a sud: +Z.
    expect(Math.abs(east.direction[0] - 1)).toBeLessThan(0.01);
    expect(Math.abs(east.direction[2])).toBeLessThan(0.01);
    expect(Math.abs(northEast.direction[0])).toBeLessThan(0.01);
    expect(northEast.direction[2]).toBeGreaterThan(0.99);
    expect(northEast.azimuthDeg).toBeCloseTo(east.azimuthDeg, 6);
  });
});

describe("sunLight e skyColors", () => {
  it("scalda il colore del sole in basso e lo raffredda in alto", () => {
    const low = sunLight(at({ hour: 6 }));
    const high = sunLight(at({ hour: 12, dayOfYear: 172 }));
    expect(low.elevationDeg).toBeLessThan(2);
    expect(high.elevationDeg).toBeGreaterThan(45);
    expect(luma(low.color)).toBeGreaterThan(luma(high.color));
    expect(low.color).toBe("#ff9d5c");
    expect(high.color).toBe("#fff2dc");
  });

  it("cresce l'intensità con l'elevazione", () => {
    const intensities = [3, 5, 7, 9, 10, 11, 12].map(
      (hour) => sunLight(at({ hour, dayOfYear: 172 })).intensity,
    );
    expect(intensities[0]).toBe(1);
    expect(intensities[intensities.length - 1]).toBeCloseTo(3.2, 6);
    intensities.forEach((value, i) => {
      if (i > 0) expect(value).toBeGreaterThanOrEqual(intensities[i - 1]);
    });
  });

  it("passa dal cielo di tramonto a quello diurno", () => {
    expect(skyColors(-10)).toEqual({
      horizon: "#f2c39c",
      zenith: "#7d9fc4",
      glow: "#ffb27a",
    });
    expect(skyColors(60)).toEqual({
      horizon: "#dde6ea",
      zenith: "#a9c6e2",
      glow: "#fff1d2",
    });
    expect(luma(skyColors(2).horizon)).toBeGreaterThan(
      luma(skyColors(25).horizon),
    );
  });
});

describe("validazione", () => {
  it("rifiuta i valori fuori intervallo", () => {
    for (const bad of [
      { hour: -0.1 },
      { hour: 24.1 },
      { dayOfYear: 0 },
      { dayOfYear: 366 },
      { latitude: -66.1 },
      { latitude: 66.1 },
      { northDeg: -1 },
      { northDeg: 360.1 },
      { hour: Number.NaN },
    ]) {
      expect(() => solarPosition(at(bad))).toThrow(/non valid/);
    }
    expect(() =>
      solarPosition(
        at({ hour: 0, dayOfYear: 1, latitude: -66, northDeg: 360 }),
      ),
    ).not.toThrow();
  });
});

describe("costanti", () => {
  it("espone i default di mezzogiorno al solstizio d'estate a 41.9°", () => {
    expect(DEFAULT_SUN_SETTINGS).toEqual({
      hour: 12,
      dayOfYear: 172,
      latitude: 41.9,
      northDeg: 0,
    });
    expect(SEASONS.map((season) => season.id)).toEqual([
      "primavera",
      "estate",
      "autunno",
      "inverno",
    ]);
  });
});

describe("interfaccia", () => {
  it("mostra l'ora al quarto d'ora", () => {
    expect(clockLabel(8)).toBe("08:00");
    expect(clockLabel(18.25)).toBe("18:15");
    expect(clockLabel(0)).toBe("00:00");
    expect(clockLabel(24)).toBe("00:00");
  });

  it("restituisce l'elevazione senza far cadere la scena", () => {
    expect(sunElevation(null)).toBeNull();
    expect(
      sunElevation({ ...DEFAULT_SUN_SETTINGS, hour: Number.NaN }),
    ).toBeNull();
    expect(sunElevation(DEFAULT_SUN_SETTINGS)).toBeCloseTo(71.5, 1);
  });

  it("non annuncia un sole sopra l'orizzonte quando è già tramontato", () => {
    expect(sunCaption(DEFAULT_SUN_SETTINGS)).toBe("Sole 72° sopra l'orizzonte");
    // 23:00 d'inverno: il sole è sotto l'orizzonte ma la scena resta illuminata.
    expect(sunCaption(at({ hour: 23, dayOfYear: 355 }))).toBe(
      "Sole sotto l'orizzonte",
    );
    expect(sunCaption(null)).toBeNull();
    expect(
      sunCaption({ ...DEFAULT_SUN_SETTINGS, hour: Number.NaN }),
    ).toBeNull();
  });
});
