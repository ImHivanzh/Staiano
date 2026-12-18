import * as ort from "onnxruntime-web/webgpu";
import { parseDxf } from "@/services/import/dxf";
import {
  analyzeRasterPixels,
  analyzeVectorPlan,
} from "@/domain/geometry/plan-analysis";
import {
  normalizePlanImage,
  rotatePlanTensor,
  semanticWallMask,
  suppressPlanAnnotations,
  planSegmentationTiles,
} from "@/domain/geometry/plan-segmentation";
import { detectWallRegions } from "@/domain/geometry/wall-regions";
import type { ParsedPlan } from "@/services/import/plan-types";

type AnalysisRequest = {
  kind: "analyze";
  plan: ParsedPlan;
  pixels?: Uint8ClampedArray;
  width: number;
  height: number;
};

const MODEL_SIZE = 512;
const MODEL_URL = "/models/floorplan-unet.onnx";
// Rete dei muri (scripts/verification/train_walls.py): lato lungo a 1100 pixel.
const WALL_MODEL_URL = "/models/plan-walls.onnx";
const WALL_SIDE = 1100;

ort.env.logLevel = "error";
ort.env.wasm.wasmPaths = "/workers/";
// No cross-origin isolation in the app, so keep the CPU fallback single-threaded.
ort.env.wasm.numThreads = 1;
ort.env.webgpu.powerPreference = "high-performance";

type LoadedModel = {
  session: Awaited<ReturnType<typeof ort.InferenceSession.create>>;
  provider: "WebGPU" | "CPU";
};

const models = new Map<string, Promise<LoadedModel>>();

function loadModel(url = MODEL_URL) {
  let model = models.get(url);
  model ??= (async () => {
    const response = await fetch(url);
    if (!response.ok)
      throw new Error(`Modello AI non disponibile (${response.status}).`);
    const bytes = await response.arrayBuffer();
    if ("gpu" in navigator) {
      try {
        return {
          session: await ort.InferenceSession.create(bytes, {
            executionProviders: ["webgpu"],
            graphOptimizationLevel: "all",
          }),
          provider: "WebGPU" as const,
        };
      } catch (error) {
        console.warn("WebGPU non disponibile, uso la CPU.", error);
      }
    }
    return {
      session: await ort.InferenceSession.create(bytes, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      }),
      provider: "CPU" as const,
    };
  })().catch((error) => {
    models.delete(url);
    throw error;
  });
  models.set(url, model);
  return model;
}

/** Muri visti dalla rete, pixel per pixel alla risoluzione del disegno. */
async function findWallPixels(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
) {
  const { session } = await loadModel(WALL_MODEL_URL);
  const scale = WALL_SIDE / Math.max(width, height);
  const w = Math.round(width * scale),
    h = Math.round(height * scale);
  const paddedW = Math.ceil(w / 16) * 16,
    paddedH = Math.ceil(h / 16) * 16;
  const bitmap = await createImageBitmap(
    new ImageData(new Uint8ClampedArray(pixels), width, height),
  );
  const canvas = new OffscreenCanvas(paddedW, paddedH);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Anteprima AI non disponibile.");
  context.fillStyle = "white";
  context.fillRect(0, 0, paddedW, paddedH);
  // La rete ha imparato su riduzioni con anti-alias: senza, i tratti sottili si rompono.
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const data = context.getImageData(0, 0, paddedW, paddedH).data;
  const size = paddedW * paddedH;
  const input = new Float32Array(3 * size);
  for (let i = 0; i < size; i++)
    for (let c = 0; c < 3; c++) input[c * size + i] = data[i * 4 + c] / 255;
  const output = await session.run({
    image: new ort.Tensor("float32", input, [1, 3, paddedH, paddedW]),
  });
  const logits = output.walls.data as Float32Array;
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = Math.min(h - 1, Math.floor(((y + 0.5) * h) / height)) * paddedW;
    for (let x = 0; x < width; x++)
      mask[y * width + x] =
        logits[row + Math.min(w - 1, Math.floor(((x + 0.5) * w) / width))] > 0
          ? 1
          : 0;
  }
  output.walls.dispose();
  return mask;
}

/** Letterbox onto the training background and return a wall mask at source size. */
async function segmentWalls(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  region = { left: 0, top: 0, width, height },
) {
  const { session, provider } = await loadModel();
  const source = new ImageData(
    new Uint8ClampedArray(
      pixels.buffer as ArrayBuffer,
      pixels.byteOffset,
      pixels.length,
    ),
    width,
    height,
  );
  const bitmap = await createImageBitmap(source);
  const canvas = new OffscreenCanvas(MODEL_SIZE, MODEL_SIZE);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Anteprima AI non disponibile.");
  const scale = Math.min(MODEL_SIZE / region.width, MODEL_SIZE / region.height);
  const drawWidth = Math.max(1, Math.round(region.width * scale));
  const drawHeight = Math.max(1, Math.round(region.height * scale));
  const left = Math.floor((MODEL_SIZE - drawWidth) / 2);
  const top = Math.floor((MODEL_SIZE - drawHeight) / 2);
  context.fillStyle = "rgb(124, 116, 104)";
  context.fillRect(0, 0, MODEL_SIZE, MODEL_SIZE);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.fillStyle = "white";
  context.fillRect(left, top, drawWidth, drawHeight);
  context.drawImage(
    bitmap,
    region.left,
    region.top,
    region.width,
    region.height,
    left,
    top,
    drawWidth,
    drawHeight,
  );
  bitmap.close();
  const data = context.getImageData(0, 0, MODEL_SIZE, MODEL_SIZE).data;
  const input = normalizePlanImage(data, MODEL_SIZE, MODEL_SIZE, {
    left,
    top,
    width: drawWidth,
    height: drawHeight,
  });
  // Read all four orthogonal orientations with the same local weights.
  const logits = new Float32Array(4 * MODEL_SIZE * MODEL_SIZE);
  for (let turn = 0; turn < 4; turn++) {
    const output = await session.run({
      image: new ort.Tensor(
        "float32",
        rotatePlanTensor(input, 3, MODEL_SIZE, turn),
        [1, 3, MODEL_SIZE, MODEL_SIZE],
      ),
    });
    const aligned = rotatePlanTensor(
      output.logits.data as Float32Array,
      4,
      MODEL_SIZE,
      (4 - turn) % 4,
    );
    if (aligned.length !== logits.length)
      throw new Error("Risposta del modello AI non valida.");
    for (let i = 0; i < logits.length; i++) logits[i] += aligned[i] / 4;
    output.logits.dispose();
  }
  const wall = suppressPlanAnnotations(
    semanticWallMask(logits, MODEL_SIZE, MODEL_SIZE),
    input,
    MODEL_SIZE,
    MODEL_SIZE,
  );
  const mask = new Uint8Array(width * height);
  for (let y = region.top; y < region.top + region.height; y++) {
    const my = Math.floor(
      top + ((y - region.top + 0.5) * drawHeight) / region.height,
    );
    if (my < top || my >= top + drawHeight) continue;
    for (let x = region.left; x < region.left + region.width; x++) {
      const mx = Math.floor(
        left + ((x - region.left + 0.5) * drawWidth) / region.width,
      );
      if (mx < left || mx >= left + drawWidth) continue;
      mask[y * width + x] = wall[my * MODEL_SIZE + mx];
    }
  }
  return { mask, provider };
}

async function analyze(request: AnalysisRequest) {
  const { plan, pixels, width, height } = request;
  const vector = analyzeVectorPlan(plan);
  if (!pixels) return { ok: true, vector, raster: null };
  const options = {
    referenceSize: plan.analysisReferenceSize,
    metersPerUnit: plan.analysisMetersPerUnit,
  };
  let wallMask: Uint8Array | undefined;
  try {
    wallMask = await findWallPixels(pixels, width, height);
  } catch (error) {
    console.warn("Rete dei muri non disponibile.", error);
  }
  // Muri misurati come superfici: quando ci sono, il riconoscitore a linee
  // resta solo come alternativa e il secondo modello non serve.
  let regions = detectWallRegions(pixels, width, height, {
    ...options,
    wallMask,
  });
  if (wallMask && regions.walls.length < 4)
    regions = detectWallRegions(pixels, width, height, options);
  if (regions.walls.length >= 4) {
    const lines = analyzeRasterPixels(
      pixels,
      width,
      height,
      true,
      undefined,
      options,
    );
    return {
      ok: true,
      vector,
      raster: {
        walls: [
          ...regions.walls,
          ...lines.walls.map((w) => ({
            ...w,
            layer: "Contorni da verificare",
            confidence: Math.min(0.5, w.confidence),
          })),
        ],
        openings: regions.openings,
        notes: [
          `${regions.walls.length} muri misurati dalle fasce della planimetria (asse e spessore), con ${regions.openings.filter((o) => o.type === "door").length} porte e ${regions.openings.filter((o) => o.type === "window").length} finestre. Verificare le aperture.`,
          "Le altre linee del disegno sono fra le alternative, non selezionate.",
        ],
      },
    };
  }
  let semanticMask: Uint8Array | undefined;
  let provider: string | undefined;
  try {
    const segmented = await segmentWalls(pixels, width, height);
    semanticMask = segmented.mask;
    provider = segmented.provider;
    // Exact PDF faces already preserve detail; raster-only sheets need local views.
    if (
      vector.walls.filter(
        (w) =>
          w.kind === "paired-faces" && w.layer !== "Contorni da verificare",
      ).length < 3
    ) {
      const tiles = planSegmentationTiles(width, height);
      const votes = new Uint8Array(width * height),
        counts = new Uint8Array(width * height);
      for (const tile of tiles) {
        const local = await segmentWalls(pixels, width, height, tile);
        // Ignore crop borders where the model sees an artificial wall termination.
        const margin = 24;
        for (let y = tile.top; y < tile.top + tile.height; y++)
          for (let x = tile.left; x < tile.left + tile.width; x++) {
            if (
              (tile.left > 0 && x < tile.left + margin) ||
              (tile.top > 0 && y < tile.top + margin) ||
              (tile.left + tile.width < width &&
                x > tile.left + tile.width - margin) ||
              (tile.top + tile.height < height &&
                y > tile.top + tile.height - margin)
            )
              continue;
            const i = y * width + x;
            counts[i]++;
            votes[i] += local.mask[i];
          }
      }
      if (tiles.length) {
        for (let i = 0; i < semanticMask.length; i++)
          if (counts[i]) semanticMask[i] = votes[i] * 2 >= counts[i] ? 1 : 0;
        provider += " · dettaglio su ritagli sovrapposti";
      }
    }
  } catch (error) {
    console.warn(
      "Segmentazione AI non riuscita, uso l’analisi euristica.",
      error,
    );
  }
  const raster = analyzeRasterPixels(
    pixels,
    width,
    height,
    true,
    semanticMask,
    options,
  );
  raster.notes.unshift(
    semanticMask
      ? `Segmentazione AI locale (${provider}): muri, arredi e testo separati prima della vettorizzazione.`
      : "Modello AI non disponibile: analisi euristica di riserva. Verificare ogni muro proposto.",
  );
  return { ok: true, vector, raster };
}

self.onmessage = async (
  event: MessageEvent<
    { text: string; filename: string; sizeBytes: number } | AnalysisRequest
  >,
) => {
  try {
    if ("kind" in event.data) {
      self.postMessage(await analyze(event.data));
      return;
    }
    self.postMessage({
      ok: true,
      plan: parseDxf(
        event.data.text,
        event.data.filename,
        event.data.sizeBytes,
      ),
    });
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : "Analisi non riuscita.",
    });
  }
};
