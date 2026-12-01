import { expect, it } from "vitest";
import * as THREE from "three";
import { PATH_CAMERA_HIDDEN, withPathScene } from "./path-scene";

it("toglie dalla camera del tracer le superfici marcate, e le ripristina", () => {
  const scene = new THREE.Scene();
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial(),
  );
  strip.userData[PATH_CAMERA_HIDDEN] = true;
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial(),
  );
  scene.add(strip, wall);

  let during: boolean[] = [];
  withPathScene(scene, () => {
    during = [strip.visible, wall.visible];
  });

  expect(during).toEqual([false, true]);
  expect(strip.visible).toBe(true);
});
