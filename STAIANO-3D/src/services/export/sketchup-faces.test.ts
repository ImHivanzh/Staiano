import { expect, it } from "vitest";
import * as THREE from "three";
import { wallPanels } from "@/configurator/viewer3d/architecture-geometry";
import { sketchupMeshes } from "@/services/render3d/sketchup-geometry";
import {
  mergeCoplanarTriangles,
  SKETCHUP_TOLERANCE_M,
  type SketchupFaceMesh,
} from "./sketchup-faces";

type V = [number, number, number];
const at = (m: SketchupFaceMesh, i: number): V => [
  m.points[i * 3],
  m.points[i * 3 + 1],
  m.points[i * 3 + 2],
];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** Newell: normale non normalizzata di un anello (modulo = 2 × area con segno). */
function newell(m: SketchupFaceMesh, loop: number[]): V {
  const n: V = [0, 0, 0];
  loop.forEach((id, i) => {
    const c = cross(at(m, id), at(m, loop[(i + 1) % loop.length]));
    n[0] += c[0];
    n[1] += c[1];
    n[2] += c[2];
  });
  return n;
}
const norm = (v: V) => Math.hypot(...v);
function faceArea(m: SketchupFaceMesh, face: number[][]) {
  const outer = newell(m, face[0]);
  const area = norm(outer) / 2;
  return (
    area -
    face.slice(1).reduce((sum, hole) => sum + norm(newell(m, hole)) / 2, 0)
  );
}
function triangleArea(vertices: number[]) {
  let sum = 0;
  for (let i = 0; i < vertices.length; i += 9) {
    const a: V = [vertices[i], vertices[i + 1], vertices[i + 2]];
    const b: V = [vertices[i + 3], vertices[i + 4], vertices[i + 5]];
    const c: V = [vertices[i + 6], vertices[i + 7], vertices[i + 8]];
    sum += norm(cross(sub(b, a), sub(c, a))) / 2;
  }
  return sum;
}
function expectPlanar(m: SketchupFaceMesh) {
  for (const face of m.faces) {
    const n = newell(m, face[0]);
    const len = norm(n);
    const unit: V = [n[0] / len, n[1] / len, n[2] / len];
    const origin = at(m, face[0][0]);
    for (const id of face.flat()) {
      const d = sub(at(m, id), origin);
      expect(
        Math.abs(d[0] * unit[0] + d[1] * unit[1] + d[2] * unit[2]),
      ).toBeLessThanOrEqual(SKETCHUP_TOLERANCE_M);
    }
  }
}

function wallWithWindow() {
  const boxes = wallPanels(6, 2.7, [
    { left: 2, right: 3, bottom: 1, top: 2 },
  ] as never).map((p) => {
    const box = new THREE.BoxGeometry(p.right - p.left, p.top - p.bottom, 0.1);
    box.translate((p.left + p.right) / 2, (p.bottom + p.top) / 2, 0);
    return new THREE.Mesh(box, new THREE.MeshStandardMaterial());
  });
  const group = new THREE.Group();
  group.add(...boxes);
  // Rotazione e posizione arbitrarie: le coordinate non restano numeri tondi.
  group.rotation.y = 0.6435011;
  group.position.set(12.3456789, 0.1, -7.7654321);
  return group;
}

it("un muro con finestra ha una faccia piana per lato, con il vano come foro", () => {
  const meshes = sketchupMeshes(wallWithWindow());
  const vertices = meshes.flatMap((m) => m.vertices);
  const merged = mergeCoplanarTriangles(vertices);
  expectPlanar(merged);
  const big = merged.faces.filter((f) => faceArea(merged, f) > 10);
  expect(big).toHaveLength(2);
  for (const face of big) {
    expect(face).toHaveLength(2);
    expect(faceArea(merged, face)).toBeCloseTo(6 * 2.7 - 1, 4);
  }
  // Meno facce che triangoli, area conservata.
  expect(merged.faces.length).toBeLessThan(vertices.length / 9);
  expect(merged.faces.reduce((s, f) => s + faceArea(merged, f), 0)).toBeCloseTo(
    triangleArea(vertices),
    4,
  );
});

it("pavimento con foro: la faccia superiore resta una sola, orientata come i triangoli", () => {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0).lineTo(5, 0).lineTo(5, 4).lineTo(0, 4).closePath();
  const hole = new THREE.Path();
  hole.moveTo(1, 1).lineTo(1, 2).lineTo(2, 2).lineTo(2, 1).closePath();
  shape.holes.push(hole);
  const mesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(shape, { depth: 0.065, bevelEnabled: false }),
    new THREE.MeshStandardMaterial(),
  );
  mesh.rotation.x = -Math.PI / 2;
  const merged = mergeCoplanarTriangles(
    sketchupMeshes(new THREE.Group().add(mesh))[0].vertices,
  );
  expectPlanar(merged);
  const top = merged.faces.filter((f) => at(merged, f[0][0])[2] > 0.06);
  expect(top).toHaveLength(1);
  expect(top[0]).toHaveLength(2);
  expect(faceArea(merged, top[0])).toBeCloseTo(19, 6);
  // Normale verso l'alto (Z di SketchUp): il verso dei triangoli non cambia.
  expect(newell(merged, top[0][0])[2]).toBeGreaterThan(0);
});

it("non unisce triangoli appena fuori piano né facce opposte", () => {
  const flat = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0];
  expect(mergeCoplanarTriangles(flat).faces).toHaveLength(1);
  const tilted = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0.001];
  expect(mergeCoplanarTriangles(tilted).faces).toHaveLength(2);
  const opposite = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0];
  expect(mergeCoplanarTriangles(opposite).faces).toHaveLength(2);
});
