import * as THREE from "three";
import { XRAY_TAG } from "@/configurator/viewer3d/xray";

/**
 * Superfici che devono illuminare senza vedersi: le strisce LED restano fuori
 * dalla camera e la stanza è accesa dalle point light del perimetro.
 */
export const PATH_CAMERA_HIDDEN = "staianoPathCameraHidden";

/**
 * Il path tracer accetta un solo materiale per mesh: nasconde per un istante
 * cielo procedurale, flussi, contorni e instanze, poi ripristina tutto.
 * Non si toccano i materiali: il tracer li cattura alla costruzione della scena
 * e modificarli durante la cattura azzera l'accumulo dei campioni.
 */
export function withPathScene<T>(scene: THREE.Scene, run: () => T): T {
  const hidden: THREE.Object3D[] = [];
  const multi: {
    mesh: THREE.Mesh;
    material: THREE.Material | THREE.Material[];
  }[] = [];
  const flattened: {
    material: THREE.MeshStandardMaterial;
    normalMap: THREE.Texture | null;
    bumpMap: THREE.Texture | null;
  }[] = [];
  scene.traverseVisible((object) => {
    if (object.userData?.[PATH_CAMERA_HIDDEN] === true) {
      hidden.push(object);
      object.visible = false;
      return;
    }
    // I soffitti nel 3D sono riferimenti semitrasparenti; nel tracer la loro
    // copia opaca è una superficie vera, illuminata dai faretti: è l'alone
    // bianco. Si tolgono come nel render del dossier.
    if (object.userData?.[XRAY_TAG] === "ceiling") {
      object.traverse((child) => {
        if (!child.visible) return;
        hidden.push(child);
        child.visible = false;
      });
      return;
    }
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const instanced = (mesh as unknown as { isInstancedMesh?: boolean })
      .isInstancedMesh;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const main = list[0] as THREE.MeshStandardMaterial;
    const physical = main as THREE.MeshPhysicalMaterial;
    const pbr =
      main.isMeshStandardMaterial === true ||
      physical.isMeshPhysicalMaterial === true;
    // Il tracer non sa fondere trasparenza e trasmissione: i vetri
    // diventerebbero lastre piene e il terreno/soffitto a copertura parziale
    // diventa sale e pepe. Si tolgono dal percorso tracciato.
    const opaque = main.transparent !== true;
    if (instanced || !pbr || !opaque || physical.transmission > 0) {
      hidden.push(mesh);
      mesh.visible = false;
      return;
    }
    // Il tracer costruisce un gruppo per mesh, non per slot: con un array di
    // materiali ogni mesh successiva legge il materiale sbagliato (muri
    // colorati e macchie che non spariscono con più campioni). La faccia
    // principale è la prima; le altre servono solo al raster.
    if (Array.isArray(mesh.material)) {
      multi.push({ mesh, material: mesh.material });
      mesh.material = main;
    }
    // Le mappe di normale/bump sono lette dal tracer con la base tangente
    // sbagliata: ogni pixel riceve una normale fissa diversa e il render
    // mostra un reticolo di puntini che non sparisce con più campioni.
    if (main.normalMap || main.bumpMap) {
      flattened.push({
        material: main,
        normalMap: main.normalMap,
        bumpMap: main.bumpMap,
      });
      main.normalMap = null;
      main.bumpMap = null;
    }
  });
  try {
    return run();
  } finally {
    for (const entry of flattened) {
      entry.material.normalMap = entry.normalMap;
      entry.material.bumpMap = entry.bumpMap;
    }
    for (const entry of multi) entry.mesh.material = entry.material;
    for (const object of hidden) object.visible = true;
  }
}
