import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { XRAY_TAG } from "@/configurator/viewer3d/xray";
import {
  NO_PATH_SHADOW,
  NO_PATH_TRACER,
  PATH_FLOOR,
  withPathScene,
} from "./path-scene";

function mesh(material: THREE.Material | THREE.Material[]) {
  return new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
}

describe("scena del path tracer", () => {
  it("tiene il controsoffitto opaco, scarta quello trasparente ed espande le istanze PBR", () => {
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

    const instancedGeometry = new THREE.BoxGeometry(1, 1, 1);
    const instancedMaterial = new THREE.MeshStandardMaterial();
    const instanced = new THREE.InstancedMesh(
      instancedGeometry,
      instancedMaterial,
      2,
    );
    const firstInstance = new THREE.Matrix4().makeTranslation(0, 1, 0);
    const secondInstance = new THREE.Matrix4().compose(
      new THREE.Vector3(3, 0, -1),
      new THREE.Quaternion(),
      new THREE.Vector3(2, 1, 1),
    );
    instanced.setMatrixAt(0, firstInstance);
    instanced.setMatrixAt(1, secondInstance);
    instanced.instanceMatrix.needsUpdate = true;
    instanced.position.set(1, 2, 0);
    const instancedParent = new THREE.Group();
    instancedParent.position.set(10, 0, 0);
    instancedParent.rotation.set(0, 0, Math.PI / 6);
    instancedParent.add(instanced);
    scene.add(instancedParent);

    const clearInstanced = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ transparent: true }),
      1,
    );
    scene.add(clearInstanced);
    const basicInstanced = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
      1,
    );
    scene.add(basicInstanced);

    withPathScene(scene, () => {
      expect(opaqueLid.visible).toBe(true);
      expect(clearLid.visible).toBe(false);
      expect(twoSlot.visible).toBe(true);
      expect(twoSlot.material).toBe(first);
      // L'originale è nascosta, ma ogni istanza è un clone visibile fratello.
      expect(instanced.visible).toBe(false);
      expect(clearInstanced.visible).toBe(false);
      expect(basicInstanced.visible).toBe(false);
      const clones = instancedParent.children.filter(
        (child): child is THREE.Mesh =>
          child instanceof THREE.Mesh && child !== instanced,
      );
      expect(clones).toHaveLength(2);
      // Nessun clone per le istanze trasparenti o non PBR.
      let expanded = 0;
      scene.traverse((object) => {
        if (
          object instanceof THREE.Mesh &&
          !(object instanceof THREE.InstancedMesh) &&
          object.geometry === instancedGeometry
        )
          expanded++;
      });
      expect(expanded).toBe(2);
      scene.updateMatrixWorld(true);
      const expected = [firstInstance, secondInstance];
      clones.forEach((clone, index) => {
        expect(clone.geometry).toBe(instancedGeometry);
        expect(clone.material).toBe(instancedMaterial);
        expect(clone.matrixAutoUpdate).toBe(false);
        const wanted = new THREE.Matrix4().multiplyMatrices(
          instanced.matrixWorld,
          expected[index],
        );
        clone.matrixWorld.elements.forEach((value, element) =>
          expect(value).toBeCloseTo(wanted.elements[element]),
        );
      });
    });

    expect(opaqueLid.visible).toBe(true);
    expect(clearLid.visible).toBe(true);
    expect(twoSlot.visible).toBe(true);
    expect(twoSlot.material).toBe(materials);
    expect(instanced.visible).toBe(true);
    expect(clearInstanced.visible).toBe(true);
    expect(basicInstanced.visible).toBe(true);
    // Cloni rimossi, geometry/materiale condivisi intatti per il raster.
    expect(instancedParent.children).toEqual([instanced]);
    expect(instanced.geometry).toBe(instancedGeometry);
    expect(instanced.material).toBe(instancedMaterial);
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

  it("un gruppo marcato NO_PATH_TRACER sparisce in cattura e torna visibile dopo", () => {
    const scene = new THREE.Scene();
    const pipes = new THREE.Group();
    pipes.userData[NO_PATH_TRACER] = true;
    const supply = mesh(new THREE.MeshStandardMaterial());
    const ret = mesh(new THREE.MeshStandardMaterial());
    pipes.add(supply, ret);
    scene.add(pipes);
    const heatPump = mesh(new THREE.MeshStandardMaterial());
    scene.add(heatPump);

    withPathScene(scene, () => {
      // Tubi acqua PBR opachi: marcati, quindi fuori dal percorso tracciato.
      expect(supply.visible).toBe(false);
      expect(ret.visible).toBe(false);
      // La macchina (fuori dal gruppo tubi) resta visibile.
      expect(heatPump.visible).toBe(true);
    });

    expect(supply.visible).toBe(true);
    expect(ret.visible).toBe(true);
  });

  it("un'istanza PBR opaca marcata NO_PATH_TRACER non viene espansa e resta nascosta", () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const instanced = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshStandardMaterial(),
      2,
    );
    instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 1, 0));
    instanced.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2, 0, 0));
    const group = new THREE.Group();
    group.userData[NO_PATH_TRACER] = true;
    group.add(instanced);
    scene.add(group);

    withPathScene(scene, () => {
      expect(instanced.visible).toBe(false);
      // Nessun clone: marcata, l'istanza non si espande anche se PBR opaca.
      expect(group.children).toEqual([instanced]);
      let expanded = 0;
      scene.traverse((object) => {
        if (
          object instanceof THREE.Mesh &&
          !(object instanceof THREE.InstancedMesh) &&
          object.geometry === geometry
        )
          expanded++;
      });
      expect(expanded).toBe(0);
    });

    expect(instanced.visible).toBe(true);
    expect(group.children).toEqual([instanced]);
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

  it("se run() lancia, propaga l'errore e ripristina cloni, visibilità e materiali", () => {
    const scene = new THREE.Scene();
    const plant = new THREE.Group();
    plant.userData[NO_PATH_SHADOW] = true;
    const first = new THREE.MeshStandardMaterial();
    const second = new THREE.MeshStandardMaterial();
    const normalMap = new THREE.Texture();
    first.normalMap = normalMap;
    (first as { castShadow?: boolean }).castShadow = true;
    (second as { castShadow?: boolean }).castShadow = true;
    const materials = [first, second];
    const twoSlot = mesh(materials);
    plant.add(twoSlot);
    scene.add(plant);
    const clearLid = mesh(
      new THREE.MeshStandardMaterial({ transparent: true }),
    );
    scene.add(clearLid);
    const instanced = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial(),
      2,
    );
    instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 1, 0));
    instanced.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2, 0, 0));
    const parent = new THREE.Group();
    parent.add(instanced);
    scene.add(parent);

    let clonesDuring = 0;
    expect(() =>
      withPathScene(
        scene,
        () => {
          clonesDuring = parent.children.length - 1;
          throw new Error("boom");
        },
        { cleanFloor: true },
      ),
    ).toThrow("boom");

    expect(clonesDuring).toBe(2);
    expect(parent.children).toEqual([instanced]);
    expect(clearLid.visible).toBe(true);
    expect(instanced.visible).toBe(true);
    expect(twoSlot.visible).toBe(true);
    expect(twoSlot.material).toBe(materials);
    expect(first.normalMap).toBe(normalMap);
    expect((first as { castShadow?: boolean }).castShadow).toBe(true);
    expect((second as { castShadow?: boolean }).castShadow).toBe(true);
  });

  it("se l'espansione lancia al secondo clone, propaga e ripristina lo setup parziale", () => {
    const scene = new THREE.Scene();
    const plant = new THREE.Group();
    plant.userData[NO_PATH_SHADOW] = true;
    const first = new THREE.MeshStandardMaterial();
    const second = new THREE.MeshStandardMaterial();
    const normalMap = new THREE.Texture();
    const bumpMap = new THREE.Texture();
    first.normalMap = normalMap;
    first.bumpMap = bumpMap;
    (first as { castShadow?: boolean }).castShadow = true;
    (second as { castShadow?: boolean }).castShadow = true;
    const materials = [first, second];
    const twoSlot = mesh(materials);
    plant.add(twoSlot);
    scene.add(plant);
    const clearLid = mesh(
      new THREE.MeshStandardMaterial({ transparent: true }),
    );
    scene.add(clearLid);
    const floor = mesh(
      new THREE.MeshPhysicalMaterial({ roughness: 0.65, clearcoat: 0.12 }),
    );
    floor.userData[PATH_FLOOR] = true;
    scene.add(floor);
    const instanced = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial(),
      2,
    );
    instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 1, 0));
    instanced.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2, 0, 0));
    const parent = new THREE.Group();
    parent.add(instanced);
    scene.add(parent);
    // Stub ad-hoc: la prima istanza si espande (clone aggiunto al parent),
    // la seconda getMatrixAt lancia a metà setup, prima di run().
    const originalGetMatrixAt = instanced.getMatrixAt.bind(instanced);
    let getMatrixAtCalls = 0;
    instanced.getMatrixAt = (index: number, matrix: THREE.Matrix4) => {
      getMatrixAtCalls++;
      if (index === 1) throw new Error("getMatrixAt boom");
      originalGetMatrixAt(index, matrix);
    };

    let ran = false;
    expect(() =>
      withPathScene(
        scene,
        () => {
          ran = true;
        },
        { cleanFloor: true },
      ),
    ).toThrow("getMatrixAt boom");

    expect(ran).toBe(false);
    expect(getMatrixAtCalls).toBe(2);
    // Il clone già creato è rimosso; originali di nuovo visibili.
    expect(parent.children).toEqual([instanced]);
    expect(instanced.visible).toBe(true);
    expect(clearLid.visible).toBe(true);
    expect(twoSlot.visible).toBe(true);
    // Materiali appiattiti (multi-slot, normal/bump, ombre, pavimento) ripristinati.
    expect(twoSlot.material).toBe(materials);
    expect(first.normalMap).toBe(normalMap);
    expect(first.bumpMap).toBe(bumpMap);
    expect((first as { castShadow?: boolean }).castShadow).toBe(true);
    expect((second as { castShadow?: boolean }).castShadow).toBe(true);
    const floorMaterial = floor.material as THREE.MeshPhysicalMaterial;
    expect(floorMaterial.roughness).toBeCloseTo(0.65);
    expect(floorMaterial.clearcoat).toBeCloseTo(0.12);
  });

  it("un'istanza trasmissiva resta esclusa e non genera cloni", () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const glass = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshPhysicalMaterial({ transmission: 0.9 }),
      2,
    );
    glass.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 1, 0));
    glass.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2, 0, 0));
    const parent = new THREE.Group();
    parent.add(glass);
    scene.add(parent);

    withPathScene(scene, () => {
      expect(glass.visible).toBe(false);
      expect(parent.children).toEqual([glass]);
      let expanded = 0;
      scene.traverse((object) => {
        if (
          object instanceof THREE.Mesh &&
          !(object instanceof THREE.InstancedMesh) &&
          object.geometry === geometry
        )
          expanded++;
      });
      expect(expanded).toBe(0);
    });

    expect(glass.visible).toBe(true);
    expect(parent.children).toEqual([glass]);
  });

  it("un'istanza multi-materiale espande col primo materiale, visibile in cattura", () => {
    const scene = new THREE.Scene();
    const first = new THREE.MeshStandardMaterial();
    const second = new THREE.MeshStandardMaterial();
    const materials = [first, second];
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const instanced = new THREE.InstancedMesh(geometry, materials, 2);
    const firstInstance = new THREE.Matrix4().makeTranslation(0, 1, 0);
    const secondInstance = new THREE.Matrix4().makeTranslation(3, 0, 0);
    instanced.setMatrixAt(0, firstInstance);
    instanced.setMatrixAt(1, secondInstance);
    instanced.instanceMatrix.needsUpdate = true;
    instanced.position.set(1, 2, 0);
    const parent = new THREE.Group();
    parent.position.set(10, 0, 0);
    parent.add(instanced);
    scene.add(parent);

    withPathScene(scene, () => {
      expect(instanced.visible).toBe(false);
      expect(instanced.material).toBe(first);
      const clones = parent.children.filter(
        (child): child is THREE.Mesh =>
          child instanceof THREE.Mesh && child !== instanced,
      );
      expect(clones).toHaveLength(2);
      const expected = [firstInstance, secondInstance];
      clones.forEach((clone, index) => {
        expect(clone.material).toBe(first);
        expect(clone.visible).toBe(true);
        // matrixWorld già aggiornata da withPathScene, senza update manuale.
        const wanted = new THREE.Matrix4().multiplyMatrices(
          instanced.matrixWorld,
          expected[index],
        );
        clone.matrixWorld.elements.forEach((value, element) =>
          expect(value).toBeCloseTo(wanted.elements[element]),
        );
      });
    });

    expect(instanced.material).toBe(materials);
    expect(instanced.visible).toBe(true);
    expect(parent.children).toEqual([instanced]);
  });

  it("con count minore della capacità espande solo le istanze effettive", () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const instanced = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshStandardMaterial(),
      4,
    );
    instanced.count = 2;
    instanced.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 1, 0));
    instanced.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2, 0, 0));
    const parent = new THREE.Group();
    parent.add(instanced);
    scene.add(parent);

    withPathScene(scene, () => {
      expect(instanced.visible).toBe(false);
      const clones = parent.children.filter(
        (child): child is THREE.Mesh =>
          child instanceof THREE.Mesh && child !== instanced,
      );
      expect(clones).toHaveLength(2);
    });

    expect(instanced.visible).toBe(true);
    expect(parent.children).toEqual([instanced]);
    expect(instanced.count).toBe(2);
  });
});
