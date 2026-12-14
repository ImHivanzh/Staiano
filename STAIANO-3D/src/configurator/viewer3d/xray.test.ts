import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { collect } from "./XrayController";
import {
  XRAY_STEP_MS,
  XRAY_TAG,
  XRAY_TARGET,
  easeOutCubic,
  staggerDelayMs,
  xrayOpacity,
  xrayStageProgress,
} from "./xray";

describe("easeOutCubic", () => {
  it("parte da 0, passa da 0.875 a metà e arriva a 1", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875);
    expect(easeOutCubic(1)).toBe(1);
  });

  it("limita fuori dall'intervallo", () => {
    expect(easeOutCubic(-2)).toBe(0);
    expect(easeOutCubic(3)).toBe(1);
  });
});

describe("xrayStageProgress", () => {
  it("resta a zero prima del ritardo, avanza durante, si ferma a uno", () => {
    expect(xrayStageProgress(0, 100, 200)).toBe(0);
    expect(xrayStageProgress(99, 100, 200)).toBe(0);
    expect(xrayStageProgress(200, 100, 200)).toBeCloseTo(0.5);
    expect(xrayStageProgress(400, 100, 200)).toBe(1);
  });

  it("senza durata è uno scatto: zero prima del ritardo, uno dopo", () => {
    expect(xrayStageProgress(10, 50, 0)).toBe(0);
    expect(xrayStageProgress(50, 50, 0)).toBe(1);
  });
});

describe("staggerDelayMs", () => {
  it("i controsoffitti non sono scaglionati", () => {
    expect(staggerDelayMs("ceiling", 0, 10)).toBe(0);
    expect(staggerDelayMs("ceiling", 9, 10)).toBe(0);
  });

  it("cresce con l'ordine e non supera il passo", () => {
    const delays = [0, 1, 2, 3, 4].map((order) =>
      staggerDelayMs("wall", order, 4),
    );
    expect(delays).toEqual([...delays].sort((a, b) => a - b));
    expect(Math.max(...delays)).toBe(XRAY_STEP_MS);
    expect(staggerDelayMs("system", 4, 4)).toBe(XRAY_STEP_MS);
    expect(staggerDelayMs("system", 2, 4)).toBeCloseTo(XRAY_STEP_MS / 2);
  });

  it("non divide per zero", () => {
    expect(staggerDelayMs("wall", 3, 0)).toBe(0);
    expect(staggerDelayMs("system", 0, 0)).toBe(0);
    expect(Number.isFinite(staggerDelayMs("wall", 1, 0))).toBe(true);
  });
});

describe("xrayOpacity", () => {
  it("torna il valore di partenza a inizio e quello finale alla fine", () => {
    expect(xrayOpacity(1, 0.14, 0)).toBe(1);
    expect(xrayOpacity(1, 0.14, 1)).toBeCloseTo(0.14);
    expect(xrayOpacity(0.38, 0.95, 0.5)).toBeCloseTo(0.665);
  });

  it("regge progressi fuori intervallo", () => {
    expect(xrayOpacity(1, 0.14, -1)).toBe(1);
    expect(xrayOpacity(1, 0.14, 2)).toBeCloseTo(0.14);
  });
});

describe("collect", () => {
  it("il tag più interno vince: pannelli cassa 'ceiling' dentro il gruppo impianto", () => {
    const scene = new THREE.Scene();
    const system = new THREE.Group();
    system.userData[XRAY_TAG] = "system";
    const ceiling = new THREE.Group();
    ceiling.userData[XRAY_TAG] = "ceiling";
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial(),
    );
    const plenum = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.5, 0.5),
      new THREE.MeshStandardMaterial(),
    );
    ceiling.add(panel);
    system.add(ceiling, plenum);
    scene.add(system);

    const entries = collect(scene);
    expect(entries).toHaveLength(2);
    expect(entries.find((e) => e.mesh === panel)?.kind).toBe("ceiling");
    expect(entries.find((e) => e.mesh === plenum)?.kind).toBe("system");
  });
});

describe("XRAY_TARGET", () => {
  it("mantiene i valori attesi per pareti, soffitti e impianto", () => {
    expect(XRAY_TARGET).toEqual({
      wall: { opacity: 0.14, depthWrite: false, castShadow: false },
      ceiling: { opacity: 0.08, depthWrite: false, castShadow: false },
      system: { opacity: 0.95, depthWrite: true, castShadow: true },
    });
  });
});
