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

/**
 * Zero-initialized SurfaceRecord (field order of the upstream struct):
 * the pathtracer declares `SurfaceRecord surf;`/`fogSurface;` bare, and the
 * fog path writes only a subset of fields, leaving the rest undefined when
 * they reach bsdfSample. Initializing cannot change the result: on
 * HIT_SURFACE every field is overwritten before use, and on SKIP_SURFACE
 * the record is never read. Note: D3D still emits X4000 for these inout
 * struct parameters even when fully initialized (verified in dev) — that
 * residual warning is a compiler false positive, not an actual read of
 * undefined values.
 */
const SURFACE_RECORD_ZERO =
  "SurfaceRecord(false, vec3(0.0), false, vec3(0.0), mat3(1.0), mat3(1.0), " +
  "0.0, 0.0, 0.0, 0.0, 0.0, vec3(0.0), vec3(0.0), 0.0, 0.0, false, vec3(0.0), " +
  "0.0, vec3(0.0), mat3(1.0), mat3(1.0), 0.0, 0.0, 0.0, 0.0, vec3(0.0), 0.0, " +
  "0.0, 0.0, 0.0, vec3(0.0), 0.0)";

export function patchPathTracerShader(tracer: unknown) {
  const inner = tracer as {
    _pathTracer?: { material?: THREE.ShaderMaterial };
    _lowResPathTracer?: { material?: THREE.ShaderMaterial };
  } | null;
  if (!inner) return;
  // The tracer owns two renderers (full-res and low-res preview), each with
  // its own material instance: both compile the same fragment shader.
  for (const material of [
    inner._pathTracer?.material,
    inner._lowResPathTracer?.material,
  ] as (THREE.ShaderMaterial & { __staianoSurfInit?: boolean })[]) {
    if (!material || material.__staianoSurfInit) continue;
    material.__staianoSurfInit = true;
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          /\bSurfaceRecord surf;/,
          `SurfaceRecord surf = ${SURFACE_RECORD_ZERO};`,
        )
        .replace(
          /\bSurfaceRecord fogSurface;/,
          `SurfaceRecord fogSurface = ${SURFACE_RECORD_ZERO};`,
        );
    };
  }
}
