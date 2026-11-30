import type * as THREE from "three";

/**
 * three ≥ 0.183 vuole la camera in compileAsync, il pathtracer la omette.
 * Il renderer è condiviso fra più render: la patch si applica una volta sola,
 * altrimenti la catena cresce e resta legata alla camera del primo mount.
 */
export function patchPathCompile(
  renderer: THREE.WebGLRenderer,
  camera: THREE.Camera,
) {
  const patched = renderer as THREE.WebGLRenderer & {
    __staianoPathCompile?: boolean;
  };
  if (patched.__staianoPathCompile) return;
  patched.__staianoPathCompile = true;
  const original = renderer.compileAsync.bind(renderer);
  renderer.compileAsync = ((object: THREE.Object3D) =>
    original(object, camera)) as THREE.WebGLRenderer["compileAsync"];
}
