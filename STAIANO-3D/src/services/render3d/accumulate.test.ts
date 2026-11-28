import { describe, expect, it } from "vitest";
import {
  accumulateFrame,
  averageFrame,
  halton,
  sampleOffsets,
} from "./accumulate";

describe("accumulo dei campioni del render 3D", () => {
  it("genera i primi valori della sequenza di Halton", () => {
    expect([1, 2, 3, 4, 5].map((index) => halton(index, 2))).toEqual([
      0.5, 0.25, 0.75, 0.125, 0.625,
    ]);
    const base3 = [1, 2, 3, 4].map((index) => halton(index, 3));
    [1 / 3, 2 / 3, 1 / 9, 4 / 9].forEach((value, position) =>
      expect(base3[position]).toBeCloseTo(value, 12),
    );
  });

  it("rifiuta indici e basi non validi", () => {
    expect(() => halton(0, 2)).toThrow(/indice di Halton/);
    expect(() => halton(1.5, 2)).toThrow(/indice di Halton/);
    expect(() => halton(1, 1)).toThrow(/base di Halton/);
    expect(() => sampleOffsets(0)).toThrow(/numero di campioni/);
  });

  it("distribuisce gli offset nella griglia di un pixel con media nulla", () => {
    const count = 1024;
    const offsets = sampleOffsets(count);
    expect(offsets.length).toBe(count * 2);
    let sumX = 0;
    let sumY = 0;
    for (let index = 0; index < count; index++) {
      const x = offsets[index * 2];
      const y = offsets[index * 2 + 1];
      expect(x).toBeGreaterThanOrEqual(-0.5);
      expect(x).toBeLessThan(0.5);
      expect(y).toBeGreaterThanOrEqual(-0.5);
      expect(y).toBeLessThan(0.5);
      sumX += x;
      sumY += y;
    }
    expect(sumX / count).toBeCloseTo(0, 2);
    expect(sumY / count).toBeCloseTo(0, 2);
  });

  it("somma due fotogrammi raddrizzando le righe lette dal basso", () => {
    const width = 2;
    const height = 2;
    const sum = new Float32Array(width * height * 4);
    // Ordine di readPixels: riga 0 in basso, riga 1 in alto.
    const first = Uint8Array.from([
      10, 100, 200, 255, 20, 110, 210, 255, 30, 120, 220, 255, 40, 130, 230,
      255,
    ]);
    const second = Uint8Array.from([
      12, 102, 202, 7, 22, 112, 212, 7, 32, 122, 222, 7, 42, 132, 232, 7,
    ]);
    accumulateFrame(sum, first, width, height, true);
    accumulateFrame(sum, second, width, height, true);
    expect(Array.from(sum)).toEqual([
      62, 242, 442, 0, 82, 262, 462, 0, 22, 202, 402, 0, 42, 222, 422, 0,
    ]);
    // L'alpha non entra nella somma: la media resta opaca.
    expect(Array.from(averageFrame(sum, 2))).toEqual([
      31, 121, 221, 255, 41, 131, 231, 255, 11, 101, 201, 255, 21, 111, 211,
      255,
    ]);
  });

  it("conserva l'ordine delle righe quando flipY è falso", () => {
    const sum = new Float32Array(2 * 2 * 4);
    const frame = Uint8Array.from([
      10, 0, 0, 255, 20, 0, 0, 255, 30, 0, 0, 255, 40, 0, 0, 255,
    ]);
    accumulateFrame(sum, frame, 2, 2, false);
    expect(Array.from(averageFrame(sum, 1))).toEqual([
      10, 0, 0, 255, 20, 0, 0, 255, 30, 0, 0, 255, 40, 0, 0, 255,
    ]);
  });

  it("limita la media fra 0 e 255 e arrotonda", () => {
    const sum = Float32Array.from([-8, 510, 5.4, 12, 129.5, 254.6, -0.4, 0]);
    expect(Array.from(averageFrame(sum, 1))).toEqual([
      0, 255, 5, 255, 130, 255, 0, 255,
    ]);
    expect(Array.from(averageFrame(Float32Array.from([0, 200, 0, 0]), 4))).toEqual([
      0, 50, 0, 255,
    ]);
  });

  it("segnala dimensioni incoerenti", () => {
    const sum = new Float32Array(2 * 2 * 4);
    const frame = new Uint8Array(2 * 2 * 4);
    expect(() => accumulateFrame(new Float32Array(8), frame, 2, 2, false)).toThrow(
      /buffer di accumulo/,
    );
    expect(() => accumulateFrame(sum, new Uint8Array(4), 2, 2, false)).toThrow(
      /pixel letti/,
    );
    expect(() => accumulateFrame(sum, frame, 0, 2, false)).toThrow(
      /Dimensioni del fotogramma/,
    );
    expect(() => averageFrame(new Float32Array(6), 1)).toThrow(/pixel RGBA/);
    expect(() => averageFrame(sum, 0)).toThrow(/numero di campioni/);
  });
});
