"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { encodeJpeg, flipRows } from "./jpeg";
import { withPathScene } from "./path-scene";
import { createDenoiseQuad } from "./photo-denoise";
import { patchPathCompile } from "./path-compile";

/**
 * Path tracer progressivo (three-gpu-pathtracer) come motore alternativo del
 * dossier: illuminazione globale, ombre morbide e riflessi veri. Il pacchetto è
 * importato solo quando serve: la vista 3D resta sul raster. La cattura passa
 * dallo stesso denoise della vista F4: senza, 96 campioni restavano graniglia.
 */
type Tracer = {
  samples: number;
  renderSample: () => void;
  setScene: (scene: THREE.Scene, camera: THREE.Camera) => unknown;
  renderDelay: number;
  fadeDuration: number;
  minSamples: number;
  target: { texture: THREE.Texture };
  dispose: () => void;
  renderToCanvas: boolean;
};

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
  const quad = useRef<ReturnType<typeof createDenoiseQuad> | null>(null);
  const capture = useRef<THREE.WebGLRenderTarget | null>(null);
  const buildStarted = useRef(false);
  const completed = useRef(false);
  const disposed = useRef(false);
  const frame = useRef(0);
  useEffect(() => {
    const lost = () =>
      onError(
        new Error("Contesto WebGL perso durante il path tracing del render."),
      );
    gl.domElement.addEventListener("webglcontextlost", lost);
    return () => gl.domElement.removeEventListener("webglcontextlost", lost);
  }, [gl, onError]);
  useEffect(
    () => () => {
      disposed.current = true;
      capture.current?.dispose();
      capture.current = null;
      quad.current?.dispose();
      quad.current = null;
      tracer.current?.dispose();
      tracer.current = null;
    },
    [],
  );
  useFrame(() => {
    if (completed.current || !ready) return;
    frame.current++;
    if (!tracer.current) {
      if (buildStarted.current || frame.current < 6) return;
      buildStarted.current = true;
      void import("three-gpu-pathtracer")
        .then(({ WebGLPathTracer }) => {
          if (completed.current || disposed.current) return;
          patchPathCompile(gl, camera);
          const instance = new WebGLPathTracer(gl) as unknown as Tracer;
          instance.renderDelay = 0;
          instance.fadeDuration = 0;
          instance.minSamples = 1;
          withPathScene(scene, () => instance.setScene(scene, camera));
          if (disposed.current) {
            instance.dispose();
            return;
          }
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
      const width = gl.domElement.width;
      const height = gl.domElement.height;
      if (!quad.current) quad.current = createDenoiseQuad();
      if (
        !capture.current ||
        capture.current.width !== width ||
        capture.current.height !== height
      ) {
        capture.current?.dispose();
        capture.current = new THREE.WebGLRenderTarget(width, height, {
          depthBuffer: false,
        });
      }
      // Il denoise disegna nel render target: readPixels deve leggere quello,
      // non il canvas, e i tap stanno sul passo texel della texture tracciata.
      const texture = active.target.texture;
      const image = texture.image as { width?: number; height?: number } | null;
      const material = quad.current.material as THREE.ShaderMaterial;
      material.uniforms.map.value = texture;
      material.uniforms.invResolution.value.set(
        1 / (image?.width || width),
        1 / (image?.height || height),
      );
      gl.setRenderTarget(capture.current);
      gl.clear();
      quad.current.render(gl);
      gl.setRenderTarget(null);
      const pixels = new Uint8Array(width * height * 4);
      gl.readRenderTargetPixels(capture.current, 0, 0, width, height, pixels);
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
      gl.setRenderTarget(null);
      onError(
        error instanceof Error
          ? error
          : new Error("Cattura path tracing non riuscita."),
      );
    }
  }, 2);
  return null;
}
