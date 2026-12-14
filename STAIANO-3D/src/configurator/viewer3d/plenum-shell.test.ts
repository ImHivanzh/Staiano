import { expect, it } from "vitest";
import * as THREE from "three";
import {
  attachedPlenumFaces,
  attachedPlenumInlet,
  directPlenumOpening,
  directPlenumRectSize,
  plenumFaceGeometry,
  plenumOpeningFaceMm,
} from "./plenum-shell";

it("cuts each circular port while retaining the surrounding sheet", () => {
  const geometry = plenumFaceGeometry(0.8, 0.3, [
    { x: -0.25, y: 0, radius: 0.07 },
    { x: 0, y: 0, radius: 0.07 },
    { x: 0.25, y: 0, radius: 0.07 },
  ]);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  const ray = new THREE.Raycaster();
  for (const x of [-0.25, 0, 0.25]) {
    ray.set(new THREE.Vector3(x, 0, 1), new THREE.Vector3(0, 0, -1));
    expect(ray.intersectObject(mesh)).toHaveLength(0);
  }
  ray.set(new THREE.Vector3(0.12, 0, 1), new THREE.Vector3(0, 0, -1));
  expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
  geometry.dispose();
  material.dispose();
});

it("leaves a rectangular grille inlet open with a metal flange and inward sheet thickness", () => {
  const geometry = plenumFaceGeometry(0.6, 0.4, [], {
    width: 0.576,
    height: 0.376,
  });
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const face = new THREE.Mesh(geometry, material);
  const ray = new THREE.Raycaster(
    new THREE.Vector3(0, 0, 0.1),
    new THREE.Vector3(0, 0, -1),
  );
  expect(ray.intersectObject(face)).toHaveLength(0);
  ray.ray.origin.x = 0.295;
  expect(ray.intersectObject(face).length).toBeGreaterThan(0);
  geometry.computeBoundingBox();
  expect(geometry.boundingBox!.min.z).toBeCloseTo(-0.0015);
  expect(geometry.boundingBox!.max.z).toBeCloseTo(0);
  expect(geometry.groups.length).toBeLessThanOrEqual(3);
  geometry.dispose();
  material.dispose();
});

it("keeps off-centre duct openings aligned on all six faces", () => {
  const faces = attachedPlenumFaces(
    0.8,
    0.4,
    0.3,
    [
      { side: "front", x: 0.15, y: 0.15, z: 0.07, radius: 0.025 },
      { side: "rear", x: 0.15, y: -0.15, z: 0.07, radius: 0.025 },
      { side: "top", x: 0.15, y: 0.06, z: 0.2, radius: 0.025 },
      { side: "bottom", x: 0.15, y: 0.06, z: -0.2, radius: 0.025 },
      { side: "left", x: -0.4, y: 0.06, z: 0.07, radius: 0.025 },
      { side: "right", x: 0.4, y: 0.06, z: 0.07, radius: 0.025 },
    ],
    null,
  );
  const centres = [
    [0.15, 0.07, 0.15],
    [0.15, 0.07, -0.15],
    [0.15, 0.2, 0.06],
    [0.15, -0.2, 0.06],
    [-0.4, 0.07, 0.06],
    [0.4, 0.07, 0.06],
  ];
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (let i = 0; i < faces.length; i++) {
    const face = faces[i];
    const mesh = new THREE.Mesh(face.geometry, material);
    mesh.position.set(...face.position);
    mesh.rotation.set(...face.rotation);
    mesh.updateMatrixWorld(true);
    const normal = new THREE.Vector3(0, 0, 1).applyEuler(mesh.rotation);
    const centre = new THREE.Vector3(
      ...(centres[i] as [number, number, number]),
    );
    const ray = new THREE.Raycaster(
      centre.clone().addScaledVector(normal, 0.1),
      normal.clone().negate(),
    );
    expect(ray.intersectObject(mesh), face.side).toHaveLength(0);
    face.geometry.dispose();
  }
  material.dispose();
});

it("opens the EDSC bottom outlet independently of its lateral duct inlet", () => {
  const faces = attachedPlenumFaces(
    0.3,
    0.25,
    0.3,
    [{ side: "rear", x: 0, y: -0.15, z: 0, radius: 0.0625 }],
    { side: "bottom", radius: 0.0625 },
  );
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for (const face of faces.filter(
    (face) => face.side === "bottom" || face.side === "rear",
  )) {
    const mesh = new THREE.Mesh(face.geometry, material);
    const ray = new THREE.Raycaster(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, -1),
    );
    expect(ray.intersectObject(mesh), face.side).toHaveLength(0);
  }
  faces.forEach((face) => face.geometry.dispose());
  material.dispose();
});

it("clamps the EDLS ceiling inlet to the 90 mm face (was 125 mm)", () => {
  const inlet = attachedPlenumInlet({
    side: "bottom",
    plenumWidthMm: 2050,
    plenumCrossMm: 149,
    faceWidthMm: 2050,
    faceHeightMm: 90,
    circular: false,
  });
  expect(inlet).toMatchObject({ side: "bottom" });
  if (!inlet || !("width" in inlet)) throw new Error("rectangular inlet expected");
  expect(inlet.width).toBeLessThanOrEqual(2.038);
  expect(inlet.width).toBeCloseTo(2.026);
  expect(inlet.height).toBeCloseTo(0.078);
});

it("clamps the wall inlet cross to the terminal face height", () => {
  const inlet = attachedPlenumInlet({
    side: "front",
    plenumWidthMm: 1000,
    plenumCrossMm: 300,
    faceWidthMm: 1000,
    faceHeightMm: 200,
    circular: false,
  });
  if (!inlet || !("width" in inlet)) throw new Error("rectangular inlet expected");
  expect(inlet.height).toBeCloseTo(0.188);
});

it("leaves the inlet unchanged when the plenum already fits the face", () => {
  const inlet = attachedPlenumInlet({
    side: "bottom",
    plenumWidthMm: 500,
    plenumCrossMm: 90,
    faceWidthMm: 500,
    faceHeightMm: 90,
    circular: false,
  });
  if (!inlet || !("width" in inlet)) throw new Error("rectangular inlet expected");
  expect(inlet.height).toBeCloseTo(0.066);
  expect(inlet.width).toBeCloseTo(0.476);
});

it("clamps a circular inlet to the short face side and keeps a fitting one", () => {
  const clamped = attachedPlenumInlet({
    side: "bottom",
    plenumWidthMm: 595,
    plenumCrossMm: 595,
    faceWidthMm: 595,
    faceHeightMm: 200,
    circular: true,
    nominalDiameterMm: 315,
  });
  if (!clamped || !("radius" in clamped)) throw new Error("circular inlet expected");
  expect(clamped.radius).toBeCloseTo(0.094);

  const fitting = attachedPlenumInlet({
    side: "bottom",
    plenumWidthMm: 595,
    plenumCrossMm: 595,
    faceWidthMm: 595,
    faceHeightMm: 595,
    circular: true,
    nominalDiameterMm: 160,
  });
  if (!fitting || !("radius" in fitting)) throw new Error("circular inlet expected");
  expect(fitting.radius).toBeCloseTo(0.08);
});

it("keeps the face axes for a horizontal wall terminal", () => {
  expect(
    plenumOpeningFaceMm({
      side: "front",
      faceWidthMm: 2050,
      faceHeightMm: 90,
      wallVertical: false,
    }),
  ).toEqual({ widthMm: 2050, heightMm: 90 });
  expect(
    plenumOpeningFaceMm({ side: "front", faceWidthMm: 2050, faceHeightMm: 90 }),
  ).toEqual({ widthMm: 2050, heightMm: 90 });
});

it("swaps the face axes for a vertical wall terminal", () => {
  expect(
    plenumOpeningFaceMm({
      side: "front",
      faceWidthMm: 2050,
      faceHeightMm: 90,
      wallVertical: true,
    }),
  ).toEqual({ widthMm: 90, heightMm: 2050 });
});

it("keeps the face axes on the ceiling even with wallVertical set", () => {
  expect(
    plenumOpeningFaceMm({
      side: "bottom",
      faceWidthMm: 2050,
      faceHeightMm: 90,
      wallVertical: true,
    }),
  ).toEqual({ widthMm: 2050, heightMm: 90 });
});

it("clamps a vertical wall EDLS inlet on the short side, height untouched", () => {
  const faceMm = plenumOpeningFaceMm({
    side: "front",
    faceWidthMm: 2050,
    faceHeightMm: 90,
    wallVertical: true,
  });
  const inlet = attachedPlenumInlet({
    side: "front",
    plenumWidthMm: 2050,
    plenumCrossMm: 240,
    faceWidthMm: faceMm.widthMm,
    faceHeightMm: faceMm.heightMm,
    circular: false,
  });
  if (!inlet || !("width" in inlet)) throw new Error("rectangular inlet expected");
  expect(inlet.width * 1000).toBeLessThanOrEqual(90 - 12);
  expect(inlet.width).toBeCloseTo(0.078);
  expect(inlet.height * 1000).toBeLessThanOrEqual(2050 - 12);
  expect(inlet.height).toBeCloseTo(0.216);
});

it("bocchetta diretta sul corpo: apertura sempre sul fondo, anche a parete (EGA6)", () => {
  // La posa diretta sta sotto il corpo per ogni montaggio: con il foro sulla
  // faccia frontale il fondo restava pieno e copriva la griglia (incassata
  // dietro la lamiera in F4).
  const ega = directPlenumOpening({
    shape: "rectangle",
    faceWidthMm: 600,
    faceHeightMm: 400,
    plenumWidthMm: 700,
    boxDepthM: 0.56,
  });
  expect(ega).not.toBeNull();
  expect(ega!.side).toBe("bottom");
  expect(ega!.opening).toEqual({ width: 0.588, height: 0.388 });
  // Faccia più grande del corpo: il rettangolo si clampa a plenum e box.
  const clamped = directPlenumOpening({
    shape: "rectangle",
    faceWidthMm: 600,
    faceHeightMm: 400,
    plenumWidthMm: 500,
    boxDepthM: 0.3,
  });
  expect(clamped!.opening).toEqual({ width: 0.49, height: 0.29 });
  // Circolare a parete: raggio sul fondo, clampato su faccia (meno cornice).
  const round = directPlenumOpening({
    shape: "circle",
    nominalDiameterMm: 500,
    faceWidthMm: 300,
    faceHeightMm: 300,
    plenumWidthMm: 400,
    boxDepthM: 0.3,
  });
  expect(round).not.toBeNull();
  expect(round!.side).toBe("bottom");
  expect(round!.opening).toEqual({ radius: 0.144 });
  // Nominale contenuto nella faccia: il raggio resta quello del collo.
  const neck = directPlenumOpening({
    shape: "circle",
    nominalDiameterMm: 200,
    faceWidthMm: 300,
    faceHeightMm: 300,
    plenumWidthMm: 400,
    boxDepthM: 0.56,
  });
  expect(neck!.opening).toEqual({ radius: 0.1 });
  // Senza nominale: collo dalla faccia, mai un rettangolo sotto una tonda.
  const unnamed = directPlenumOpening({
    shape: "circle",
    faceWidthMm: 250,
    faceHeightMm: 250,
    plenumWidthMm: 400,
    boxDepthM: 0.4,
  });
  expect(unnamed!.side).toBe("bottom");
  expect(unnamed!.opening).toEqual({ radius: 0.119 });
});

it("foro diretto bottom EGA: usa l'altezza di faccia, non la depthMm assente (era 20 mm)", () => {
  // Bocchetta EGA 600x400: depthMm null a catalogo. Il foro bottom deve
  // seguire la faccia (400 mm meno 12 mm di cornice), clampato sul corpo.
  const size = directPlenumRectSize({
    faceWidthMm: 600,
    faceHeightMm: 400,
    boundWidthM: 0.89,
    boundHeightM: 0.55,
  });
  expect(size).not.toBeNull();
  expect(size!.width).toBeCloseTo(0.588);
  expect(size!.height).toBeCloseTo(0.388);
  expect(size!.height).toBeGreaterThan(0.02);
  // Con corpo più basso della faccia il clamp resta sul corpo.
  const clamped = directPlenumRectSize({
    faceWidthMm: 600,
    faceHeightMm: 400,
    boundWidthM: 0.89,
    boundHeightM: 0.3,
  });
  expect(clamped!.height).toBeCloseTo(0.3);
});

it("returns no circular inlet without a nominal diameter", () => {
  expect(
    attachedPlenumInlet({
      side: "front",
      plenumWidthMm: 595,
      plenumCrossMm: 595,
      faceWidthMm: 595,
      faceHeightMm: 595,
      circular: true,
    }),
  ).toBeNull();
});
