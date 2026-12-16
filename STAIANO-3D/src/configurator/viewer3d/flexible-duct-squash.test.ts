import { expect, it } from "vitest";
import * as THREE from "three";
import { squashTube } from "./flexible-duct-geometry";

it("la sezione rientra contro l'ostacolo e si allarga di lato", () => {
  const curve = new THREE.LineCurve3(
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(2, 0, 0),
  );
  const tube = new THREE.TubeGeometry(curve, 40, 0.1, 16, false);
  squashTube(tube, curve, 0.1, [
    { x: 1, y: 0, z: 0, nx: 0, ny: 1, nz: 0, depth: 0.04 },
  ]);
  const positions = tube.getAttribute("position");
  let top = 0,
    side = 0,
    far = 0;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    if (Math.abs(x - 1) < 0.01) {
      top = Math.max(top, positions.getY(i));
      side = Math.max(side, Math.abs(positions.getZ(i)));
    } else if (x < 0.2) far = Math.max(far, positions.getY(i));
  }
  expect(top).toBeCloseTo(0.06, 3);
  expect(side).toBeGreaterThan(0.11);
  expect(far).toBeCloseTo(0.1, 3);
});
