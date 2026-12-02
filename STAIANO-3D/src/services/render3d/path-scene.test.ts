import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { XRAY_TAG } from "@/configurator/viewer3d/xray";
import { NO_PATH_SHADOW, PATH_FLOOR, withPathScene } from "./path-scene";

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

  it("toglie l'ombra agli impianti marcati e la rimette dopo la cattura", () => {
    const scene = new THREE.Scene();
    const plant = new THREE.Group();
    plant.userData[NO_PATH_SHADOW] = true;
    const machine = mesh(new THREE.MeshStandardMaterial());
    const duct = mesh(new THREE.MeshStandardMaterial());
    plant.add(machine, duct);
    scene.add(plant);
    const wall = mesh(new THREE.MeshStandardMaterial());
    scene.add(wall);

    withPathScene(
      scene,
      () => {
        expect((machine.material as { castShadow?: boolean }).castShadow).toBe(
          false,
        );
        expect((duct.material as { castShadow?: boolean }).castShadow).toBe(
          false,
        );
        expect(
          (wall.material as { castShadow?: boolean }).castShadow,
        ).toBeUndefined();
        // L'impianto resta visibile: sparisce solo l'ombra.
        expect(machine.visible).toBe(true);
      },
      { cleanFloor: true },
    );

    expect(
      (machine.material as { castShadow?: boolean }).castShadow,
    ).toBeUndefined();
  });

  it("in F4 il pavimento perde riflesso e torna com'era", () => {
    const scene = new THREE.Scene();
    const floor = mesh(
      new THREE.MeshPhysicalMaterial({
        roughness: 0.65,
        metalness: 0.1,
        clearcoat: 0.12,
        envMapIntensity: 1,
      }),
    );
    floor.userData[PATH_FLOOR] = true;
    scene.add(floor);
    const material = floor.material as THREE.MeshPhysicalMaterial;

    withPathScene(
      scene,
      () => {
        expect(material.roughness).toBeCloseTo(1);
        expect(material.clearcoat).toBe(0);
        expect(material.envMapIntensity).toBe(0);
      },
      { cleanFloor: true },
    );

    expect(material.roughness).toBeCloseTo(0.65);
    expect(material.metalness).toBeCloseTo(0.1);
    expect(material.clearcoat).toBeCloseTo(0.12);
    expect(material.envMapIntensity).toBe(1);
  });

  it("senza cleanFloor il pavimento resta lucido anche nel dossier", () => {
    const scene = new THREE.Scene();
    const floor = mesh(new THREE.MeshPhysicalMaterial({ roughness: 0.65 }));
    floor.userData[PATH_FLOOR] = true;
    scene.add(floor);
    const material = floor.material as THREE.MeshPhysicalMaterial;

    withPathScene(scene, () => {});
    expect(material.roughness).toBeCloseTo(0.65);
  });
});
