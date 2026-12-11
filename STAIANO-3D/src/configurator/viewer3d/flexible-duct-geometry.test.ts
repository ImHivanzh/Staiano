import { expect, it } from "vitest";
import * as THREE from "three";
import {
  COLLAR_COVER_M,
  coverCollarEnds,
  flexibleDuctGeometry,
  flexibleFoilTexture,
} from "./flexible-duct-geometry";

it.each([0, 13, 25])(
  "keeps an open Ø160 bore and exact mouth circles with %s mm insulation",
  (insulation) => {
    const start = new THREE.Vector3(1, 2, 3),
      end = new THREE.Vector3(2, 4, 6);
    const curve = new THREE.LineCurve3(start, end);
    const shape = flexibleDuctGeometry(curve, 160, insulation);
    const positions = (shape.liner ?? shape.foil).getAttribute("position");
    for (const [point, offset] of [
      [start, 0],
      [end, positions.count - (shape.radial + 1)],
    ] as const) {
      const centre = new THREE.Vector3();
      for (let i = 0; i < shape.radial; i++) {
        const vertex = new THREE.Vector3().fromBufferAttribute(
          positions,
          offset + i,
        );
        expect(vertex.distanceTo(point)).toBeCloseTo(0.08, 6);
        expect(
          vertex.clone().sub(point).dot(end.clone().sub(start).normalize()),
        ).toBeCloseTo(0, 6);
        centre.add(vertex);
      }
      expect(centre.divideScalar(shape.radial).distanceTo(point)).toBeLessThan(
        1e-6,
      );
    }
    expect(shape.innerRadius).toBe(0.08);
    expect(shape.ends).toHaveLength(insulation > 0 ? 2 : 0);
    expect(
      (shape.liner ?? shape.foil).groups.some(
        (group) => group.materialIndex === 1,
      ),
    ).toBe(true);
    if (insulation > 0) {
      expect(shape.cutback).toBeCloseTo(0.02);
      const first = new THREE.Vector3().fromBufferAttribute(
        shape.foil.getAttribute("position"),
        0,
      );
      const foilMouth = curve.getPointAt(0.02 / curve.getLength());
      expect(first.distanceTo(foilMouth)).toBeCloseTo(
        0.08 + insulation / 1000,
        6,
      );
    }
    shape.foil.dispose();
    shape.liner?.dispose();
    shape.ends.forEach((end) => end.dispose());
  },
);

it("rejects invalid dimensions and has a non-flat, tileable foil map", () => {
  const curve = new THREE.LineCurve3(
    new THREE.Vector3(),
    new THREE.Vector3(1, 0, 0),
  );
  expect(() => flexibleDuctGeometry(curve, 0, 25)).toThrow();
  expect(() => flexibleDuctGeometry(curve, 160, -1)).toThrow();
  const texture = flexibleFoilTexture();
  expect(new Set(texture.image.data).size).toBeGreaterThan(50);
  expect(texture.wrapS).toBe(THREE.RepeatWrapping);
  texture.dispose();
});

it("la mesh resta leggera: 5 m di Ø160 sotto i 5.000 vertici, export sotto 2.000 (12 lati, passo 40 mm)", () => {
  const curve = new THREE.LineCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(5, 0, 0),
  );
  const view = flexibleDuctGeometry(curve, 160, 0);
  expect(view.foil.getAttribute("position").count).toBeLessThan(5000);
  const exported = flexibleDuctGeometry(curve, 160, 25, true);
  expect(exported.radial).toBe(12);
  expect(exported.foil.getAttribute("position").count).toBeLessThan(2000);
  expect(exported.liner).toBeNull();
  for (const shape of [view, exported]) {
    shape.foil.dispose();
    shape.liner?.dispose();
    shape.ends.forEach((end) => end.dispose());
  }
});

it("export oltre 20,5 m: tetto 512 segmenti, passo effettivo sopra i 40 mm", () => {
  const curve = new THREE.LineCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(21, 0, 0),
  );
  const shape = flexibleDuctGeometry(curve, 160, 25, true);
  expect(shape.foil.parameters.tubularSegments).toBe(512);
  expect(
    shape.length / shape.foil.parameters.tubularSegments,
  ).toBeGreaterThan(0.04);
  shape.foil.dispose();
  shape.ends.forEach((end) => end.dispose());
});

it("infila il tubo sul collare alle due estremità senza spostare i punti interni", () => {
  const points = [
    { x: 0, y: 0, elevationM: 2 },
    { x: 0.5, y: 0, elevationM: 2 },
    { x: 1, y: 0.5, elevationM: 2 },
    { x: 2, y: 0.5, elevationM: 2 },
  ];
  const covered = coverCollarEnds(points);
  expect(covered).toHaveLength(points.length);
  // La partenza arretra lungo il primo tratto, l'arrivo avanza lungo l'ultimo.
  expect(covered[0]).toMatchObject({ x: -COLLAR_COVER_M, y: 0, elevationM: 2 });
  expect(covered.at(-1)).toMatchObject({ x: 2 + COLLAR_COVER_M, y: 0.5 });
  expect(covered.slice(1, -1)).toEqual(points.slice(1, -1));
  // Anche un tratto corto si allunga della copertura intera: la parte in più
  // resta dentro il corpo del plenum e chiude il foro del collare.
  const short = [
    { x: 0, y: 0, elevationM: 2 },
    { x: 0.01, y: 0, elevationM: 2 },
    { x: 0.02, y: 0, elevationM: 2 },
  ];
  expect(coverCollarEnds(short)[0]).toMatchObject({ x: -COLLAR_COVER_M });
});
