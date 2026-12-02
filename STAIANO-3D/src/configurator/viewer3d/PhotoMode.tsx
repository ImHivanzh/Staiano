"use client";

/* eslint-disable react-hooks/immutability -- il renderer WebGL è uno stato imperativo condiviso */
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { withPathScene } from "@/services/render3d/path-scene";
import { createDenoiseQuad } from "@/services/render3d/photo-denoise";
import { patchPathCompile } from "@/services/render3d/path-compile";
import {
  flipFloatRows,
  oidnAvailable,
  oidnTexture,
  startOidnDenoise,
} from "@/services/render3d/photo-oidn";

/**
 * F4 in stile D5: il path tracer accumula campioni sul canvas che l'operatore
 * sta guardando. Ottimizzato per arrivare a molti campioni: si tracciano al
 * massimo 0,4 MP (il denoise porta l'immagine al canvas) e 2 rimbalzi.
 * Ogni apertura crea l'istanza e l'unmount la libera.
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
  target: THREE.WebGLRenderTarget;
  tiles: THREE.Vector2;
  bounces: number;
  transmissiveBounces: number;
  renderScale: number;
  filterGlossyFactor: number;
  dispose: () => void;
};

/** Pixel tracciati: fino a 1 MP il denoise lavora a piena risoluzione. */
const TRACE_PIXELS = 1_000_000;

export function PhotoMode({
  active,
  sceneKey,
  target,
  floorSamples = 256,
  budgetMs = 15000,
  onSamples,
  onError,
  capture,
  onImage,
}: {
  active: boolean;
  /** Cambia quando cambia la geometria: lì il BVH va ricostruito. */
  sceneKey: string;
  /** Campioni dopo i quali l'immagine si ferma. */
  target: number;
  /** Campioni minimi prima che il tempo possa chiudere il render. */
  floorSamples?: number;
  /** Tempo dal primo campione oltre il quale si può chiudere, se leggibile. */
  budgetMs?: number;
  onSamples?: (samples: number, complete: boolean) => void;
  onError?: (message: string) => void;
  /** Chiamato dal padre per chiedere il PNG del frame a schermo. */
  capture: { current: (() => void) | null };
  /** Riceve il PNG: la cattura deve avvenire nello stesso frame del disegno. */
  onImage?: (dataUrl: string) => void;
}) {
  const { gl, scene, camera, invalidate } = useThree();
  const tracer = useRef<Tracer | null>(null);
  const quad = useRef<ReturnType<typeof createDenoiseQuad> | null>(null);
  const oidnMap = useRef<THREE.DataTexture | null>(null);
  const oidnStarted = useRef(false);
  const oidnAbort = useRef<(() => void) | null>(null);
  const oidnToken = useRef(0);
  const builtKey = useRef("");
  const ready = useRef(false);
  const frozen = useRef(false);
  const shot = useRef(false);
  const startedAt = useRef(0);
  const reported = useRef(-1);
  useEffect(() => {
    shot.current = false;
    startedAt.current = 0;
    reported.current = -1;
    oidnToken.current++;
    oidnAbort.current?.();
    oidnAbort.current = null;
    oidnStarted.current = false;
    oidnMap.current?.dispose();
    oidnMap.current = null;
    gl.domElement.dataset.denoise = "smart";
    if (!active) {
      capture.current = null;
      ready.current = false;
      frozen.current = false;
      return;
    }
    capture.current = () => {
      shot.current = true;
      invalidate();
    };
    let cancelled = false;
    frozen.current = false;
    if (!tracer.current) {
      void import("three-gpu-pathtracer")
        .then(({ WebGLPathTracer }) => {
          if (cancelled) return;
          patchPathCompile(gl, camera);
          const instance = new WebGLPathTracer(gl) as unknown as Tracer;
          instance.renderDelay = 0;
          instance.fadeDuration = 0;
          instance.minSamples = 1;
          // Stessi parametri del render del dossier: sotto i 10 rimbalzi i raggi
          // intrappolati nei muri si spengono prima di uscire e restano puntini
          // neri che non spariscono con più campioni. Il filtro glossy smorza
          // le firefly dei pannelli luminosi.
          instance.bounces = 10;
          instance.transmissiveBounces = 1;
          instance.filterGlossyFactor = 1;
          const pixels = gl.domElement.width * gl.domElement.height;
          instance.renderScale = Math.max(
            0.25,
            Math.min(1, Math.sqrt(TRACE_PIXELS / pixels)),
          );
          instance.renderToCanvas = false;
          withPathScene(scene, () => instance.setScene(scene, camera), {
            cleanFloor: true,
          });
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
        withPathScene(scene, () => tracer.current?.setScene(scene, camera), {
          cleanFloor: true,
        });
        builtKey.current = sceneKey;
      } else {
        tracer.current.updateCamera();
      }
      ready.current = true;
      invalidate();
    }
    return () => {
      cancelled = true;
      capture.current = null;
    };
  }, [active, scene, camera, gl, sceneKey, invalidate, onError, capture]);
  const drawQuad = (
    texture: THREE.Texture,
    filter: boolean,
    sourceWidth: number,
    sourceHeight: number,
  ) => {
    if (!quad.current) quad.current = createDenoiseQuad();
    const material = quad.current.material as THREE.ShaderMaterial;
    material.uniforms.map.value = texture;
    material.uniforms.uInputLdr.value = 0;
    material.uniforms.uFilter.value = filter ? 1 : 0;
    material.uniforms.invResolution.value.set(
      1 / Math.max(1, sourceWidth),
      1 / Math.max(1, sourceHeight),
    );
    const previous = gl.autoClear;
    gl.autoClear = false;
    gl.setRenderTarget(null);
    gl.clear();
    quad.current.render(gl);
    gl.autoClear = previous;
  };
  /** Una volta a frame completo: OIDN sul target HDR, senza bloccare il canvas. */
  const startOidn = (rt: THREE.WebGLRenderTarget) => {
    if (oidnStarted.current || !oidnAvailable()) return;
    oidnStarted.current = true;
    const width = rt.width;
    const height = rt.height;
    const pixels = new Float32Array(width * height * 4);
    try {
      gl.readRenderTargetPixels(rt, 0, 0, width, height, pixels);
    } catch {
      // Fallback sul filtro bilaterale; al prossimo ingresso si riprova.
      oidnStarted.current = false;
      return;
    }
    const token = oidnToken.current;
    const job = startOidnDenoise(
      flipFloatRows(pixels, width, height),
      width,
      height,
    );
    oidnAbort.current = job.abort;
    void job.promise
      .then((output) => {
        if (!output || token !== oidnToken.current) return;
        const texture = oidnTexture(
          flipFloatRows(output, width, height),
          width,
          height,
        );
        oidnMap.current?.dispose();
        oidnMap.current = texture;
        gl.domElement.dataset.denoise = "oidn";
        invalidate();
      })
      .catch((error: unknown) =>
        console.warn("Denoise OIDN non riuscito:", error),
      );
  };
  /** PNG del canvas: va letto subito dopo drawQuad, finché il buffer è pieno. */
  const flushShot = () => {
    if (!shot.current) return;
    shot.current = false;
    try {
      onImage?.(gl.domElement.toDataURL("image/png"));
    } catch (error) {
      console.warn("Salvataggio immagine non riuscito:", error);
    }
  };
  useFrame(() => {
    const instance = tracer.current;
    if (!active || !ready.current || !instance) return;
    if (frozen.current) {
      const map = oidnMap.current;
      if (map) drawQuad(map, false, map.image.width, map.image.height);
      else if (shot.current) {
        // Senza OIDN il buffer è ormai svuotato: ridisegno il frame fermo.
        const frozenTexture = instance.target.texture;
        const frozenImage = frozenTexture.image as {
          width?: number;
          height?: number;
        } | null;
        drawQuad(
          frozenTexture,
          true,
          frozenImage?.width || gl.domElement.width,
          frozenImage?.height || gl.domElement.height,
        );
      }
      flushShot();
      return;
    }
    instance.renderSample();
    if (!startedAt.current) startedAt.current = performance.now();
    if (!quad.current) quad.current = createDenoiseQuad();
    const texture = instance.target.texture;
    const image = texture.image as { width?: number; height?: number } | null;
    drawQuad(
      texture,
      true,
      image?.width || gl.domElement.width,
      image?.height || gl.domElement.height,
    );
    flushShot();
    const complete =
      instance.samples >= target ||
      (instance.samples >= Math.min(floorSamples, target) &&
        performance.now() - startedAt.current >= budgetMs);
    if (complete) {
      frozen.current = true;
      startOidn(instance.target);
    }
    // Il padre non deve rirendere a ogni fotogramma: basta un aggiornamento per
    // campione intero (o alla chiusura).
    const whole = Math.floor(instance.samples);
    if (complete || whole !== reported.current) {
      reported.current = whole;
      onSamples?.(instance.samples, complete);
    }
    invalidate();
  }, 2);
  useEffect(
    () => () => {
      oidnAbort.current?.();
      oidnAbort.current = null;
      oidnMap.current?.dispose();
      oidnMap.current = null;
      quad.current?.dispose();
      quad.current = null;
      tracer.current?.dispose();
      tracer.current = null;
    },
    [],
  );
  return null;
}
