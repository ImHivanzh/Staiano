import * as THREE from "three";

/**
 * Il path tracer accetta solo materiali PBR su mesh semplici: nasconde per un
 * istante cielo procedurale, flussi, contorni e instanze, poi ripristina tutto.
 */
export function withPathScene<T>(scene: THREE.Scene, run: () => T): T {
  const hidden: THREE.Object3D[] = [];
  scene.traverseVisible((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    const instanced = (mesh as unknown as { isInstancedMesh?: boolean })
      .isInstancedMesh;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const supported = list.every(
      (material) =>
        (material as THREE.MeshStandardMaterial).isMeshStandardMaterial ===
          true ||
        (material as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial ===
          true,
    );
    if (instanced || !supported) {
      hidden.push(mesh);
      mesh.visible = false;
    }
  });
  try {
    return run();
  } finally {
    for (const object of hidden) object.visible = true;
  }
}
