/// <reference types="@webgpu/types" />
import * as THREE from "three";

import type { Guides } from "./photo-guides";

/**
 * Intel Open Image Denoise sul frame HDR del path tracer, via WebGPU.
 * Il motore WebGL non ha un OIDN nativo (three-gpu-pathtracer espone solo il
 * filtro bilaterale glslSmartDeNoise); il modello OIDN RT HDR gira qui sopra
 * come post-processo quando il browser offre WebGPU. Se WebGPU manca o il
 * modello non si carica si resta sul denoise bilaterale, senza errori.
 *
 * Pesi: incorporati in `oidn-weights.ts` (OIDN RT HDR con albedo e normale,
 * Apache-2.0). Le guide arrivano da `photo-guides.ts`: senza, la rete denoisa
 * solo dal colore e appiattisce la tessitura.
 */
type OidnImage = { data: Float32Array; width: number; height: number };
type OidnGuide = { data: Uint8Array; width: number; height: number };
type OidnModel = Awaited<
  ReturnType<(typeof import("oidn-webgpu"))["initUNetFromURL"]>
>;
type OidnExecute = (options: {
  color: OidnImage;
  albedo?: OidnGuide;
  normal?: OidnGuide;
  scheduling?: "event-loop" | "animation-frame";
  done: (output: OidnImage) => void;
  error?: (reason: unknown) => void;
}) => () => void;

let model: Promise<OidnModel | null> | null = null;

export function oidnAvailable() {
  return typeof navigator !== "undefined" && Boolean(navigator.gpu);
}

function loadModel() {
  if (!oidnAvailable()) return Promise.resolve(null);
  model ??= Promise.all([import("oidn-webgpu"), import("./oidn-weights")])
    .then(([{ initUNetFromBuffer }, { OIDN_WEIGHTS_BASE64 }]) => {
      // I pesi viaggiano nel chunk JS: il pacchetto EXE non può perderli.
      const binary = atob(OIDN_WEIGHTS_BASE64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return initUNetFromBuffer(bytes.buffer as ArrayBuffer, undefined, {
        hdr: true,
        aux: true,
      });
    })
    .catch((error: unknown) => {
      console.warn("Denoise OIDN non disponibile:", error);
      return null;
    });
  return model;
}

/** Righe dal basso in alto: OIDN vuole il primo pixel in alto, WebGL in basso. */
export function flipFloatRows(
  data: Float32Array,
  width: number,
  height: number,
) {
  const result = new Float32Array(data.length);
  const row = width * 4;
  for (let y = 0; y < height; y++) {
    const source = (height - 1 - y) * row;
    result.set(data.subarray(source, source + row), y * row);
  }
  return result;
}

/**
 * Avvia il denoise OIDN. `color` è HDR lineare, riga in alto per prima; le
 * guide sono 8 bit, stessa misura e stesso ordine di righe. Se il modello non è
 * disponibile la promise risolve `null` e il chiamante tiene il risultato del
 * filtro bilaterale.
 */
export function startOidnDenoise(
  color: Float32Array,
  width: number,
  height: number,
  guides: Guides,
): { promise: Promise<Float32Array | null>; abort: () => void } {
  let cancelled = false;
  let settle: ((value: Float32Array | null) => void) | null = null;
  let stop: (() => void) | null = null;
  const promise = loadModel().then((unet) => {
    if (!unet || cancelled) return null;
    return new Promise<Float32Array | null>((resolve) => {
      settle = resolve;
      const execute = unet.tileExecute as unknown as OidnExecute;
      // tileExecute usa `this`: estrarlo lo lascerebbe senza modello.
      stop = execute.call(unet, {
        color: { data: color, width, height },
        albedo: { data: guides.albedo, width, height },
        normal: { data: guides.normal, width, height },
        scheduling: "animation-frame",
        done: (output) => resolve(output.data),
        error: (reason) => {
          console.warn("Denoise OIDN non riuscito:", reason);
          resolve(null);
        },
      });
    });
  });
  return {
    promise,
    abort: () => {
      cancelled = true;
      stop?.();
      // Senza questo resolve la promise resta appesa e trattiene il frame.
      settle?.(null);
      stop = null;
      settle = null;
    },
  };
}

/** Il risultato OIDN è HDR lineare: il tonemap lo fa il quad di PhotoMode. */
export function oidnTexture(data: Float32Array, width: number, height: number) {
  const texture = new THREE.DataTexture(
    data,
    width,
    height,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
