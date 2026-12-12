import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  SECTION_TARGET_TAG,
  applySectionPlanes,
  recaptureSectionPlanes,
  restoreSectionPlanes,
  sectionMaterialsSignature,
} from "./SectionController";

type FakeMaterial = {
  uuid: string;
  clippingPlanes: THREE.Plane[] | null;
  needsUpdate: boolean;
};

const material = (uuid: string, clippingPlanes: THREE.Plane[] | null = null): FakeMaterial => ({
  uuid,
  clippingPlanes,
  needsUpdate: false,
});

/** Mesh finta: `material` singolo o array, come gli holder Three.js. */
const mesh = (mat: FakeMaterial | FakeMaterial[]) => ({ material: mat });

/**
 * Scena finta minima per collectMaterials: traverse della scena elenca i
 * gruppi; ogni gruppo taggato rifà traverse sui propri figli (se stessa).
 */
function fakeScene(groups: { tagged: boolean; children: unknown[] }[]) {
  const makeGroup = (group: { tagged: boolean; children: unknown[] }) => ({
    userData: { [SECTION_TARGET_TAG]: group.tagged },
    traverse: (cb: (child: unknown) => void) => {
      for (const child of group.children) cb(child);
    },
  });
  const built = groups.map(makeGroup);
  return {
    traverse: (cb: (child: unknown) => void) => {
      for (const group of built) cb(group);
    },
  } as unknown as THREE.Scene;
}

describe("applySectionPlanes / restoreSectionPlanes", () => {
  it("imposta i piani ai materiali taggati (dedup per uuid) e li ripristina allo smontaggio", () => {
    const planes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)];
    const original = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 1)];
    const shared = material("shared", original);
    const sameUuid = material("shared");
    const plain = material("plain");
    const untagged = material("untagged");
    const scene = fakeScene([
      // Stesso materiale su più mesh + array di materiali: una sola voce per uuid.
      { tagged: true, children: [mesh(shared), mesh([shared, sameUuid, plain])] },
      { tagged: false, children: [mesh(untagged)] },
    ]);

    const touched = applySectionPlanes(scene, planes);

    expect(touched.map((t) => t.material.uuid).sort()).toEqual(["plain", "shared"]);
    expect(shared.clippingPlanes).toBe(planes);
    expect(plain.clippingPlanes).toBe(planes);
    expect(shared.needsUpdate).toBe(true);
    expect(untagged.clippingPlanes).toBeNull();
    // Lo snapshot conserva i piani originali di ciascun materiale.
    expect(touched.find((t) => t.material === shared)?.clippingPlanes).toBe(original);
    expect(touched.find((t) => t.material === plain)?.clippingPlanes).toBeNull();

    // Oltre il taglio: un colore diverso per i piani non deve confondere lo snapshot.
    shared.needsUpdate = false;
    restoreSectionPlanes(touched);
    expect(shared.clippingPlanes).toBe(original);
    expect(plain.clippingPlanes).toBeNull();
    expect(shared.needsUpdate).toBe(true);
  });

  it("ricattura a nuovo materiale in scena: clippa il nuovo, snapshot dei vecchi invariato", () => {
    const planes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)];
    const original = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 1)];
    const old = material("old", original);
    const children: unknown[] = [mesh(old)];
    const scene = fakeScene([{ tagged: true, children }]);
    const first = applySectionPlanes(scene, planes);
    const signatureBefore = sectionMaterialsSignature(scene);
    expect(old.clippingPlanes).toBe(planes);

    // GLB caricato in async: nuovo materiale taggato in scena.
    const added = material("added");
    children.push(mesh(added));
    expect(sectionMaterialsSignature(scene)).not.toBe(signatureBefore);

    const second = recaptureSectionPlanes(scene, planes, first);
    expect(added.clippingPlanes).toBe(planes);
    expect(old.clippingPlanes).toBe(planes);
    // Snapshot del vecchio invariato: gli originali pre-clipping, non i piani.
    expect(second.find((t) => t.material === old)?.clippingPlanes).toBe(original);
    expect(second.find((t) => t.material === added)?.clippingPlanes).toBeNull();

    // Ripristino dopo ricattura: vecchio torna all'originale, nuovo a null.
    restoreSectionPlanes(second);
    expect(old.clippingPlanes).toBe(original);
    expect(added.clippingPlanes).toBeNull();
  });

  it("senza gruppi taggati non tocca nulla", () => {
    const mat = material("lonely");
    const scene = fakeScene([{ tagged: false, children: [mesh(mat)] }]);
    const planes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), 0)];
    expect(applySectionPlanes(scene, planes)).toEqual([]);
    expect(mat.clippingPlanes).toBeNull();
  });
});
