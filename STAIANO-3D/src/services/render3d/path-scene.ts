import * as THREE from "three";

/**
 * Marcatori letti dal tracer.
 * - `NO_PATH_SHADOW` sugli impianti: restano visibili ma non proiettano ombra.
 * - `PATH_FLOOR` sui pavimenti: in F4 diventano opachi, così l'ombra degli
 *   impianti non si specchia nel legno.
 * - `NO_PATH_TRACER` sui tubi acqua idronici: in F4/package path non devono
 *   vedersi affatto (restano visibili in raster), come i flussi.
 */
export const NO_PATH_SHADOW = "noPathShadow";
export const PATH_FLOOR = "pathFloor";
export const NO_PATH_TRACER = "noPathTracer";

type ShadowFlag = THREE.Material & { castShadow?: boolean };
type FlatFloor = THREE.MeshPhysicalMaterial & {
  roughness: number;
  metalness: number;
  clearcoat: number;
  envMapIntensity: number;
};

function tagged(object: THREE.Object3D, key: string) {
  for (let node: THREE.Object3D | null = object; node; node = node.parent)
    if (node.userData?.[key] === true) return true;
  return false;
}

export type PathSceneOptions = {
  /**
   * F4: macchine, plenum e flessibili non proiettano ombra e il pavimento
   * perde riflesso, così l'impianto sospeso non disegna ombre sulla stanza.
   */
  cleanFloor?: boolean;
};

/**
 * Il path tracer accetta un solo materiale per mesh e non legge
 * `instanceMatrix`: nasconde per un istante cielo procedurale, flussi e
 * contorni, espande le istanze PBR opache in mesh normali (stessa geometry e
 * stesso materiale, fratelli dell'originale poi nascosta), poi ripristina
 * tutto. Non si toccano i materiali: il tracer li cattura alla costruzione
 * della scena e modificarli durante la cattura azzera l'accumulo dei campioni.
 */
export function withPathScene<T>(
  scene: THREE.Scene,
  run: () => T,
  options: PathSceneOptions = {},
): T {
  const hidden: THREE.Object3D[] = [];
  const unshadowed: { material: ShadowFlag; castShadow?: boolean }[] = [];
  const flattenedFloor: {
    material: FlatFloor;
    roughness: number;
    metalness: number;
    clearcoat: number;
    envMapIntensity: number;
  }[] = [];
  const touched = new Set<THREE.Material>();
  const floorsTouched = new Set<THREE.Material>();
  const multi: {
    mesh: THREE.Mesh;
    material: THREE.Material | THREE.Material[];
  }[] = [];
  const flattened: {
    material: THREE.MeshStandardMaterial;
    normalMap: THREE.Texture | null;
    bumpMap: THREE.Texture | null;
  }[] = [];
  const toExpand: THREE.InstancedMesh[] = [];
  const clones: THREE.Mesh[] = [];
  try {
    scene.traverseVisible((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const instanced = (mesh as unknown as { isInstancedMesh?: boolean })
        .isInstancedMesh;
      const list = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      const main = list[0] as THREE.MeshStandardMaterial;
      const physical = main as THREE.MeshPhysicalMaterial;
      const pbr =
        main.isMeshStandardMaterial === true ||
        physical.isMeshPhysicalMaterial === true;
      // Il tracer non sa fondere trasparenza e trasmissione: i vetri
      // diventerebbero lastre piene e il terreno/soffitto a copertura parziale
      // diventa sale e pepe. Si tolgono dal percorso tracciato.
      // Il controsoffitto OPACO invece resta: è il coperchio che chiude la scena
      // e ferma il sole, altrimenti i flessibili e le macchine sopra la lastra
      // proiettano ombre nel vuoto. Quello semitrasparente (dossier, riferimento)
      // cade qui sotto: non è tracciabile e farebbe l'alone bianco dei faretti.
      const opaque = main.transparent !== true;
      // Istanza catturabile: PBR opaco senza trasmissione (un array di materiali
      // viene appiattito al primo, come per le mesh normali qui sotto). Viene
      // espansa dopo la traversata; le altre istanze restano nascoste.
      const noTracer = tagged(mesh, NO_PATH_TRACER);
      const expandable =
        instanced &&
        pbr &&
        opaque &&
        !(physical.transmission > 0) &&
        !noTracer;
      if (
        noTracer ||
        (instanced && !expandable) ||
        !pbr ||
        !opaque ||
        physical.transmission > 0
      ) {
        hidden.push(mesh);
        mesh.visible = false;
        return;
      }
      if (options.cleanFloor && tagged(mesh, NO_PATH_SHADOW)) {
        for (const material of list) {
          if (touched.has(material)) continue;
          touched.add(material);
          const flag = material as ShadowFlag;
          unshadowed.push({ material: flag, castShadow: flag.castShadow });
          flag.castShadow = false;
        }
      }
      if (options.cleanFloor && tagged(mesh, PATH_FLOOR)) {
        for (const material of list) {
          if (floorsTouched.has(material)) continue;
          floorsTouched.add(material);
          const flat = material as FlatFloor;
          flattenedFloor.push({
            material: flat,
            roughness: flat.roughness,
            metalness: flat.metalness,
            clearcoat: flat.clearcoat,
            envMapIntensity: flat.envMapIntensity,
          });
          flat.roughness = 1;
          flat.metalness = 0;
          flat.clearcoat = 0;
          flat.envMapIntensity = 0;
        }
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
      if (expandable) toExpand.push(mesh as THREE.InstancedMesh);
    });
    // Espansione istanze: un clone per istanza, nello stesso parent (mai figlio
    // dell'originale, che verrà nascosta), con matrice
    // parentInverse × matrixWorld × matrice d'istanza. Geometry e materiale
    // sono condivisi con l'originale e NON vengono disposti alla rimozione.
    if (toExpand.length) {
      scene.updateMatrixWorld(true);
      const instanceMatrix = new THREE.Matrix4();
      for (const instancedMesh of toExpand) {
        const parent = instancedMesh.parent;
        hidden.push(instancedMesh);
        instancedMesh.visible = false;
        if (!parent) continue;
        const base = new THREE.Matrix4()
          .copy(parent.matrixWorld)
          .invert()
          .multiply(instancedMesh.matrixWorld);
        for (let index = 0; index < instancedMesh.count; index++) {
          instancedMesh.getMatrixAt(index, instanceMatrix);
          const clone = new THREE.Mesh(
            instancedMesh.geometry,
            instancedMesh.material as THREE.Material,
          );
          // Tracciato prima dell'add: se il setup si ferma a metà, il finally
          // rimuove anche i cloni parziali (parent null = rimozione no-op).
          clones.push(clone);
          clone.matrixAutoUpdate = false;
          clone.matrix.copy(base).multiply(instanceMatrix);
          clone.castShadow = instancedMesh.castShadow;
          clone.receiveShadow = instancedMesh.receiveShadow;
          clone.layers.mask = instancedMesh.layers.mask;
          parent.add(clone);
        }
      }
      scene.updateMatrixWorld(true);
    }
    return run();
  } finally {
    for (const entry of unshadowed)
      entry.material.castShadow = entry.castShadow;
    for (const entry of flattenedFloor) {
      entry.material.roughness = entry.roughness;
      entry.material.metalness = entry.metalness;
      entry.material.clearcoat = entry.clearcoat;
      entry.material.envMapIntensity = entry.envMapIntensity;
    }
    for (const entry of flattened) {
      entry.material.normalMap = entry.normalMap;
      entry.material.bumpMap = entry.bumpMap;
    }
    for (const entry of multi) entry.mesh.material = entry.material;
    for (const clone of clones) clone.parent?.remove(clone);
    for (const object of hidden) object.visible = true;
  }
}
