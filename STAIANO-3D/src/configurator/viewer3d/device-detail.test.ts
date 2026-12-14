import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { radiatorProducts } from "@/domain/catalogs/radiators";
import type { Project } from "@/schemas/project";
import {
  linearTerminalSlots,
  radiatorConnectionXs,
  radiatorDetail,
  radiatorHardwareStubs,
  slotOnlyBacking,
  slotOnlyCeilingWalls,
  type DetailPart,
} from "./device-detail";
import { edlsWhiteCavityFinish } from "./EdlsWhiteCavity";

const geometries = {
  tubes: new THREE.CylinderGeometry(1, 1, 1, 12),
  caps: new THREE.SphereGeometry(1, 12, 8),
  headers: new THREE.CylinderGeometry(1, 1, 1, 12),
  sections: new RoundedBoxGeometry(1, 1, 1, 2, 0.12),
  bars: new THREE.BoxGeometry(1, 1, 1),
  fins: new THREE.BoxGeometry(1, 1, 1),
  plugs: new THREE.CylinderGeometry(1, 1, 1, 12),
  mirrors: new THREE.PlaneGeometry(1, 1),
};

function boundsOf(parts: DetailPart[], geometry: THREE.BufferGeometry) {
  const bounds = new THREE.Box3();
  const transform = new THREE.Object3D();
  for (const part of parts) {
    transform.position.set(...part.position);
    transform.scale.set(...part.scale);
    transform.rotation.set(...(part.rotation ?? [0, 0, 0]));
    transform.updateMatrix();
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++)
      bounds.expandByPoint(
        new THREE.Vector3()
          .fromBufferAttribute(position, i)
          .applyMatrix4(transform.matrix),
      );
  }
  return bounds;
}

describe("mesh dei radiatori e ingombri di catalogo", () => {
  it("distinguishes Charleston welded heads and Global flat fronts, Oscar Tondo included", () => {
    for (const variant of radiatorProducts.filter(
      (p) =>
        p.manufacturer === "Global" ||
        (p.manufacturer === "Zehnder" && p.columns),
    )) {
      const item = {
        ...variant,
        elements: 10,
        widthMm: variant.pitchMm * 10 + variant.widthAdditionMm,
      };
      const detail = radiatorDetail(item, variant);
      if (variant.manufacturer === "Zehnder") {
        expect(detail.sections, variant.id).toHaveLength(20);
        expect(detail.tubes).toHaveLength(10 * variant.columns!);
      } else {
        expect(detail.fins).toHaveLength(20);
        expect(detail.caps).toHaveLength(0);
        const fronts = detail.sections.filter((p) => p.scale[2] === 0.016);
        expect(fronts).toHaveLength(10);
        expect(
          fronts.every((p) => p.scale[0] >= (variant.pitchMm - 2) / 1000),
        ).toBe(true);
      }
    }
  });
  it("reconstructs every Nova with its documented profile count, double rows and fins", () => {
    const products = radiatorProducts.filter(
      (p) => p.manufacturer === "Zehnder" && p.family.startsWith("Nova Easy"),
    );
    expect(products).toHaveLength(32);
    for (const variant of products) {
      const item = {
        ...variant,
        elements: 1,
        widthMm: variant.pitchMm,
      };
      const detail = radiatorDetail(item, variant);
      const count = Number(variant.widthNote.match(/(\d+) tubi verticali/)![1]);
      const double = /ZNVV|ZNVLV/.test(variant.code!);
      expect(detail.sections, variant.id).toHaveLength(
        count * (double ? 2 : 1),
      );
      expect(new Set(detail.sections.map((p) => p.position[0])).size).toBe(
        count,
      );
      expect(new Set(detail.sections.map((p) => p.position[2])).size).toBe(
        double ? 2 : 1,
      );
      expect(detail.fins.length > 0).toBe(/ZNVL/.test(variant.code!));
      expect(detail.headers).toHaveLength(2);
    }
  });
  it("reconstructs Lazzarini tube counts and the reversible Garda side collector pair", () => {
    const counts: Record<number, number> = {
      700: 17,
      1132: 25,
      1708: 35,
      690: 14,
      803: 17,
      1110: 22,
      1230: 25,
      1420: 28,
      1703: 35,
    };
    const products = radiatorProducts.filter(
      (p) =>
        p.manufacturer === "Lazzarini" && /^(Garda|Sanremo) /.test(p.family),
    );
    expect(products).toHaveLength(57);
    for (const variant of products) {
      const item = {
        ...variant,
        elements: 1,
        widthMm: variant.pitchMm,
      };
      const detail = radiatorDetail(item, variant);
      expect(
        detail.tubes.filter((p) => !!p.rotation),
        variant.id,
      ).toHaveLength(counts[variant.heightMm]);
      expect(detail.tubes).toHaveLength(counts[variant.heightMm] + 2);
      if (variant.family.startsWith("Garda ")) {
        const xs = radiatorConnectionXs(item, variant);
        expect(xs[1] - xs[0]).toBeCloseTo(0.05, 8);
        expect(xs[0]).toBeGreaterThan(0);
        expect(detail.tubes.slice(0, 2).map((p) => p.position[0])).toEqual(xs);
      }
      if (variant.family.startsWith("Sanremo ")) {
        // Collettore a D scheda p.2: 30 mm fronte × 40 mm profondità = depthMm di catalogo.
        for (const tube of detail.tubes.slice(0, 2)) {
          expect(tube.scale[0] * 2000, variant.id).toBeCloseTo(30, 6);
          expect(tube.scale[2] * 2000, variant.id).toBeCloseTo(
            variant.depthMm,
            6,
          );
        }
      }
    }
  });
  it.each([2, 3, 4, 5, 6])(
    "Ardesia %i colonne uses the documented 25 mm tubes and 46 mm element pitch",
    (columns) => {
      const variant = radiatorProducts.find(
        (v) =>
          v.manufacturer === "Cordivari" &&
          v.family === `Ardesia ${columns} colonne` &&
          v.heightMm === 600,
      )!;
      const item = {
        manufacturer: variant.manufacturer,
        family: variant.family,
        elements: 10,
        widthMm: 10 * variant.pitchMm + variant.widthAdditionMm,
        heightMm: variant.heightMm,
        depthMm: variant.depthMm,
      } as Project["radiators"][number];
      const detail = radiatorDetail(item, variant);
      expect(
        detail.plugs.every(
          (plug) =>
            Math.abs(plug.position[1] - variant.interaxisMm / 2000) < 1e-8,
        ),
      ).toBe(true);
      expect(
        detail.plugs.every(
          (plug) =>
            Math.abs(
              Math.abs(plug.position[0]) - (10 * variant.pitchMm) / 2000,
            ) < 1e-8,
        ),
      ).toBe(true);
      // Corpo GLB n×46 + tappi: ingombro reso = larghezza di catalogo n×46+24.
      const plugBounds = boundsOf(detail.plugs, geometries.plugs);
      expect(
        (plugBounds.max.x - plugBounds.min.x) * 1000,
        `Ardesia ${columns} colonne`,
      ).toBeCloseTo(10 * variant.pitchMm + variant.widthAdditionMm, 6);
      expect(plugBounds.max.x * 1000).toBeCloseTo(
        (10 * variant.pitchMm + variant.widthAdditionMm) / 2,
        6,
      );
      expect(detail.tubes).toHaveLength(10 * columns);
      expect(
        detail.tubes.every(
          (part) =>
            Math.abs(part.scale[0] * 2000 - 25) < 1e-7 &&
            Math.abs(part.scale[2] * 2000 - 25) < 1e-7,
        ),
      ).toBe(true);
      const x = [...new Set(detail.tubes.map((part) => part.position[0]))].sort(
        (a, b) => a - b,
      );
      const z = [...new Set(detail.tubes.map((part) => part.position[2]))].sort(
        (a, b) => a - b,
      );
      for (let i = 1; i < x.length; i++)
        expect((x[i] - x[i - 1]) * 1000).toBeCloseTo(46, 6);
      for (let i = 1; i < z.length; i++)
        expect((z[i] - z[i - 1]) * 1000).toBeCloseTo(41, 6);
    },
  );

  it("centres Living vertical plugs on the catalogue collector axis (interaxis/2)", () => {
    for (const family of ["Alice 18 verticale", "Rosy verticale"]) {
      const variant = radiatorProducts.find(
        (v) =>
          v.manufacturer === "Cordivari" &&
          v.family === family &&
          v.heightMm === 1200,
      )!;
      expect(variant, family).toBeDefined();
      const elements = variant.commercialElementCounts[0];
      const item = {
        manufacturer: variant.manufacturer,
        family: variant.family,
        elements,
        widthMm: variant.pitchMm * elements + variant.widthAdditionMm,
        heightMm: variant.heightMm,
        depthMm: variant.depthMm,
      } as Project["radiators"][number];
      const detail = radiatorDetail(item, variant);
      expect(detail.plugs, family).toHaveLength(2);
      for (const plug of detail.plugs) {
        // Centro tappo sull'asse collettore da scheda, entro 0,01 mm.
        expect(Math.abs(plug.position[1] * 1000 - variant.interaxisMm / 2), family).toBeLessThan(0.01);
        expect(plug.position[0]).not.toBe(0);
      }
    }
  });

  it("uses the documented 4/6 vertical profiles and central mirror for every Empoli finish", () => {
    for (const variant of radiatorProducts.filter(
      (v) => v.manufacturer === "Lazzarini" && v.family.startsWith("Empoli "),
    )) {
      const item = {
        family: variant.family,
        manufacturer: variant.manufacturer,
        elements: 1,
        widthMm: variant.pitchMm,
        heightMm: variant.heightMm,
        depthMm: variant.depthMm,
      } as Project["radiators"][number];
      const detail = radiatorDetail(item, variant);
      expect(detail.sections).toHaveLength(variant.pitchMm === 600 ? 4 : 6);
      expect(
        detail.sections.every(
          (part) => part.scale[0] === 0.07 && part.scale[2] === 0.011,
        ),
      ).toBe(true);
      expect(detail.tubes).toHaveLength(0);
      expect(detail.mirrors).toHaveLength(1);
      expect(detail.mirrors[0].scale[0]).toBeCloseTo(0.3);
      // Coppia centrale scheda p.2: N3 = 50 mm centrata sotto lo specchio.
      expect(radiatorConnectionXs(item, variant), variant.id).toEqual([
        -0.025, 0.025,
      ]);
      const stubs = radiatorHardwareStubs(item, variant);
      expect(
        [...new Set(stubs.filter((s) => s.axis === "y").map((s) => s.x))].sort(
          (a, b) => a - b,
        ),
        variant.id,
      ).toEqual([-0.025, 0.025]);
    }
    // Garda scheda p.2: 4×1/2" — coppia In/Out in basso + coppia in asse ai collettori in alto.
    for (const variant of radiatorProducts.filter(
      (v) => v.manufacturer === "Lazzarini" && v.family.startsWith("Garda "),
    )) {
      const item = {
        family: variant.family,
        manufacturer: variant.manufacturer,
        elements: 1,
        widthMm: variant.pitchMm,
        heightMm: variant.heightMm,
        depthMm: variant.depthMm,
      } as Project["radiators"][number];
      const stubs = radiatorHardwareStubs(item, variant);
      const xs = radiatorConnectionXs(item, variant);
      const vertical = stubs.filter((s) => s.axis === "y");
      expect(vertical, variant.id).toHaveLength(4);
      expect(vertical.map((s) => s.x), variant.id).toEqual([...xs, ...xs]);
      const h = item.heightMm / 1000;
      expect(vertical[0].y, variant.id).toBeCloseTo(-h / 2 + 0.008, 12);
      expect(vertical[2].y, variant.id).toBeCloseTo(h / 2 - 0.008, 12);
    }
  });
  it("draws Cordivari Tamara as separate oval tubes without round collectors, as in the photo", () => {
    const variants = radiatorProducts.filter(
      (p) => p.family === "Tamara verticale",
    );
    expect(variants.length).toBeGreaterThan(0);
    for (const variant of variants) {
      const elements = variant.commercialElementCounts[0];
      const item = {
        manufacturer: variant.manufacturer,
        family: variant.family,
        elements,
        widthMm: variant.pitchMm * elements + variant.widthAdditionMm,
        heightMm: variant.heightMm,
        depthMm: variant.depthMm,
      } as Project["radiators"][number];
      const detail = radiatorDetail(item, variant);
      expect(detail.tubes, variant.id).toHaveLength(elements);
      expect(detail.headers, variant.id).toHaveLength(0);
      expect(detail.tubes[0].scale[0], variant.id).toBeGreaterThan(
        detail.tubes[0].scale[2],
      );
      // The cylinder length is scale[1]: tube plus the two round ends must span the full height.
      expect(
        detail.tubes[0].scale[1] + detail.tubes[0].scale[2] * 2,
        variant.id,
      ).toBeCloseTo(variant.heightMm / 1000, 6);
    }
  });
  it("slot-only backing: ceiling enlarged and recessed, wall grown and closer", () => {
    const slots = linearTerminalSlots(
      { slotCount: 2, slotWidthMm: 30 },
      1.0,
      0.12,
      0,
    );
    expect(slots.length).toBeGreaterThan(0);
    const depthM = 0.3;
    const faceM = depthM / 2;
    for (const slot of slots) {
      const ceiling = slotOnlyBacking(slot, depthM, true);
      // +60 mm in lunghezza e larghezza rispetto al foro.
      expect(ceiling.scale[0] - slot.scale[0]).toBeCloseTo(0.06, 9);
      expect(ceiling.scale[1] - slot.scale[1]).toBeCloseTo(0.06, 9);
      // Faccia 8,5 mm dietro la faccia del corpo: con l'offset di posa da
      // 1,5 mm (DeviceMeshes) sono 10 mm sotto il piano del controsoffitto.
      const ceilingFace = ceiling.position[2] + ceiling.scale[2] / 2;
      expect(faceM - ceilingFace).toBeCloseTo(0.0085, 9);
      const wall = slotOnlyBacking(slot, depthM, false);
      // Parete: +30 mm totali (15 mm per lato) oltre il foro, faccia 15 mm
      // dietro la faccia del corpo (oltre la lastra frontale da 12,5 mm).
      expect(wall.scale[0] - slot.scale[0]).toBeCloseTo(0.03, 9);
      expect(wall.scale[1] - slot.scale[1]).toBeCloseTo(0.03, 9);
      const wallFace = wall.position[2] + wall.scale[2] / 2;
      expect(faceM - wallFace).toBeCloseTo(0.015, 9);
    }
  });
  it("le quattro spallette EDLS collegano il bordo del foro al fondo incassato", () => {
    const [slot] = linearTerminalSlots({ slotCount: 1, slotWidthMm: 30 }, 1, 0.09, 0);
    const depth = 0.06;
    const walls = slotOnlyCeilingWalls(slot, depth);
    expect(walls).toHaveLength(4);
    const ceiling = depth / 2 - 0.0015;
    const backing = slotOnlyBacking(slot, depth, true);
    const backingFace = backing.position[2] + backing.scale[2] / 2;
    for (const wall of walls) {
      expect(wall.position[2] + wall.scale[2] / 2).toBeGreaterThan(ceiling);
      expect(wall.position[2] - wall.scale[2] / 2).toBeLessThan(backingFace);
    }
    expect(walls[0].position[1] + walls[0].scale[1] / 2).toBeCloseTo(slot.position[1] - slot.scale[1] / 2);
    expect(walls[1].position[1] - walls[1].scale[1] / 2).toBeCloseTo(slot.position[1] + slot.scale[1] / 2);
    expect(walls[2].position[0] + walls[2].scale[0] / 2).toBeCloseTo(slot.position[0] - slot.scale[0] / 2);
    expect(walls[3].position[0] - walls[3].scale[0] / 2).toBeCloseTo(slot.position[0] + slot.scale[0] / 2);
  });
  it("la cavità bianca EDLS è opaca con env ridotta, così la gola legge in ombra", () => {
    expect(edlsWhiteCavityFinish.roughness).toBeGreaterThanOrEqual(0.9);
    expect(edlsWhiteCavityFinish.metalness).toBe(0);
    expect(edlsWhiteCavityFinish.envMapIntensity).toBeLessThanOrEqual(0.4);
    expect(edlsWhiteCavityFinish.envMapIntensity).toBeGreaterThan(0);
  });
  it("la feritoia bianca mantiene pareti e fondo collegati con 20 mm di profondità", () => {
    const [slot] = linearTerminalSlots({ slotCount: 1, slotWidthMm: 20 }, 1, 0.08, 0);
    const depth = 0.06;
    const recess = 0.02;
    const backing = slotOnlyBacking(slot, depth, true, recess);
    const backingFace = backing.position[2] + backing.scale[2] / 2;
    expect(depth / 2 - 0.0015 - backingFace).toBeCloseTo(recess);
    for (const wall of slotOnlyCeilingWalls(slot, depth, recess)) {
      expect(wall.position[2] - wall.scale[2] / 2).toBeLessThan(backingFace);
      expect(wall.position[2] + wall.scale[2] / 2).toBeGreaterThan(depth / 2 - 0.0015);
    }
  });
  it("groups Cordivari Naike/Anna/Lucy bars in bands and draws Samira as flat slats, as in the photos", () => {
    const detailOf = (family: string) => {
      const variant = radiatorProducts.find(
        (p) => p.manufacturer === "Cordivari" && p.family === family,
      )!;
      const item = {
        manufacturer: variant.manufacturer,
        family: variant.family,
        elements: 1,
        widthMm: variant.pitchMm + variant.widthAdditionMm,
        heightMm: variant.heightMm,
        depthMm: variant.depthMm,
      } as Project["radiators"][number];
      return radiatorDetail(item, variant);
    };
    const gaps = (family: string) => {
      const detail = detailOf(family);
      const ys = [
        ...detail.bars.map((b) => b.position[1]),
        ...detail.tubes.filter((t) => t.rotation).map((t) => t.position[1]),
      ].sort((a, b) => a - b);
      expect(ys.length, family).toBeGreaterThan(5);
      const steps = ys.slice(1).map((y, i) => y - ys[i]);
      return steps.filter((s) => s > Math.min(...steps) * 1.5).length;
    };
    // Layout misurati da OBJ: Naike 760 ha 2 gap (4 a 1320), Claudia Elite 763 ha 2 fasce.
    expect(gaps("Naike Square")).toBe(2);
    expect(gaps("Claudia Elite")).toBe(2);
    const samira = detailOf("Samira");
    expect(samira.bars.length).toBeGreaterThan(5);
    expect(samira.tubes.filter((t) => t.rotation)).toHaveLength(0);
  });
  it("Federica (OBJ Cordivari): coppia SX piatta, tubi a gruppi davanti, corpo 76 mm", () => {
    const tubeCounts: Record<number, number> = {
      878: 12,
      1214: 16,
      1550: 20,
      1886: 24,
    };
    const variants = radiatorProducts.filter(
      (p) => p.manufacturer === "Cordivari" && p.family === "Federica",
    );
    expect(variants).toHaveLength(8);
    for (const variant of variants) {
      const item = {
        ...variant,
        elements: 1,
        widthMm: variant.pitchMm + variant.widthAdditionMm,
      };
      const detail = radiatorDetail(item, variant);
      const w = item.widthMm / 1000;
      const h = item.heightMm / 1000;
      expect(variant.depthMm, variant.id).toBe(76);
      const collectors = detail.tubes.filter((t) => !t.rotation);
      const horizontal = detail.tubes.filter((t) => t.rotation);
      // Due collettori piatti a sinistra: centri a 19 e 69 mm dal bordo sinistro.
      expect(collectors, variant.id).toHaveLength(2);
      expect(detail.caps, variant.id).toHaveLength(0);
      const collectorCentersMm = collectors
        .map((t) => (t.position[0] + w / 2) * 1000)
        .sort((a, b) => a - b);
      expect(collectorCentersMm, variant.id).toEqual([
        expect.closeTo(19, 6),
        expect.closeTo(69, 6),
      ]);
      for (const collector of collectors) {
        expect(collector.position[1], variant.id).toBe(0);
        expect(collector.position[2], variant.id).toBeCloseTo(-0.019, 9);
        expect(collector.scale[0], variant.id).toBeCloseTo(0.019, 9);
        expect(collector.scale[1], variant.id).toBeCloseTo(h, 9);
        expect(collector.scale[2], variant.id).toBeCloseTo(0.019, 9);
      }
      // Valvole/detentore sotto i collettori, non ai bordi opposti.
      expect(radiatorConnectionXs(item, variant), variant.id).toEqual(
        collectors.map((t) => t.position[0]),
      );
      // Gruppi di 4 tubi: primo centro a 19 mm dal basso, passo 56, modulo 336.
      const expectedCentersMm: number[] = [];
      for (let g = 0; g < tubeCounts[variant.heightMm] / 4; g++)
        for (let i = 0; i < 4; i++) expectedCentersMm.push(19 + g * 336 + i * 56);
      expect(horizontal, variant.id).toHaveLength(expectedCentersMm.length);
      const centersMm = horizontal
        .map((t) => (t.position[1] + h / 2) * 1000)
        .sort((a, b) => a - b);
      expect(centersMm.length, variant.id).toBe(expectedCentersMm.length);
      centersMm.forEach((center, i) =>
        expect(center, variant.id).toBeCloseTo(expectedCentersMm[i], 6),
      );
      for (const tube of horizontal) {
        expect(tube.position[0], variant.id).toBe(0);
        expect(tube.position[2], variant.id).toBeCloseTo(0.019, 9);
        expect(tube.scale[0], variant.id).toBeCloseTo(0.019, 9);
        expect(tube.scale[1], variant.id).toBeCloseTo(w, 9);
        expect(tube.scale[2], variant.id).toBeCloseTo(0.019, 9);
      }
      // Ingombro in profondità del corpo: collettori dietro, tubi davanti, totale 76 mm.
      const zMin = Math.min(...collectors.map((t) => t.position[2] - t.scale[2]));
      const zMax = Math.max(...horizontal.map((t) => t.position[2] + t.scale[2]));
      expect((zMax - zMin) * 1000, variant.id).toBeCloseTo(76, 6);
      expect(zMin, variant.id).toBeCloseTo(-0.038, 9);
      expect(zMax, variant.id).toBeCloseTo(0.038, 9);
    }
  });
  it("towel Cordivari: griglie misurate da OBJ (conteggi, centri, passo, profondità corpo)", () => {
    // [famiglia, altezza catalogo, barre per riga, primo centro, ultimo centro, passo]
    // Centri misurati dagli OBJ ufficiali (misure-cordivari-wave2.json in tmp/preview/official3d);
    // Elen/Lucy 1410: file OBJ 1400 con collettori a 1410, centri ricondotti all'altezza di catalogo.
    const measured: [string, number, number, number, number, number][] = [
      ["Alessandra CL 50", 580, 5, 30, 550, 130],
      ["Alessandra CL 50", 1100, 9, 30, 1070, 130],
      ["Alessandra CL 50", 1880, 15, 30, 1850, 130],
      ["Fabiana", 992, 15, 19, 973, 53],
      ["Fabiana", 1363, 20, 19, 1344, 53],
      ["Belen", 1238, 20, 25, 1213, 44],
      ["Belen", 1496, 24, 22, 1474, 44],
      ["Naike Square", 1320, 23, 60, 1260, 40],
      ["Naike Square", 1600, 28, 60, 1540, 40],
      ["Elen 18 inox lucido", 1160, 40, 17.5, 1142.5, 25],
      ["Elen 18 inox lucido", 1410, 47, 17.5, 1392.5, 25],
      ["Elen 18 inox satinato", 1410, 47, 17.5, 1392.5, 25],
      ["Lisa 22", 1160, 20, 30, 1130, 44],
      ["Lisa 22", 1385, 25, 32.5, 1352.5, 44],
      ["Lisa 22 cromato", 1160, 20, 30, 1130, 44],
      ["Claudia", 1195, 29, 21.5, 1173.5, 36],
      ["Claudia", 1411, 35, 21.5, 1389.5, 36],
      ["Claudia Elite", 1195, 29, 21.5, 1173.5, 36],
      ["Gloria 22", 1150, 23, 15, 1135, 40],
      ["Gloria 22", 1510, 30, 15, 1495, 40],
      ["Gloria 22 cromato", 1150, 23, 15, 1135, 40],
      ["Gloria 22 Plus", 1150, 23, 15, 1135, 40],
      ["Gloria 22 Plus", 1510, 30, 15, 1495, 40],
      ["Gloria 22 Wide", 595, 13, 17.5, 577.5, 40],
      ["Lucy 18", 1160, 40, 17.5, 1142.5, 25],
      ["Lucy 18", 1410, 47, 17.5, 1392.5, 25],
      ["Lucy 18 Plus", 1160, 40, 17.5, 1142.5, 25],
      ["Lucy 18 Wide", 400, 12, 12.5, 387.5, 25],
      ["Lucy 18 Wide", 575, 19, 12.5, 562.5, 25],
      ["Lucy 25", 1219, 27, 17.5, 1201.5, 37],
      ["Lucy 25", 1441, 31, 17.5, 1423.5, 37],
      ["Lucy 25 Plus", 1219, 27, 17.5, 1201.5, 37],
      ["Lucy 25 Plus", 1441, 31, 17.5, 1423.5, 37],
    ];
    // Altezze di catalogo senza OBJ: conteggio atteso dalla stessa formula del profilo.
    const formulaCounts: [string, number, number][] = [
      ["Alessandra CL 50", 1360, 11],
      ["Fabiana", 621, 10],
      ["Fabiana", 1734, 25],
      ["Belen", 700, 12],
      ["Belen", 1775, 28],
      ["Naike Square", 760, 13],
      ["Naike Square", 1880, 33],
      ["Elen 18 inox lucido", 760, 27],
      ["Elen 18 inox lucido", 1885, 63],
      ["Elen 18 inox lucido", 2110, 69],
      ["Lisa 22", 700, 13],
      ["Lisa 22", 1732, 33],
      ["Claudia", 763, 17],
      ["Claudia", 1807, 46],
      ["Gloria 22", 790, 16],
      ["Gloria 22", 1750, 34],
      ["Gloria 22 Wide", 395, 8],
      ["Lucy 25", 738, 18],
      ["Lucy 25", 1737, 37],
      ["Lucy 25", 1996, 40],
    ];
    const measuredDepths: Record<string, number> = {
      "Alessandra CL 50": 40,
      Belen: 30,
      Claudia: 30,
      "Claudia Elite": 30,
      "Elen 18 inox lucido": 48,
      Fabiana: 76,
      "Gloria 22": 52,
      "Gloria 22 Plus": 74,
      "Gloria 22 Wide": 52,
      "Lisa 22": 30,
      "Lucy 18": 48,
      "Lucy 18 Plus": 66,
      "Lucy 18 Wide": 48,
      "Lucy 25": 55,
      "Lucy 25 Plus": 80,
      "Naike Square": 30,
    };
    const barCentersMm = (family: string, heightMm: number) => {
      const variant = radiatorProducts.find(
        (p) =>
          p.manufacturer === "Cordivari" &&
          p.family === family &&
          p.heightMm === heightMm,
      )!;
      expect(variant, `${family} ${heightMm}`).toBeTruthy();
      const item = {
        ...variant,
        elements: 1,
        widthMm: variant.pitchMm + variant.widthAdditionMm,
      };
      const detail = radiatorDetail(item, variant);
      const rotated = detail.tubes.filter((t) => t.rotation);
      const ys = [
        ...detail.bars.map((b) => b.position[1]),
        ...rotated.map((t) => t.position[1]),
      ];
      return {
        variant,
        total: ys.length,
        centersMm: [
          ...new Set(
            ys.map((y) => Math.round((y + heightMm / 2000) * 1000 * 10) / 10),
          ),
        ].sort((a, b) => a - b),
      };
    };
    for (const [family, height, count, first, last, pitch] of measured) {
      const { variant, total, centersMm } = barCentersMm(family, height);
      const rows = variant.family.includes("Plus") ? 2 : 1;
      expect(total, `${family} ${height}`).toBe(count * rows);
      expect(centersMm, `${family} ${height}`).toHaveLength(count);
      expect(centersMm[0], `${family} ${height}`).toBeCloseTo(first, 6);
      expect(centersMm[count - 1], `${family} ${height}`).toBeCloseTo(
        last,
        6,
      );
      const steps = centersMm
        .slice(1)
        .map((c, i) => c - centersMm[i])
        .filter((s) => s > pitch * 0.9 && s < pitch * 1.1);
      expect(steps.length, `${family} ${height} passo`).toBeGreaterThan(0);
      for (const step of steps)
        expect(step, `${family} ${height} passo`).toBeCloseTo(pitch, 6);
      if (family in measuredDepths)
        expect(variant.depthMm, `${family} ${height}`).toBe(
          measuredDepths[family],
        );
    }
    for (const [family, height, count] of formulaCounts) {
      const { centersMm } = barCentersMm(family, height);
      expect(centersMm, `${family} ${height} formula`).toHaveLength(count);
    }
  });
  it("keeps every catalogue radiator inside its declared enclosure", () => {
    for (const variant of radiatorProducts) {
      const elements = variant.commercialElementCounts[0];
      const item = {
        manufacturer: variant.manufacturer,
        family: variant.family,
        elements,
        widthMm: variant.pitchMm * elements + variant.widthAdditionMm,
        heightMm: variant.heightMm,
        depthMm: variant.depthMm,
      } as Project["radiators"][number];
      const detail = radiatorDetail(item, variant),
        bounds = new THREE.Box3();
      for (const key of Object.keys(geometries) as (keyof typeof geometries)[])
        bounds.union(boundsOf(detail[key], geometries[key]));
      const half = [item.widthMm, item.heightMm, item.depthMm].map(
        (value) => value / 2000,
      );
      expect(bounds.isEmpty(), variant.id).toBe(false);
      for (let axis = 0; axis < 3; axis++) {
        expect(
          bounds.min.getComponent(axis),
          variant.id,
        ).toBeGreaterThanOrEqual(-half[axis] - 1e-7);
        expect(bounds.max.getComponent(axis), variant.id).toBeLessThanOrEqual(
          half[axis] + 1e-7,
        );
      }
    }
  });
  for (const family of [
    2,
    3,
    4,
    5,
    6,
    "VIP",
    "Oscar",
    "OSCAR TONDO",
  ] as const) {
    it(`mantiene larghezza, altezza e profondità: ${family}`, () => {
      const variant = radiatorProducts.find((v) =>
        typeof family === "number"
          ? v.columns === family
          : v.family.toLowerCase() === family.toLowerCase(),
      )!;
      expect(variant).toBeDefined();
      const item = {
        manufacturer: variant.manufacturer,
        family: variant.family,
        elements: 10,
        widthMm: variant.pitchMm * 10 + variant.widthAdditionMm,
        heightMm: variant.heightMm,
        depthMm: variant.depthMm,
      } as Project["radiators"][number];
      const detail = radiatorDetail(item, variant);
      if (typeof family === "number")
        expect(detail.tubes).toHaveLength(10 * family);
      const bounds = new THREE.Box3();
      for (const key of Object.keys(geometries) as (keyof typeof geometries)[])
        bounds.union(boundsOf(detail[key], geometries[key]));
      const dimensions = bounds.getSize(new THREE.Vector3());
      expect(dimensions.x).toBeCloseTo(item.widthMm / 1000, 6);
      expect(dimensions.y).toBeCloseTo(item.heightMm / 1000, 6);
      expect(dimensions.z).toBeCloseTo(item.depthMm / 1000, 6);
    });
  }
});

describe("stub hardware valvola/detentore", () => {
  const itemOf = (
    variant: (typeof radiatorProducts)[number],
    elements = 10,
    widthMm?: number,
  ) =>
    ({
      manufacturer: variant.manufacturer,
      family: variant.family,
      elements,
      widthMm: widthMm ?? elements * variant.pitchMm + variant.widthAdditionMm,
      heightMm: variant.heightMm,
      depthMm: variant.depthMm,
    }) as Project["radiators"][number];

  it("Ardesia GLB: solo stub assiali a z=0 all'altezza del collettore, oltre la faccia GLB", () => {
    const variant = radiatorProducts.find(
      (v) =>
        v.manufacturer === "Cordivari" &&
        v.family === "Ardesia 4 colonne" &&
        v.heightMm === 2000,
    )!;
    expect(variant).toBeDefined();
    const item = itemOf(variant);
    const stubs = radiatorHardwareStubs(item, variant);
    expect(stubs).toHaveLength(6);
    expect(stubs.every((s) => s.axis === "x" && s.z === 0)).toBe(true);
    for (const s of stubs) {
      expect(Math.abs(s.x)).toBeGreaterThan((10 * 46) / 2000);
      // Centro collettore inferiore: 28 mm dal fondo (connectionOffset 56 mm).
      expect((s.y + item.heightMm / 2000) * 1000).toBeCloseTo(28, 6);
    }
    expect(new Set(stubs.map((s) => s.materialIndex))).toEqual(
      new Set([0, 1]),
    );
  });

  it("Charleston 4026: stub assiali a 33 mm dal fondo, oltre la faccia GLB", () => {
    const variant = radiatorProducts.find(
      (v) => v.id === "zehnder-charleston-4026",
    )!;
    const item = itemOf(variant);
    const stubs = radiatorHardwareStubs(item, variant);
    expect(stubs).toHaveLength(6);
    expect(stubs.every((s) => s.axis === "x" && s.z === 0)).toBe(true);
    for (const s of stubs) {
      expect(Math.abs(s.x)).toBeGreaterThan((10 * 46) / 2000);
      expect((s.y + item.heightMm / 2000) * 1000).toBeCloseTo(33, 6);
    }
  });

  it("fallback sketch Ardesia/Charleston: faccia a ±larghezza/2, stessa quota collettore", () => {
    const ardesia = radiatorProducts.find(
      (v) =>
        v.manufacturer === "Cordivari" &&
        v.family === "Ardesia 4 colonne" &&
        v.heightMm === 2000,
    )!;
    const itemA = itemOf(ardesia, 10, 10 * 46 + 24 + 100);
    for (const s of radiatorHardwareStubs(itemA, ardesia)) {
      expect(s.axis).toBe("x");
      expect(Math.abs(s.x)).toBeGreaterThan(itemA.widthMm / 2000);
      expect((s.y + itemA.heightMm / 2000) * 1000).toBeCloseTo(28, 6);
    }
    const charleston = radiatorProducts.find(
      (v) => v.id === "zehnder-charleston-4026",
    )!;
    const itemC = itemOf(charleston, 10, 10 * 46 + 26 + 100);
    for (const s of radiatorHardwareStubs(itemC, charleston)) {
      expect(s.axis).toBe("x");
      expect(Math.abs(s.x)).toBeGreaterThan(itemC.widthMm / 2000);
      expect((s.y + itemC.heightMm / 2000) * 1000).toBeCloseTo(33, 6);
    }
  });

  it("Global: kit dritto assiale bianco (3 segmenti/lato) + tappo e sfiato in alto", () => {
    const variant = radiatorProducts.find(
      (v) => v.manufacturer === "Global" && v.family === "VIP",
    )!;
    const item = itemOf(variant);
    const stubs = radiatorHardwareStubs(item, variant);
    expect(stubs).toHaveLength(8);
    const h = item.heightMm / 1000;
    const w = item.widthMm / 1000;
    const y = -h / 2 + (variant.heightMm - variant.interaxisMm) / 2000;
    const z = Math.min(item.depthMm / 2000 - 0.0325, 0.04);
    const lower = stubs.slice(0, 6);
    // Valvola (sx, materiale 0) e detentore (dx, materiale 1): solo stub assiali
    // dritti lato radiatore, niente corpo a squadra frontale.
    expect(lower.every((s) => s.axis === "x" && s.z === z && s.y === y)).toBe(
      true,
    );
    expect(lower.filter((s) => s.x > 0).map((s) => [s.x, s.length, s.radius])).toEqual([
      [w / 2 + 0.006, 0.012, 0.016],
      [w / 2 + 0.027, 0.03, 0.0125],
      [w / 2 + 0.051, 0.018, 0.02],
    ]);
    expect(
      lower.filter((s) => s.x > 0).every((s) => s.materialIndex === 1),
    ).toBe(true);
    // Tappo cieco in alto a sinistra, alla stessa quota speculare delle connessioni.
    const plug = stubs[6];
    expect(plug).toMatchObject({
      axis: "x",
      materialIndex: 0,
      radius: 0.016,
      length: 0.012,
      z,
    });
    expect(plug.x).toBeCloseTo(-(w / 2 + 0.006), 12);
    expect(plug.y).toBeCloseTo(h / 2 - (y + h / 2), 12);
    const vent = stubs[7];
    expect(vent).toMatchObject({
      axis: "y",
      materialIndex: 0,
      radius: 0.01,
      length: 0.016,
      castShadow: false,
    });
    expect(vent.x).toBeCloseTo(w / 2 - 0.04, 12);
    expect(vent.y).toBeCloseTo(h / 2 + 0.004, 12);
    expect(vent.z).toBe(0);
    // OSCAR: detentore destro assiale a 23 mm dal fondo (interasse 1200 su 1246).
    const oscar = radiatorProducts.find((v) => v.id === "global-oscar-1200")!;
    const oscarItem = itemOf(oscar);
    const oscarStubs = radiatorHardwareStubs(oscarItem, oscar);
    const lockshield = oscarStubs.filter(
      (s) => s.materialIndex === 1 && s.axis === "x",
    );
    expect(lockshield).toHaveLength(3);
    expect(
      lockshield.every(
        (s) =>
          s.x > oscarItem.widthMm / 2000 &&
          Math.abs(s.y + oscarItem.heightMm / 2000 - 0.023) < 1e-12,
      ),
    ).toBe(true);
  });

  it("generico (towel-like) invariato: verticale + orizzontale frontale alle connessioni", () => {
    const item = {
      manufacturer: "Cordivari",
      family: "Claudia Elite",
      elements: 1,
      widthMm: 600,
      heightMm: 1800,
      depthMm: 60,
    } as Project["radiators"][number];
    const stubs = radiatorHardwareStubs(item, null);
    expect(stubs).toHaveLength(4);
    const shape = (s: (typeof stubs)[number]) => ({
      axis: s.axis,
      radius: s.radius,
      length: s.length,
      materialIndex: s.materialIndex,
      z: s.z,
    });
    expect(shape(stubs[0])).toEqual({
      axis: "y",
      radius: 0.017,
      length: 0.045,
      materialIndex: 0,
      z: 0.03,
    });
    expect(stubs[0].x).toBeCloseTo(-0.275, 12);
    expect(stubs[0].y).toBeCloseTo(-0.9 + 0.008, 12);
    expect(shape(stubs[1])).toEqual({
      axis: "x",
      radius: 0.011,
      length: 0.035,
      materialIndex: 0,
      z: 0.03,
    });
    expect(stubs[1].x).toBeCloseTo(-0.293, 12);
    expect(stubs[1].y).toBeCloseTo(-0.9 + 0.012, 12);
    expect(stubs[2]).toMatchObject({ axis: "y", materialIndex: 1 });
    expect(stubs[2].x).toBeCloseTo(0.275, 12);
    expect(stubs[3]).toMatchObject({ axis: "x", materialIndex: 1 });
    expect(stubs[3].x).toBeCloseTo(0.293, 12);
  });

  it("plugs Ardesia/Charleston: solo i 2 superiori, entro l'ingombro di catalogo", () => {
    const cases = [
      radiatorProducts.find(
        (v) =>
          v.manufacturer === "Cordivari" &&
          v.family === "Ardesia 4 colonne" &&
          v.heightMm === 2000,
      )!,
      radiatorProducts.find((v) => v.id === "zehnder-charleston-4026")!,
    ];
    for (const variant of cases) {
      const item = itemOf(variant);
      const detail = radiatorDetail(item, variant);
      expect(detail.plugs, variant.id).toHaveLength(2);
      expect(detail.plugs.every((p) => p.position[1] > 0), variant.id).toBe(
        true,
      );
      for (const plug of detail.plugs)
        expect(plug.position[1], variant.id).toBeCloseTo(
          variant.interaxisMm / 2000,
          8,
        );
      const bounds = boundsOf(detail.plugs, geometries.plugs);
      expect(bounds.min.x, variant.id).toBeGreaterThanOrEqual(
        -item.widthMm / 2000 - 1e-9,
      );
      expect(bounds.max.x, variant.id).toBeLessThanOrEqual(
        item.widthMm / 2000 + 1e-9,
      );
    }
  });
});

it("keeps illustrative plugs inside a manually narrowed historic Ardesia footprint", () => {
  const variant = radiatorProducts.find(
    (product) => product.id === "cordivari-ardesia-2-600",
  )!;
  const item = {
    manufacturer: variant.manufacturer,
    family: variant.family,
    elements: 10,
    widthMm: 400,
    heightMm: 600,
    depthMm: 66,
  } as Project["radiators"][number];
  const detail = radiatorDetail(item, variant),
    bounds = boundsOf(detail.plugs, geometries.plugs);
  expect(bounds.min.x).toBeGreaterThanOrEqual(-0.2 - 1e-8);
  expect(bounds.max.x).toBeLessThanOrEqual(0.2 + 1e-8);
  expect(item.widthMm).toBe(400);
});
