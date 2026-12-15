"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { encodeJpeg, flipRows } from "./jpeg";
import { withPathScene } from "./path-scene";
import { createDenoiseQuad } from "./photo-denoise";
import { renderGuides } from "./photo-guides";
import { patchPathCompile, patchPathTracerShader } from "./path-compile";
import {
  flipFloatRows,
  oidnAvailable,
  oidnTexture,
  startOidnDenoise,
} from "./photo-oidn";

/**
 * Path tracer progressivo (three-gpu-pathtracer) come motore alternativo del
 * dossier: illuminazione globale, ombre morbide e riflessi veri. Il pacchetto è
 * importato solo quando serve: la vista 3D resta sul raster.
 *
 * La cattura usa lo stesso OIDN della vista F4: a 96 campioni il solo filtro
 * bilaterale lasciava puntini nelle ombre. Se WebGPU manca si torna al filtro
 * bilaterale, come prima.
 */
type Tracer = {
  samples: number;
  renderSample: () => void;
  setScene: (scene: THREE.Scene, camera: THREE.Camera) => unknown;
  renderDelay: number;
  fadeDuration: number;
  minSamples: number;
  target: THREE.WebGLRenderTarget;
  bounces: number;
  transmissiveBounces: number;
  filterGlossyFactor: number;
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
  const clean = useRef<THREE.WebGLRenderTarget | null>(null);
  const oidnAbort = useRef<(() => void) | null>(null);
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
      oidnAbort.current?.();
      oidnAbort.current = null;
      capture.current?.dispose();
      capture.current = null;
      clean.current?.dispose();
      clean.current = null;
      quad.current?.dispose();
      quad.current = null;
      tracer.current?.dispose();
      tracer.current = null;
    },
    [],
  );

  /** Denoise/tonemap in un target LDR, poi JPEG. `filter` sceglie il bilaterale. */
  const renderAndEncode = (
    texture: THREE.Texture,
    sourceWidth: number,
    sourceHeight: number,
    filter: boolean,
  ) => {
    if (disposed.current) return;
    const width = gl.domElement.width;
    const height = gl.domElement.height;
    if (!quad.current) quad.current = createDenoiseQuad(2);
    if (
      !capture.current ||
      capture.current.width !== width ||
      capture.current.height !== height
    ) {
      capture.current?.dispose();
      capture.current = new THREE.WebGLRenderTarget(width, height, {
        depthBuffer: false,
      });
      clean.current?.dispose();
      clean.current = null;
    }
    if (!clean.current)
      clean.current = new THREE.WebGLRenderTarget(width, height, {
        depthBuffer: false,
        stencilBuffer: false,
      });
    const material = quad.current.material as THREE.ShaderMaterial;
    const draw = (
      map: THREE.Texture,
      ldr: boolean,
      useFilter: boolean,
      target: THREE.WebGLRenderTarget,
      invWidth: number,
      invHeight: number,
      sigma: number,
      kSigma: number,
      threshold: number,
    ) => {
      material.uniforms.map.value = map;
      material.uniforms.uInputLdr.value = ldr ? 1 : 0;
      material.uniforms.uFilter.value = useFilter ? 1 : 0;
      material.uniforms.sigma.value = sigma;
      material.uniforms.kSigma.value = kSigma;
      material.uniforms.threshold.value = threshold;
      material.uniforms.invResolution.value.set(
        1 / Math.max(1, invWidth),
        1 / Math.max(1, invHeight),
      );
      gl.setRenderTarget(target);
      gl.clear();
      quad.current!.render(gl);
    };
    draw(
      texture,
      false,
      filter,
      capture.current,
      sourceWidth,
      sourceHeight,
      5,
      2.5,
      0.3,
    );
    // Stessa pulizia del frame F4: il residuo in penombra non arriva al PDF.
    draw(
      capture.current.texture,
      true,
      true,
      clean.current,
      width,
      height,
      1.8,
      2,
      0.18,
    );
    gl.setRenderTarget(null);
    const pixels = new Uint8Array(width * height * 4);
    gl.readRenderTargetPixels(clean.current, 0, 0, width, height, pixels);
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
  };

  /** OIDN sul target HDR; se non c'è (o fallisce) resta il bilaterale. */
  const captureCompleted = (active: Tracer) => {
    const target = active.target;
    const width = target.width;
    const height = target.height;
    const smart = () => renderAndEncode(target.texture, width, height, true);
    if (!oidnAvailable()) {
      smart();
      return;
    }
    const raw = new Float32Array(width * height * 4);
    try {
      gl.readRenderTargetPixels(target, 0, 0, width, height, raw);
    } catch {
      smart();
      return;
    }
    const guides = withPathScene(scene, () =>
      renderGuides(gl, scene, camera, width, height),
    );
    if (!guides) {
      smart();
      return;
    }
    const job = startOidnDenoise(
      flipFloatRows(raw, width, height).map((value) =>
        Number.isFinite(value) ? value : 0,
      ),
      width,
      height,
      guides,
    );
    oidnAbort.current = job.abort;
    void job.promise
      .then((output) => {
        if (disposed.current) return;
        if (!output) {
          smart();
          return;
        }
        const texture = oidnTexture(
          flipFloatRows(output, width, height),
          width,
          height,
        );
        renderAndEncode(texture, width, height, false);
        texture.dispose();
      })
      .catch((error: unknown) => {
        console.warn("Denoise OIDN del dossier non riuscito:", error);
        if (!disposed.current) smart();
      });
  };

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
          patchPathTracerShader(instance);
          instance.renderDelay = 0;
          instance.fadeDuration = 0;
          instance.minSamples = 1;
          // Stessi parametri della vista F4.
          instance.bounces = 10;
          instance.transmissiveBounces = 1;
          instance.filterGlossyFactor = 1;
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
      captureCompleted(active);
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
