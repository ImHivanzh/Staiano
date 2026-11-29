"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { withPathScene } from "@/services/render3d/path-scene";
import { createDenoiseQuad } from "@/services/render3d/photo-denoise";

/**
 * F4 in stile D5: il path tracer accumula campioni sul canvas che l'operatore
 * sta guardando. L'istanza resta viva fra un render e l'altro: la compilazione
 * dello shader si paga una volta sola, non a ogni inquadratura.
 */
type Tracer = {
  samples: number;
  renderSample: () => void;
  setScene: (scene: THREE.Scene, camera: THREE.Camera) => unknown;
  updateCamera: () => void;
  renderDelay: number;
  fadeDuration: number;
  minSamples: number;
  renderToCanvas: boolean;
  target: { texture: THREE.Texture };
  tiles: THREE.Vector2;
};

/** three ≥ 0.183 vuole la camera in compileAsync, il pathtracer la omette. */
function patchCompile(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
  const original = renderer.compileAsync.bind(renderer);
  renderer.compileAsync = ((object: THREE.Object3D) =>
    original(object, camera)) as THREE.WebGLRenderer["compileAsync"];
}

export function PhotoMode({
  active,
  sceneKey,
  target,
  onSamples,
  onError,
}: {
  active: boolean;
  /** Cambia quando cambia la geometria: lì il BVH va ricostruito. */
  sceneKey: string;
  /** Campioni dopo i quali l'immagine si ferma. */
  target: number;
  onSamples?: (samples: number, complete: boolean) => void;
  onError?: (message: string) => void;
}) {
  const { gl, scene, camera, invalidate } = useThree();
  const tracer = useRef<Tracer | null>(null);
  const quad = useRef<ReturnType<typeof createDenoiseQuad> | null>(null);
  const builtKey = useRef("");
  const ready = useRef(false);
  const frozen = useRef(false);
  useEffect(() => {
    if (!active) {
      ready.current = false;
      frozen.current = false;
      return;
    }
    let cancelled = false;
    frozen.current = false;
    if (!tracer.current) {
      void import("three-gpu-pathtracer")
        .then(({ WebGLPathTracer }) => {
          if (cancelled) return;
          patchCompile(gl, camera);
          const instance = new WebGLPathTracer(gl) as unknown as Tracer;
          instance.renderDelay = 0;
          instance.fadeDuration = 0;
          instance.minSamples = 1;
          // Il denoiser disegna lui il risultato: niente blit del rumore.
          instance.renderToCanvas = false;
          withPathScene(scene, () => instance.setScene(scene, camera));
          builtKey.current = sceneKey;
          tracer.current = instance;
          ready.current = true;
          invalidate();
        })
        .catch((error: unknown) => {
          ready.current = false;
          onError?.(error instanceof Error ? error.message : String(error));
        });
    } else {
      if (builtKey.current !== sceneKey) {
        withPathScene(scene, () => tracer.current?.setScene(scene, camera));
        builtKey.current = sceneKey;
      } else {
        tracer.current.updateCamera();
      }
      ready.current = true;
      invalidate();
    }
    return () => {
      cancelled = true;
    };
  }, [active, scene, camera, gl, sceneKey, invalidate, onError]);
  useFrame(() => {
    const instance = tracer.current;
    if (!active || !ready.current || !instance || frozen.current) return;
    instance.renderSample();
    if (!quad.current) quad.current = createDenoiseQuad();
    const material = quad.current.material as THREE.ShaderMaterial;
    material.uniforms.map.value = instance.target.texture;
    material.uniforms.invResolution.value.set(
      1 / gl.domElement.width,
      1 / gl.domElement.height,
    );
    const previous = gl.autoClear;
    gl.autoClear = false;
    gl.setRenderTarget(null);
    quad.current.render(gl);
    gl.autoClear = previous;
    const complete = instance.samples >= target;
    if (complete) frozen.current = true;
    onSamples?.(instance.samples, complete);
    invalidate();
  }, 2);
  return null;
}
