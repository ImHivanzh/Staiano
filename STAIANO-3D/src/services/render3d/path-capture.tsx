"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { encodeJpeg, flipRows } from "./jpeg";
import { withPathScene } from "./path-scene";

/**
 * Path tracer progressivo (three-gpu-pathtracer) come motore alternativo del
 * dossier: illuminazione globale, ombre morbide e riflessi veri. Il pacchetto è
 * importato solo quando serve: la vista 3D resta sul raster.
 */
type Tracer = {
  samples: number;
  renderSample: () => void;
  setScene: (scene: THREE.Scene, camera: THREE.Camera) => unknown;
  renderDelay: number;
  fadeDuration: number;
  minSamples: number;
};

/** three ≥ 0.183 vuole la camera in compileAsync, il pathtracer la omette. */
function patchCompile(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
  const original = renderer.compileAsync.bind(renderer);
  renderer.compileAsync = ((object: THREE.Object3D) =>
    original(object, camera)) as THREE.WebGLRenderer["compileAsync"];
}

export function PathCapture({
  ready,
  samples,
  onCapture,
  onSample,
  onError,
}: {
  ready: boolean;
  samples: number;
  onCapture: (bytes: Uint8Array, width: number, height: number) => void;
  onSample?: (done: number, total: number) => void;
  onError: (error: Error) => void;
}) {
  const { gl, scene, camera } = useThree();
  const tracer = useRef<Tracer | null>(null);
  const buildStarted = useRef(false);
  const completed = useRef(false);
  const frame = useRef(0);
  useEffect(() => {
    const lost = () =>
      onError(
        new Error("Contesto WebGL perso durante il path tracing del render."),
      );
    gl.domElement.addEventListener("webglcontextlost", lost);
    return () => gl.domElement.removeEventListener("webglcontextlost", lost);
  }, [gl, onError]);
  useFrame(() => {
    if (completed.current || !ready) return;
    frame.current++;
    if (!tracer.current) {
      if (buildStarted.current || frame.current < 6) return;
      buildStarted.current = true;
      void import("three-gpu-pathtracer")
        .then(({ WebGLPathTracer }) => {
          if (completed.current) return;
          patchCompile(gl, camera);
          const instance = new WebGLPathTracer(gl) as unknown as Tracer;
          instance.renderDelay = 0;
          instance.fadeDuration = 0;
          instance.minSamples = 1;
          withPathScene(scene, () => instance.setScene(scene, camera));
          tracer.current = instance;
        })
        .catch((error: unknown) =>
          onError(
            new Error(
              `Path tracing non disponibile in questo browser: ${
                error instanceof Error ? error.message : String(error)
              }`,
            ),
          ),
        );
      return;
    }
    const active = tracer.current;
    active.renderSample();
    onSample?.(active.samples, samples);
    if (active.samples < samples) return;
    completed.current = true;
    try {
      const context = gl.getContext();
      const width = gl.domElement.width;
      const height = gl.domElement.height;
      const pixels = new Uint8Array(width * height * 4);
      context.readPixels(
        0,
        0,
        width,
        height,
        context.RGBA,
        context.UNSIGNED_BYTE,
        pixels,
      );
      const flipped = flipRows(pixels, width, height);
      for (let index = 3; index < flipped.length; index += 4)
        flipped[index] = 255;
      void encodeJpeg(flipped, width, height).then(
        (bytes) => onCapture(bytes, width, height),
        (error: unknown) =>
          onError(
            error instanceof Error
              ? error
              : new Error("Cattura path tracing non riuscita."),
          ),
      );
    } catch (error) {
      onError(
        error instanceof Error
          ? error
          : new Error("Cattura path tracing non riuscita."),
      );
    }
  }, 2);
  return null;
}
