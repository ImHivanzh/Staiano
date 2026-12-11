import { expect, it, vi } from "vitest";
import {
  SKETCHUP_CAPTURE_DEADLINE_MS,
  SKETCHUP_CAPTURE_MIN_FRAMES,
  SKETCHUP_CAPTURE_NEVER_STARTED_FRAMES,
  SKETCHUP_CAPTURE_QUIET_FRAMES,
  createSketchupLoadTracker,
  sketchupCaptureReady,
  type SketchupCaptureState,
  type SketchupLoadingManagerLike,
} from "./sketchup-gate";

const base: SketchupCaptureState = {
  frames: 0,
  started: false,
  loadObserved: false,
  loaded: 0,
  total: 0,
  quietFrames: 0,
  nowMs: 0,
  startedAtMs: 0,
};

/** Avanza i frame: senza eventi la quiete cresce col tempo. */
const advance = (s: SketchupCaptureState, frames: number) => ({
  ...s,
  frames: s.frames + frames,
  quietFrames: s.quietFrames + frames,
});

it("onStart poi silenzio: niente cattura (coda non drenata, GLB lento possibile)", () => {
  let s: SketchupCaptureState = {
    ...base,
    frames: SKETCHUP_CAPTURE_MIN_FRAMES,
    started: true,
    loaded: 0,
    total: 3,
    quietFrames: 0,
  };
  s = advance(s, 300); // lungo silenzio, ma nessun onLoad: mai drenato
  expect(sketchupCaptureReady(s)).toBe(false);
});

it("progress parziale: niente cattura finché loaded < total", () => {
  const s: SketchupCaptureState = {
    ...base,
    frames: SKETCHUP_CAPTURE_MIN_FRAMES + 60,
    started: true,
    loadObserved: true, // un ciclo precedente drenato non basta
    loaded: 1,
    total: 4,
    quietFrames: SKETCHUP_CAPTURE_QUIET_FRAMES,
  };
  expect(sketchupCaptureReady(s)).toBe(false);
});

it("sequenza completa: onStart -> progress -> onLoad + quiete -> cattura", () => {
  let s: SketchupCaptureState = {
    ...base,
    frames: SKETCHUP_CAPTURE_MIN_FRAMES,
    started: true,
    loaded: 0,
    total: 2,
    quietFrames: 0,
  };
  expect(sketchupCaptureReady(s)).toBe(false);
  // progress completo ma senza onLoad: ancora no
  s = { ...s, loaded: 2, quietFrames: SKETCHUP_CAPTURE_QUIET_FRAMES };
  expect(sketchupCaptureReady(s)).toBe(false);
  // onLoad poi quiete richiesta
  s = { ...s, loadObserved: true, quietFrames: 0 };
  expect(sketchupCaptureReady(s)).toBe(false);
  s = advance(s, SKETCHUP_CAPTURE_QUIET_FRAMES - 1);
  expect(sketchupCaptureReady(s)).toBe(false);
  s = advance(s, 1);
  expect(sketchupCaptureReady(s)).toBe(true);
});

it("nessun caricamento mai partito: cattura solo oltre la finestra minima", () => {
  let s: SketchupCaptureState = {
    ...base,
    frames: SKETCHUP_CAPTURE_NEVER_STARTED_FRAMES - 1,
    quietFrames: 999,
  };
  expect(sketchupCaptureReady(s)).toBe(false);
  s = { ...s, frames: SKETCHUP_CAPTURE_NEVER_STARTED_FRAMES };
  expect(sketchupCaptureReady(s)).toBe(true);
});

it("deadline wall-clock: a fps bassi pochi frame ma tempo oltre deadline -> ready", () => {
  const drained = {
    ...base,
    frames: 10, // pochissimi frame (< 1200): la vecchia regola a frame non scattava mai
    started: true,
    loaded: 0,
    total: 5,
    quietFrames: 0,
  };
  expect(
    sketchupCaptureReady({ ...drained, nowMs: SKETCHUP_CAPTURE_DEADLINE_MS - 1 }),
  ).toBe(false);
  expect(
    sketchupCaptureReady({ ...drained, nowMs: SKETCHUP_CAPTURE_DEADLINE_MS }),
  ).toBe(true);
});

it("minimo frame: mai cattura prima del render minimo, anche oltre deadline", () => {
  const s: SketchupCaptureState = {
    ...base,
    frames: SKETCHUP_CAPTURE_MIN_FRAMES - 1,
    started: true,
    loadObserved: true,
    loaded: 1,
    total: 1,
    quietFrames: 999,
    nowMs: SKETCHUP_CAPTURE_DEADLINE_MS + 60000,
  };
  expect(sketchupCaptureReady(s)).toBe(false);
});

it("cablaggio ALTA: install prima del mount Capture non perde il primo onStart", () => {
  const manager: SketchupLoadingManagerLike = {};
  const tracker = createSketchupLoadTracker(0);
  tracker.install(manager);
  // Il loader GLB parte in render, prima che Capture monti.
  manager.onStart?.("/models/x.glb", 0, 2);
  manager.onProgress?.("/models/x.glb", 1, 2);
  // Capture monta e conta i frame: caricamento in corso -> niente cattura.
  tracker.frames = SKETCHUP_CAPTURE_MIN_FRAMES + SKETCHUP_CAPTURE_QUIET_FRAMES;
  expect(sketchupCaptureReady(tracker.snapshot(1000))).toBe(false);
  // Completamento + quiete -> cattura.
  manager.onProgress?.("/models/x.glb", 2, 2);
  manager.onLoad?.();
  tracker.frames += SKETCHUP_CAPTURE_QUIET_FRAMES;
  expect(sketchupCaptureReady(tracker.snapshot(2000))).toBe(true);
  tracker.uninstall(manager);
  expect(manager.onStart).toBeUndefined();
  expect(manager.onProgress).toBeUndefined();
  expect(manager.onLoad).toBeUndefined();
});

it("caso ALTA: start prima del mount e silenzio lungo -> nessun fallback prematuro", () => {
  const manager: SketchupLoadingManagerLike = {};
  const tracker = createSketchupLoadTracker(0);
  tracker.install(manager);
  manager.onStart?.("/models/lento.glb", 0, 1);
  // Oltre la finestra "mai partito" e con quiete piena: started=true blocca.
  tracker.frames = SKETCHUP_CAPTURE_NEVER_STARTED_FRAMES + 300;
  expect(sketchupCaptureReady(tracker.snapshot(5000))).toBe(false);
  // Solo alla deadline wall-clock scatta il fallback dichiarato.
  expect(
    sketchupCaptureReady(tracker.snapshot(SKETCHUP_CAPTURE_DEADLINE_MS)),
  ).toBe(true);
});

it("onProgress pone started (aggancio a caricamento in corso)", () => {
  const manager: SketchupLoadingManagerLike = {};
  const tracker = createSketchupLoadTracker(0);
  tracker.install(manager);
  manager.onProgress?.("/models/x.glb", 1, 2);
  expect(tracker.snapshot(0).started).toBe(true);
  manager.onProgress?.("/models/x.glb", 2, 2);
  manager.onLoad?.();
  tracker.frames = SKETCHUP_CAPTURE_MIN_FRAMES + SKETCHUP_CAPTURE_QUIET_FRAMES;
  expect(sketchupCaptureReady(tracker.snapshot(100))).toBe(true);
});

it("chaining: gli spy pre-esistenti (drei useProgress) ricevono gli eventi e tornano all'uninstall", () => {
  const onStart = vi.fn<(url: string, loaded: number, total: number) => void>(),
    onProgress =
      vi.fn<(url: string, loaded: number, total: number) => void>(),
    onLoad = vi.fn<() => void>();
  const manager: SketchupLoadingManagerLike = { onStart, onProgress, onLoad };
  const tracker = createSketchupLoadTracker(0);
  tracker.install(manager);
  manager.onStart?.("/models/x.glb", 0, 2);
  manager.onProgress?.("/models/x.glb", 2, 2);
  manager.onLoad?.();
  expect(onStart).toHaveBeenCalledWith("/models/x.glb", 0, 2);
  expect(onProgress).toHaveBeenCalledWith("/models/x.glb", 2, 2);
  expect(onLoad).toHaveBeenCalledTimes(1);
  tracker.uninstall(manager);
  expect(manager.onStart).toBe(onStart);
  expect(manager.onProgress).toBe(onProgress);
  expect(manager.onLoad).toBe(onLoad);
});

it("secondo batch dopo il drain: predicato torna falso finché non drena di nuovo", () => {
  const manager: SketchupLoadingManagerLike = {};
  const tracker = createSketchupLoadTracker(0);
  tracker.install(manager);
  const quiet = SKETCHUP_CAPTURE_QUIET_FRAMES;
  // Primo batch drenato.
  manager.onStart?.("/models/a.glb", 0, 1);
  manager.onProgress?.("/models/a.glb", 1, 1);
  manager.onLoad?.();
  tracker.frames = SKETCHUP_CAPTURE_MIN_FRAMES + quiet;
  expect(sketchupCaptureReady(tracker.snapshot(1000))).toBe(true);
  // Nuovo caricamento: loaded<total, niente cattura finché non drena.
  manager.onStart?.("/models/b.glb", 0, 3);
  tracker.frames += quiet;
  expect(sketchupCaptureReady(tracker.snapshot(2000))).toBe(false);
  manager.onProgress?.("/models/b.glb", 3, 3);
  manager.onLoad?.();
  tracker.frames += quiet;
  expect(sketchupCaptureReady(tracker.snapshot(3000))).toBe(true);
});

it("uninstall condizionale: non cancella il wrapper di un export successivo", () => {
  const manager: SketchupLoadingManagerLike = {};
  const tracker = createSketchupLoadTracker(0);
  tracker.install(manager);
  const other = () => {};
  manager.onStart = other; // un secondo export ha sostituito la callback
  tracker.uninstall(manager);
  expect(manager.onStart).toBe(other);
  expect(manager.onProgress).toBeUndefined(); // gli altri: ripristinati
  expect(manager.onLoad).toBeUndefined();
});
