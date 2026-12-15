"use client";

/* eslint-disable react-hooks/immutability -- il renderer WebGL è uno stato imperativo condiviso */
import { useCallback, useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { withPathScene } from "@/services/render3d/path-scene";
import { createDenoiseQuad } from "@/services/render3d/photo-denoise";
import { renderGuides } from "@/services/render3d/photo-guides";
import {
  createStudioSet,
  enterStudioSet,
  type StudioFrame,
} from "@/services/render3d/photo-backdrop";
import { photoRenderScale } from "@/services/render3d/photo-scale";
import { rgbaToPng } from "@/services/render3d/photo-png";
import { flipRows } from "@/services/render3d/jpeg";
import { patchPathCompile, patchPathTracerShader } from "@/services/render3d/path-compile";
import {
  flipFloatRows,
  oidnAvailable,
  oidnTexture,
  startOidnDenoise,
} from "@/services/render3d/photo-oidn";

/**
 * F4 in stile D5: il path tracer accumula campioni sopra la risoluzione del
 * canvas, fino al lato lungo della fotografia esportata. Tracciare meno pixel
 * e ingrandirli stempera i bordi, e nessun denoise lo recupera: il file nasce
 * quindi dal target del tracer, non dal canvas a schermo.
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

/** Se OIDN non risponde (WebGPU bloccato) si torna al filtro bilaterale. */
const OIDN_TIMEOUT_MS = 20_000;
/**
 * Quanta alta frequenza restituire al frame fermo (0 = nessuna). Oltre 0,8
 * l'alone sui controluce comincia a vedersi; 0,7 tiene margine.
 */
const SHARPEN = 0.7;

export function PhotoMode({
  active,
  sceneKey,
  frame,
  target,
  floorSamples = 256,
  budgetMs = 15000,
  onSamples,
  onError,
  onDenoise,
  capture,
  onImage,
}: {
  active: boolean;
  /** Cambia quando cambia la geometria: lì il BVH va ricostruito. */
  sceneKey: string;
  /** Ingombro del progetto: il set da studio si appoggia su questo. */
  frame: StudioFrame;
  /** Campioni dopo i quali l'immagine si ferma. */
  target: number;
  /** Campioni minimi prima che il tempo possa chiudere il render. */
  floorSamples?: number;
  /** Tempo dal primo campione oltre il quale si può chiudere, se leggibile. */
  budgetMs?: number;
  onSamples?: (samples: number, complete: boolean) => void;
  onError?: (message: string) => void;
  /** false finché il denoise non è concluso: il salvataggio resta bloccato. */
  onDenoise?: (state: {
    ready: boolean;
    method: "pending" | "oidn" | "bilateral";
  }) => void;
  /** Chiamato dal padre per chiedere il PNG del frame a schermo. */
  capture: { current: (() => void) | null };
  /** Riceve il PNG: la cattura deve avvenire nello stesso frame del disegno. */
  onImage?: (dataUrl: string) => void;
}) {
  const { gl, scene, camera, invalidate } = useThree();
  const tracer = useRef<Tracer | null>(null);
  const quad = useRef<ReturnType<typeof createDenoiseQuad> | null>(null);
  const smoothTarget = useRef<THREE.WebGLRenderTarget | null>(null);
  const oidnMap = useRef<THREE.DataTexture | null>(null);
  /** Destinazione della lettura per il PNG: la fotografia, non il canvas. */
  const shotTarget = useRef<THREE.WebGLRenderTarget | null>(null);
  const oidnStarted = useRef(false);
  const oidnAbort = useRef<(() => void) | null>(null);
  const oidnToken = useRef(0);
  const builtKey = useRef("");
  /** Set da studio montato finché la foto è aperta. */
  const studio = useRef<(() => void) | null>(null);
  const ready = useRef(false);
  const frozen = useRef(false);
  const shot = useRef(false);
  const startedAt = useRef(0);
  const reported = useRef(-1);
  /** false finché il frame fermo non ha ricevuto il denoise definitivo. */
  const denoise = useRef<{
    ready: boolean;
    method: "pending" | "oidn" | "bilateral";
  }>({ ready: false, method: "pending" });
  const denoiseReported = useRef("");
  const reportDenoise = useCallback(
    (ready: boolean, method: "pending" | "oidn" | "bilateral") => {
      denoise.current = { ready, method };
      const key = `${ready}:${method}`;
      if (denoiseReported.current === key) return;
      denoiseReported.current = key;
      onDenoise?.({ ready, method });
    },
    [onDenoise],
  );
  useEffect(() => {
    shot.current = false;
    startedAt.current = 0;
    reported.current = -1;
    reportDenoise(false, "pending");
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
    if (!studio.current) {
      const set = createStudioSet(frame);
      if (set) studio.current = enterStudioSet(scene, set);
    }
    if (!tracer.current) {
      void import("three-gpu-pathtracer")
        .then(({ WebGLPathTracer }) => {
          if (cancelled) return;
          patchPathCompile(gl, camera);
          const instance = new WebGLPathTracer(gl) as unknown as Tracer;
          patchPathTracerShader(instance);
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
          instance.renderScale = photoRenderScale(
            gl.domElement.width,
            gl.domElement.height,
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
        // Il canvas può essere cambiato (finestra, scala del sistema): il
        // rapporto si ricalcola qui, dove setScene azzera comunque l'accumulo.
        const scale = photoRenderScale(
          gl.domElement.width,
          gl.domElement.height,
        );
        if (Math.abs(scale - tracer.current.renderScale) > 0.01)
          tracer.current.renderScale = scale;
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
      studio.current?.();
      studio.current = null;
    };
  }, [
    active,
    scene,
    camera,
    gl,
    sceneKey,
    frame,
    invalidate,
    onError,
    reportDenoise,
    capture,
  ]);
  /**
   * Passata a schermo del frame del tracer (o del denoise).
   * - `preview`: accumulo in corso, filtro edge-aware corto perché i bordi non
   *   si stemperino mentre i campioni arrivano;
   * - `denoised`: frame OIDN, resta solo il rumore fine più la nitidezza che la
   *   rete ha tolto;
   * - `bilateral`: senza WebGPU, filtro pieno e pulizia in penombra.
   */
  const drawQuad = (
    texture: THREE.Texture,
    pass: "preview" | "denoised" | "bilateral",
    sourceWidth: number,
    sourceHeight: number,
    destination: THREE.WebGLRenderTarget | null = null,
  ) => {
    if (!quad.current) quad.current = createDenoiseQuad(8);
    const material = quad.current.material as THREE.ShaderMaterial;
    const uniforms = material.uniforms;
    const previous = gl.autoClear;
    gl.autoClear = false;
    const params = (sigma: number, kSigma: number, threshold: number) => {
      uniforms.sigma.value = sigma;
      uniforms.kSigma.value = kSigma;
      uniforms.threshold.value = threshold;
    };
    const target = (map: THREE.Texture, ldr: boolean, bilateral: boolean) => {
      uniforms.map.value = map;
      uniforms.uInputLdr.value = ldr ? 1 : 0;
      uniforms.uFilter.value = bilateral ? 1 : 0;
      uniforms.invResolution.value.set(
        1 / Math.max(1, sourceWidth),
        1 / Math.max(1, sourceHeight),
      );
      uniforms.uAspect.value.set(
        Math.max(1, sourceWidth),
        Math.max(1, sourceHeight),
      );
    };
    const blit = (renderTarget: THREE.WebGLRenderTarget | null) => {
      gl.setRenderTarget(renderTarget);
      gl.clear();
      quad.current?.render(gl);
    };
    try {
      if (pass === "preview") {
        params(3.5, 2.5, 0.3);
        target(texture, false, true);
        uniforms.uSharpen.value = 0;
        blit(destination);
      } else if (pass === "denoised") {
        // OIDN ha già tolto il rumore: qui basta un raggio di 1 px con soglia
        // stretta, che media il residuo sulle superfici ma non attraversa gli
        // spigoli. Un raggio di 3 px ammorbidiva ogni bordo di 2-3 pixel: era
        // quella la sfocatura che si vedeva nel file.
        params(0.8, 1.5, 0.05);
        target(texture, false, true);
        uniforms.uSharpen.value = SHARPEN;
        blit(destination);
      } else {
        const size = new THREE.Vector2(
          Math.max(1, Math.round(sourceWidth)),
          Math.max(1, Math.round(sourceHeight)),
        );
        if (
          !smoothTarget.current ||
          smoothTarget.current.width !== size.x ||
          smoothTarget.current.height !== size.y
        ) {
          smoothTarget.current?.dispose();
          smoothTarget.current = new THREE.WebGLRenderTarget(size.x, size.y, {
            depthBuffer: false,
            stencilBuffer: false,
          });
        }
        params(5, 2.5, 0.3);
        target(texture, false, true);
        uniforms.uSharpen.value = 0;
        blit(smoothTarget.current);
        // Pulizia del residuo già in LDR: raggio corto, così i bordi restano.
        params(1.8, 2, 0.18);
        target(smoothTarget.current.texture, true, true);
        uniforms.uSharpen.value = SHARPEN;
        uniforms.invResolution.value.set(1 / size.x, 1 / size.y);
        blit(destination);
      }
    } finally {
      gl.autoClear = previous;
    }
  };
  /** Una volta a frame completo: OIDN sul target HDR, senza bloccare il canvas. */
  const startOidn = (rt: THREE.WebGLRenderTarget): "running" | "skipped" => {
    if (oidnStarted.current) return "running";
    if (!oidnAvailable()) return "skipped";
    oidnStarted.current = true;
    const width = rt.width;
    const height = rt.height;
    const pixels = new Float32Array(width * height * 4);
    try {
      gl.readRenderTargetPixels(rt, 0, 0, width, height, pixels);
    } catch {
      // Fallback sul filtro bilaterale; al prossimo ingresso si riprova.
      oidnStarted.current = false;
      return "skipped";
    }
    const token = oidnToken.current;
    const input = flipFloatRows(pixels, width, height);
    // Un solo NaN/Inf basta a rovinare l'intera tile di OIDN: si azzera prima.
    for (let i = 0; i < input.length; i++)
      if (!Number.isFinite(input[i])) input[i] = 0;
    // Guide geometriche dalla stessa scena tracciata: la rete distingue la
    // tessitura dalle macchie dei campioni e non appiattisce i dettagli.
    const guides = withPathScene(
      scene,
      () => renderGuides(gl, scene, camera, width, height),
      { cleanFloor: true },
    );
    if (!guides) {
      oidnStarted.current = false;
      return "skipped";
    }
    const job = startOidnDenoise(input, width, height, guides);
    oidnAbort.current = job.abort;
    const watchdog = setTimeout(() => {
      if (token !== oidnToken.current) return;
      oidnAbort.current?.();
      reportDenoise(true, "bilateral");
      invalidate();
    }, OIDN_TIMEOUT_MS);
    void job.promise
      .then((output) => {
        if (token !== oidnToken.current) return;
        if (!output) {
          reportDenoise(true, "bilateral");
          invalidate();
          return;
        }
        const texture = oidnTexture(
          flipFloatRows(output, width, height),
          width,
          height,
        );
        oidnMap.current?.dispose();
        oidnMap.current = texture;
        gl.domElement.dataset.denoise = "oidn";
        reportDenoise(true, "oidn");
        invalidate();
      })
      .catch((error: unknown) => {
        console.warn("Denoise OIDN non riuscito:", error);
        if (token === oidnToken.current) reportDenoise(true, "bilateral");
      })
      .finally(() => clearTimeout(watchdog));
    return "running";
  };
  const ensureShotTarget = (width: number, height: number) => {
    const current = shotTarget.current;
    if (current && current.width === width && current.height === height)
      return current;
    current?.dispose();
    const next = new THREE.WebGLRenderTarget(width, height, {
      depthBuffer: false,
      stencilBuffer: false,
    });
    shotTarget.current = next;
    return next;
  };
  /**
   * PNG alla risoluzione della fotografia: il frame fermo viene ridisegnato in
   * un target della misura del tracer e letto da lì. Leggere il canvas darebbe
   * la misura della finestra, cioè l'ingrandimento che si voleva evitare.
   */
  const flushShot = () => {
    if (!shot.current) return;
    // Il file esce solo col frame già denoisato: niente anteprima intermedia.
    // La richiesta resta in piedi e sarà il denoise, quando arriva, a riarmare
    // il frame; invalidare qui riaccenderebbe il ciclo a vuoto.
    if (!denoise.current.ready) return;
    const map = oidnMap.current;
    const raw = tracer.current?.target;
    const texture = map ?? raw?.texture;
    if (!texture) {
      shot.current = false;
      onError?.("Salvataggio immagine non riuscito.");
      return;
    }
    shot.current = false;
    const width = Math.max(
      1,
      Math.round(map?.image.width ?? raw?.width ?? gl.domElement.width),
    );
    const height = Math.max(
      1,
      Math.round(map?.image.height ?? raw?.height ?? gl.domElement.height),
    );
    const destination = ensureShotTarget(width, height);
    drawQuad(texture, map ? "denoised" : "bilateral", width, height, destination);
    const pixels = new Uint8Array(width * height * 4);
    try {
      gl.readRenderTargetPixels(destination, 0, 0, width, height, pixels);
      gl.setRenderTarget(null);
      const png = rgbaToPng(flipRows(pixels, width, height), width, height);
      if (!png.startsWith("data:image/png")) {
        onError?.("Salvataggio immagine non riuscito.");
        return;
      }
      onImage?.(png);
    } catch (error) {
      gl.setRenderTarget(null);
      console.warn("Salvataggio immagine non riuscito:", error);
      onError?.("Salvataggio immagine non riuscito.");
    }
  };
  useFrame(() => {
    const instance = tracer.current;
    if (!active || !ready.current || !instance) return;
    if (frozen.current) {
      const map = oidnMap.current;
      if (map) drawQuad(map, "denoised", map.image.width, map.image.height);
      else if (shot.current) {
        // Senza OIDN il buffer è ormai svuotato: ridisegno il frame fermo con
        // la doppia passata, la stessa immagine che l'operatore vede a schermo.
        const frozenTexture = instance.target.texture;
        const frozenImage = frozenTexture.image as {
          width?: number;
          height?: number;
        } | null;
        drawQuad(
          frozenTexture,
          "bilateral",
          frozenImage?.width || gl.domElement.width,
          frozenImage?.height || gl.domElement.height,
        );
      }
      flushShot();
      return;
    }
    // La finestra può cambiare mentre la foto accumula: il rapporto va
    // ricalcolato qui, altrimenti il target segue il canvas oltre il tetto
    // di memoria. Il cambio di misura azzera i campioni da solo.
    const scale = photoRenderScale(gl.domElement.width, gl.domElement.height);
    if (Math.abs(scale - instance.renderScale) > 0.01) {
      instance.renderScale = scale;
      startedAt.current = 0;
    }
    instance.renderSample();
    if (!startedAt.current) startedAt.current = performance.now();
    const texture = instance.target.texture;
    const image = texture.image as { width?: number; height?: number } | null;
    drawQuad(
      texture,
      "preview",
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
      const oidn = startOidn(instance.target);
      // Il frame fermo va già ripulito: OIDN arriva dopo (o non arriva affatto)
      // e nel frattempo l'operatore vede l'anteprima, ma non può salvarla.
      if (!oidnMap.current)
        drawQuad(
          texture,
          "bilateral",
          image?.width || gl.domElement.width,
          image?.height || gl.domElement.height,
        );
      if (oidn === "skipped") reportDenoise(true, "bilateral");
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
      smoothTarget.current?.dispose();
      smoothTarget.current = null;
      shotTarget.current?.dispose();
      shotTarget.current = null;
      tracer.current?.dispose();
      tracer.current = null;
    },
    [],
  );
  return null;
}
