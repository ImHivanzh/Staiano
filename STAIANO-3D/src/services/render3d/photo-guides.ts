"use client";

import * as THREE from "three";

/**
 * Guide geometriche per il denoise OIDN: albedo e normale alla stessa
 * risoluzione della traccia. La rete usa le guide per distinguere la tessitura
 * dalla grana dei campioni; senza, appiattisce ogni dettaglio fine.
 *
 * Le passate vanno chiamate dentro `withPathScene`: così vedono la stessa scena
 * che il tracer ha tracciato (vetri e flussi nascosti, pavimento appiattito).
 */
export type Guides = {
  /** RGBA, prima riga in alto come vuole OIDN. */
  albedo: Uint8Array;
  normal: Uint8Array;
};

/** Righe dal basso in alto: WebGL parte dal basso, OIDN dal primo pixel in alto. */
export function flipBytesRows(
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
) {
  const result = new Uint8Array(data.length);
  const row = width * 4;
  for (let y = 0; y < height; y++) {
    const source = (height - 1 - y) * row;
    result.set(data.subarray(source, source + row), y * row);
  }
  return result;
}

/**
 * Albedo di un materiale: colore di base e mappa, senza illuminazione. È quello
 * che OIDN si aspetta come guida, e tiene distinti legno, lamiera e intonaco.
 */
function albedoMaterial(source: THREE.Material) {
  const pbr = source as THREE.MeshStandardMaterial;
  const material = new THREE.MeshBasicMaterial({
    color: pbr.color ? pbr.color.clone() : new THREE.Color(0.6, 0.6, 0.6),
    map: pbr.map ?? null,
    vertexColors: pbr.vertexColors === true,
    // Dall'interno di una stanza si vedono anche le facce posteriori: senza
    // questo l'albedo avrebbe buchi proprio sulle pareti del locale.
    side: THREE.DoubleSide,
  });
  material.name = "albedo-guide";
  return material;
}

/**
 * Renderizza albedo e normale su un target 8 bit della misura del tracer.
 * Restituisce `null` se il contesto WebGL non collabora: il chiamante resta sul
 * denoise senza guide.
 */
export function renderGuides(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
): Guides | null {
  if (width < 1 || height < 1) return null;
  const target = new THREE.WebGLRenderTarget(width, height, {
    depthBuffer: true,
    stencilBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    type: THREE.UnsignedByteType,
  });
  const previousTarget = gl.getRenderTarget();
  const previousAutoClear = gl.autoClear;
  const pixels = new Uint8Array(width * height * 4);
  const swapped: {
    mesh: THREE.Mesh;
    material: THREE.Material | THREE.Material[];
  }[] = [];
  const created: THREE.Material[] = [];
  const normalMaterial = new THREE.MeshNormalMaterial({
    side: THREE.DoubleSide,
  });
  try {
    gl.autoClear = true;
    scene.traverseVisible((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const source = Array.isArray(mesh.material)
        ? mesh.material[0]
        : mesh.material;
      const material = albedoMaterial(source);
      created.push(material);
      swapped.push({ mesh, material: mesh.material });
      mesh.material = material;
    });
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, camera);
    gl.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    const albedo = flipBytesRows(pixels, width, height);

    for (const entry of swapped) entry.mesh.material = entry.material;
    swapped.length = 0;
    scene.overrideMaterial = normalMaterial;
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, camera);
    gl.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    return { albedo, normal: flipBytesRows(pixels, width, height) };
  } catch (error) {
    console.warn("Guide di denoise non riuscite:", error);
    return null;
  } finally {
    scene.overrideMaterial = null;
    for (const entry of swapped) entry.mesh.material = entry.material;
    for (const material of created) material.dispose();
    normalMaterial.dispose();
    target.dispose();
    gl.setRenderTarget(previousTarget);
    gl.autoClear = previousAutoClear;
  }
}
