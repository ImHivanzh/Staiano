import type { ParsedPlan } from "./plan-types";
import type { Point } from "@/schemas/project";
import type { PlanAnalysis } from "@/domain/geometry/plan-analysis";
import { reconstructionSchema } from "./reconstruction-schema";
import { reconstructPlan2D } from "@/domain/geometry/automatic-plan";
import { withMeasuredThickness } from "@/domain/geometry/ink-thickness";
import {
  clipPlanSegment,
  consolidateWallCandidates,
  conflictingCandidates,
  subtractWallOpenings,
} from "@/domain/geometry/plan-candidates";
import { pdfWallSegments } from "@/domain/geometry/pdf-wall-segments";

async function recognize(
  plan: ParsedPlan,
  pixels?: Uint8ClampedArray,
  width = 0,
  height = 0,
  signal?: AbortSignal,
) {
  return new Promise<{ vector: PlanAnalysis; raster: PlanAnalysis | null }>(
    (resolve, reject) => {
      const worker = new Worker("/workers/plan.worker.js", { type: "module" });
      const finish = () => {
        clearTimeout(timeout);
        signal?.removeEventListener("abort", abort);
        worker.terminate();
      };
      const abort = () => {
        finish();
        reject(new DOMException("Analisi annullata", "AbortError"));
      };
      const timeout = setTimeout(() => {
        finish();
        reject(
          new Error(
            "Analisi troppo complessa: selezionare una sola planimetria.",
          ),
        );
      }, 120000);
      worker.onmessage = (
        event: MessageEvent<{
          ok: boolean;
          vector: PlanAnalysis;
          raster: PlanAnalysis | null;
          error?: string;
        }>,
      ) => {
        finish();
        if (event.data.ok) resolve(event.data);
        else
          reject(new Error(event.data.error ?? "Riconoscimento non riuscito."));
      };
      worker.onerror = () => {
        finish();
        reject(
          new Error(
            "Analisi interrotta: riprova o seleziona un’area più piccola.",
          ),
        );
      };
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) {
        abort();
        return;
      }
      worker.postMessage(
        {
          kind: "analyze",
          plan: {
            ...plan,
            background: null,
            originalDataUrl: undefined,
            analysisDataUrl: undefined,
          },
          pixels,
          width,
          height,
        },
        pixels ? [pixels.buffer] : [],
      );
    },
  );
}

/**
 * Area occupied by the longest walls, used to feed the model a plan-sized
 * crop instead of the whole sheet: the 256 px model would otherwise lose the
 * room boundaries to the cartiglio and page margins.
 */
export function recognitionArea(
  walls: PlanAnalysis["walls"],
  width: number,
  height: number,
) {
  let main = walls.filter(
    (w) => w.layer === "Muri riconosciuti" && w.confidence >= 0.5,
  );
  // Double-line drawings often land in the review layer: without them the crop
  // would never trigger and the model would see the whole sheet again.
  if (main.length < 6) main = walls.filter((w) => w.confidence >= 0.5);
  if (main.length < 4) return null;
  const longest = [...main]
    .sort(
      (a, b) =>
        Math.hypot(b.end.x - b.start.x, b.end.y - b.start.y) -
        Math.hypot(a.end.x - a.start.x, a.end.y - a.start.y),
    )
    .slice(0, Math.max(8, Math.ceil(main.length * 0.2)));
  const xs = longest.flatMap((w) => [w.start.x, w.end.x]);
  const ys = longest.flatMap((w) => [w.start.y, w.end.y]);
  const pad = Math.max(16, Math.max(width, height) * 0.04);
  const x = Math.round(Math.max(0, Math.min(...xs) - pad));
  const y = Math.round(Math.max(0, Math.min(...ys) - pad));
  const right = Math.round(Math.min(width, Math.max(...xs) + pad));
  const bottom = Math.round(Math.min(height, Math.max(...ys) + pad));
  const crop = { x, y, width: right - x, height: bottom - y };
  if (crop.width < 64 || crop.height < 64) return null;
  if (crop.width * crop.height > width * height * 0.85) return null;
  return crop;
}

function shiftAnalysis(analysis: PlanAnalysis, dx: number, dy: number) {
  const shift = (p: Point) => ({ x: p.x + dx, y: p.y + dy });
  return {
    ...analysis,
    walls: analysis.walls.map((w) => ({
      ...w,
      start: shift(w.start),
      end: shift(w.end),
    })),
    openings: analysis.openings.map((o) => ({
      ...o,
      start: shift(o.start),
      end: shift(o.end),
    })),
    ...(analysis.imageWalls
      ? {
          imageWalls: analysis.imageWalls.map((w) => ({
            ...w,
            start: shift(w.start),
            end: shift(w.end),
          })),
        }
      : {}),
  };
}

export async function analyzePlan(
  plan: ParsedPlan,
  region?: { start: Point; end: Point },
  signal?: AbortSignal,
): Promise<PlanAnalysis> {
  signal?.throwIfAborted();
  const source = {
    ...plan,
    segments: plan.segments.filter(
      (s) =>
        s.layer !== "Muri riconosciuti" && s.layer !== "Contorni da verificare",
    ),
  };
  if (
    !plan.background ||
    (plan.sourceType !== "pdf" && plan.sourceType !== "raster")
  )
    return (await recognize(source, undefined, 0, 0, signal)).vector;
  const img = new Image();
  img.src = plan.analysisDataUrl ?? plan.background.dataUrl;
  await img.decode();
  if (
    region &&
    (![region.start.x, region.start.y, region.end.x, region.end.y].every(
      Number.isFinite,
    ) ||
      Math.abs(region.end.x - region.start.x) < 8 ||
      Math.abs(region.end.y - region.start.y) < 8)
  )
    throw new Error("Selezionare un’area di almeno 8 pixel per lato.");
  // A few pixels of context preserve both wall faces at the operator's crop edge.
  const padding = region
    ? Math.max(4, Math.min(img.width, img.height) * 0.005)
    : 0;
  const left = region
    ? Math.max(0, Math.floor(Math.min(region.start.x, region.end.x) - padding))
    : 0;
  const top = region
    ? Math.max(0, Math.floor(Math.min(region.start.y, region.end.y) - padding))
    : 0;
  const sourceWidth = region
    ? Math.min(
        img.width,
        Math.ceil(Math.max(region.start.x, region.end.x) + padding),
      ) - left
    : img.width;
  const sourceHeight = region
    ? Math.min(
        img.height,
        Math.ceil(Math.max(region.start.y, region.end.y) + padding),
      ) - top
    : img.height;
  if (
    ![left, top, sourceWidth, sourceHeight].every(Number.isFinite) ||
    sourceWidth < 8 ||
    sourceHeight < 8
  )
    throw new Error("Selezionare un’area di almeno 8 pixel per lato.");
  const factor = Math.min(1, 2200 / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sourceWidth * factor));
  canvas.height = Math.max(1, Math.round(sourceHeight * factor));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context)
    throw new Error("Analisi raster non disponibile: usare l’editor manuale.");
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(
    img,
    left,
    top,
    sourceWidth,
    sourceHeight,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  const { vector, raster } = await recognize(
    {
      ...source,
      segments: pdfWallSegments(source).flatMap((s) => {
        const clipped = clipPlanSegment(
          s,
          left,
          top,
          sourceWidth,
          sourceHeight,
          factor,
        );
        return clipped ? [clipped] : [];
      }),
      analysisReferenceSize: Math.min(img.width, img.height) * factor,
      analysisMetersPerUnit: plan.analysisMetersPerUnit
        ? plan.analysisMetersPerUnit / factor
        : undefined,
    },
    context.getImageData(0, 0, canvas.width, canvas.height).data,
    canvas.width,
    canvas.height,
    signal,
  );
  signal?.throwIfAborted();
  const paired = vector.walls.filter(
    (w) => w.kind === "paired-faces" && w.layer !== "Contorni da verificare",
  );
  // Muri misurati come superfici: nessuna fusione con coppie di linee o modello.
  const measured = raster!.walls.some((w) => w.kind === "raster-wall-region");
  // Exact PDF face pairs take priority; overlapping raster interpretations stay reviewable.
  const combined = measured
    ? raster!.walls
    : paired.length >= 3
      ? consolidateWallCandidates([
          ...paired,
          ...raster!.walls
            .flatMap((w) => subtractWallOpenings(w, vector.openings))
            .map((w) => {
              if (paired.some((v) => conflictingCandidates(v, w)))
                return {
                  ...w,
                  layer: "Contorni da verificare",
                  confidence: Math.min(0.5, w.confidence),
                };
              if (
                vector.openings.some((o) =>
                  conflictingCandidates(
                    {
                      ...w,
                      start: o.start,
                      end: o.end,
                      thicknessUnits: Math.max(12, w.thicknessUnits ?? 0),
                    },
                    w,
                  ),
                )
              )
                return {
                  ...w,
                  layer: "Contorni da verificare",
                  confidence: Math.min(0.5, w.confidence),
                  reason:
                    w.reason +
                    " Possibile serramento indicato dai tracciati PDF.",
                };
              return w;
            }),
        ])
      : consolidateWallCandidates(raster!.walls);
  let result: PlanAnalysis = {
    ...raster!,
    walls: combined,
    openings: measured
      ? raster!.openings
      : [...vector.openings, ...raster!.openings],
    imageWalls: combined.filter((w) => w.layer !== "Contorni da verificare"),
    notes: [
      ...(!measured && paired.length >= 3
        ? [
            "Assi PDF misurati dalle facce originali, integrati con le proposte dell’immagine.",
          ]
        : []),
      ...raster!.notes,
    ],
  };
  // Without a single measured wall the reconstruction would return the local
  // analysis unchanged; don't spend a model run on it.
  const hasReference = (result.imageWalls ?? result.walls).some(
    (w) => w.layer !== "Contorni da verificare",
  );
  if (hasReference && !measured)
    try {
      const status = await fetch("/api/import/reconstruct", {
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(5000)])
          : AbortSignal.timeout(5000),
      });
      if (status.ok && (await status.json()).available) {
        const crop = region
          ? null
          : recognitionArea(
              result.imageWalls ?? result.walls,
              canvas.width,
              canvas.height,
            );
        const aiCanvas = document.createElement("canvas");
        const aiContext = aiCanvas.getContext("2d", {
          willReadFrequently: true,
        });
        if (!aiContext)
          throw Error("Immagine della planimetria non disponibile.");
        if (crop) {
          aiCanvas.width = crop.width;
          aiCanvas.height = crop.height;
          aiContext.drawImage(
            canvas,
            crop.x,
            crop.y,
            crop.width,
            crop.height,
            0,
            0,
            crop.width,
            crop.height,
          );
        } else {
          aiCanvas.width = canvas.width;
          aiCanvas.height = canvas.height;
          aiContext.drawImage(canvas, 0, 0);
        }
        const aiPixels = aiContext.getImageData(
          0,
          0,
          aiCanvas.width,
          aiCanvas.height,
        ).data;
        const body = await new Promise<Blob>((resolve, reject) =>
          aiCanvas.toBlob(
            (blob) =>
              blob
                ? resolve(blob)
                : reject(Error("Immagine della planimetria non disponibile.")),
            "image/png",
          ),
        );
        const response = await fetch("/api/import/reconstruct", {
          method: "POST",
          headers: { "Content-Type": "image/png" },
          body,
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(150000)])
            : AbortSignal.timeout(150000),
        });
        const output = await response.json();
        if (!response.ok)
          throw Error(output.message ?? "Ricostruzione 2D non riuscita.");
        const physical = crop
          ? shiftAnalysis(result, -crop.x, -crop.y)
          : result;
        const reconstructed = withMeasuredThickness(
          reconstructPlan2D(
            reconstructionSchema.parse(output),
            physical,
            aiPixels,
            aiCanvas.width,
            aiCanvas.height,
          ),
          aiPixels,
          aiCanvas.width,
          aiCanvas.height,
        );
        result = crop
          ? shiftAnalysis(reconstructed, crop.x, crop.y)
          : reconstructed;
      }
    } catch {
      signal?.throwIfAborted();
      result.notes.unshift(
        "Ricostruzione delle stanze non disponibile: sono conservati i muri riconosciuti localmente. Puoi riprovare selezionando un’area più piccola.",
      );
    }
  const map = (p: { x: number; y: number }) => ({
    x: left + (p.x * sourceWidth) / canvas.width,
    y: top + (p.y * sourceHeight) / canvas.height,
  });
  // A vector PDF retains exact coordinates when parallel wall faces exist.
  // Raster evidence handles scans, filled-only paths and mixed PDFs instead of
  // letting a decorative vector line suppress recognition of the entire image.
  if (!result.walls.length && vector.walls.length) result = vector;
  const analysis = { ...result };
  delete analysis.imageWalls;
  return {
    ...analysis,
    walls: result.walls.map((w) => ({
      ...w,
      start: map(w.start),
      end: map(w.end),
      thicknessUnits:
        w.thicknessUnits === null ? null : w.thicknessUnits / factor,
    })),
    openings: result.openings.map((o) => ({
      ...o,
      start: map(o.start),
      end: map(o.end),
    })),
  };
}
