import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { XRAY_TAG } from "@/configurator/viewer3d/xray";
import { withPathScene } from "./path-scene";

function mesh(material: THREE.Material | THREE.Material[]) {
  return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
}

describe("scena del path tracer", () => {
  it("tiene il controsoffitto opaco e scarta quello trasparente e le instanze", () => {
    const scene = new THREE.Scene();

    const ceilingGroup = new THREE.Group();
    ceilingGroup.userData[XRAY_TAG] = "ceiling";
    const opaqueLid = mesh(
      new THREE.MeshStandardMaterial({ transparent: false }),
    );
    ceilingGroup.add(opaqueLid);
    scene.add(ceilingGroup);

    const clearLid = mesh(
      new THREE.MeshStandardMaterial({ transparent: true }),
    );
    clearLid.userData[XRAY_TAG] = "ceiling";
    scene.add(clearLid);

    const first = new THREE.MeshStandardMaterial();
    const second = new THREE.MeshStandardMaterial();
    const materials = [first, second];
    const twoSlot = mesh(materials);
    scene.add(twoSlot);

    const instanced = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial(),
      2,
    );
    scene.add(instanced);

    withPathScene(scene, () => {
      expect(opaqueLid.visible).toBe(true);
      expect(clearLid.visible).toBe(false);
      expect(twoSlot.visible).toBe(true);
      expect(twoSlot.material).toBe(first);
      expect(instanced.visible).toBe(false);
    });

    expect(opaqueLid.visible).toBe(true);
    expect(clearLid.visible).toBe(true);
    expect(twoSlot.visible).toBe(true);
    expect(twoSlot.material).toBe(materials);
    expect(instanced.visible).toBe(true);
  });
});
