/**
 * Predicato PURO + tracker di prontezza della cattura export SketchUp.
 *
 * I corpi GLB in Suspense mostrano un fallback procedurale finché il loader
 * non finisce: catturare troppo presto esporta il fallback invece del GLB.
 * three 0.183 non espone i contatori del DefaultLoadingManager (closure),
 * solo le callback onStart/onProgress/onLoad. Il tracker si installa PRIMA
 * del render della scena export (i loader partono in render, prima di
 * qualunque effect dei componenti) e alimenta il predicato.
 */
export type SketchupCaptureState = {
  /** Frame trascorsi dal mount della scena export. */
  frames: number;
  /** Almeno un onStart (o onProgress: implica start avvenuto) osservato. */
  started: boolean;
  /** Almeno un onLoad osservato dopo il primo onStart (coda drenata). */
  loadObserved: boolean;
  /** Ultimo `loaded` riportato da onStart/onProgress. */
  loaded: number;
  /** Ultimo `total` riportato da onStart/onProgress. */
  total: number;
  /** Frame dall'ultimo evento del manager (start/progress/load). */
  quietFrames: number;
  /** Ora corrente in ms (iniettata: il predicato resta puro). */
  nowMs: number;
  /** Istante di installazione del tracker in ms. */
  startedAtMs: number;
};

/** Frame minimi prima di qualunque decisione (la scena deve aver renderizzato). */
export const SKETCHUP_CAPTURE_MIN_FRAMES = 6;
/** Frame di silenzio richiesti dopo l'ultimo evento del loader. */
export const SKETCHUP_CAPTURE_QUIET_FRAMES = 12;
/** Finestra senza mai un onStart: oltre, si cattura anche senza caricamenti. */
export const SKETCHUP_CAPTURE_NEVER_STARTED_FRAMES = 90;
/**
 * Deadline wall-clock anti-stallo: ~25 s dopo l'installazione si cattura
 * comunque (sotto il timeout client di 30 s, indipendente dagli fps).
 * Oltre la deadline un GLB ancora in caricamento viene esportato come
 * fallback procedurale: comportamento dichiarato.
 */
export const SKETCHUP_CAPTURE_DEADLINE_MS = 25000;

/**
 * Cattura solo se: coda drenata (onLoad dopo onStart e loaded>=total
 * all'ultimo progress) con 12 frame di quiete; oppure nessun caricamento
 * mai partito oltre la finestra di 90 frame, con quiete; oppure deadline
 * wall-clock raggiunta. Un onStart seguito da silenzio NON drena.
 */
export function sketchupCaptureReady(state: SketchupCaptureState): boolean {
  if (state.frames < SKETCHUP_CAPTURE_MIN_FRAMES) return false;
  if (state.nowMs - state.startedAtMs >= SKETCHUP_CAPTURE_DEADLINE_MS)
    return true;
  if (state.quietFrames < SKETCHUP_CAPTURE_QUIET_FRAMES) return false;
  if (!state.started)
    return state.frames >= SKETCHUP_CAPTURE_NEVER_STARTED_FRAMES;
  return state.loadObserved && state.loaded >= state.total;
}

/** Forma minima del manager che il tracker incatena (strutturalmente il LoadingManager three). */
export type SketchupLoadingManagerLike = {
  onStart?: (url: string, loaded: number, total: number) => void;
  onProgress?: (url: string, loaded: number, total: number) => void;
  onLoad?: () => void;
};

export type SketchupLoadTracker = {
  readonly startedAtMs: number;
  /** Frame contati dal loop di cattura (incrementati a ogni useFrame utile). */
  frames: number;
  started: boolean;
  loadObserved: boolean;
  loaded: number;
  total: number;
  lastEventFrame: number;
  install(manager: SketchupLoadingManagerLike): void;
  uninstall(manager: SketchupLoadingManagerLike): void;
  snapshot(nowMs: number): SketchupCaptureState;
};

/**
 * Tracker framework-free: incatena le callback del manager registrando lo
 * stato per il predicato. `uninstall` ripristina le callback precedenti
 * solo se sono ancora i wrapper del tracker (un export successivo può
 * averle sostituite: in quel caso non si tocca nulla).
 */
export function createSketchupLoadTracker(
  startedAtMs: number = Date.now(),
): SketchupLoadTracker {
  const tracker: SketchupLoadTracker = {
    startedAtMs,
    frames: 0,
    started: false,
    loadObserved: false,
    loaded: 0,
    total: 0,
    lastEventFrame: -1,
    install(manager) {
      const prevStart = manager.onStart,
        prevProgress = manager.onProgress,
        prevLoad = manager.onLoad;
      const stamp = (loaded: number, total: number) => {
        tracker.started = true;
        tracker.loaded = loaded;
        tracker.total = total;
        tracker.lastEventFrame = tracker.frames;
      };
      const myStart = (url: string, loaded: number, total: number) => {
        stamp(loaded, total);
        prevStart?.(url, loaded, total);
      };
      const myProgress = (url: string, loaded: number, total: number) => {
        // Un progress implica che uno start è già avvenuto (anche se il
        // tracker è stato agganciato a caricamento in corso).
        stamp(loaded, total);
        prevProgress?.(url, loaded, total);
      };
      const myLoad = () => {
        if (tracker.started) tracker.loadObserved = true;
        tracker.lastEventFrame = tracker.frames;
        prevLoad?.();
      };
      manager.onStart = myStart;
      manager.onProgress = myProgress;
      manager.onLoad = myLoad;
      tracker.uninstall = (target) => {
        if (target.onStart === myStart) target.onStart = prevStart;
        if (target.onProgress === myProgress) target.onProgress = prevProgress;
        if (target.onLoad === myLoad) target.onLoad = prevLoad;
      };
    },
    uninstall() {},
    snapshot(nowMs) {
      return {
        frames: tracker.frames,
        started: tracker.started,
        loadObserved: tracker.loadObserved,
        loaded: tracker.loaded,
        total: tracker.total,
        quietFrames:
          tracker.lastEventFrame < 0
            ? tracker.frames
            : tracker.frames - tracker.lastEventFrame,
        nowMs,
        startedAtMs: tracker.startedAtMs,
      };
    },
  };
  return tracker;
}
