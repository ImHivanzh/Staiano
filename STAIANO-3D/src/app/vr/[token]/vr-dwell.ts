/**
 * Dwell da sguardo per il cliente senza controller: tenere lo sguardo su un
 * bersaglio oltre la soglia attiva l'azione. Macchina a stati pura (nessun
 * three, nessun DOM), così la temporizzazione si prova con vitest.
 */

/** Permanenza sullo stesso punto a terra prima del teletrasporto. */
export const TELEPORT_DWELL_MS = 1200;
/** Permanenza su una riga del pannello comandi prima dell'attivazione. */
export const MENU_DWELL_MS = 1500;

export type DwellState = {
  targetId: string | null;
  /** Timestamp (stesso orologio di `now`) in cui il bersaglio è comparso. */
  since: number | null;
  /** Già scattato per questa permanenza: non ripetere finché non cambia bersaglio. */
  fired: boolean;
};

export type DwellStep = {
  state: DwellState;
  /** Avanzamento 0..1 verso la soglia sul bersaglio corrente. */
  progress: number;
  /** Vero solo nel passo in cui la permanenza raggiunge la soglia. */
  triggered: boolean;
};

export function createDwellState(): DwellState {
  return { targetId: null, since: null, fired: false };
}

/**
 * Avanza di un passo. `targetId` null (o stringa vuota) azzera tutto, un
 * bersaglio diverso ricomincia da capo sullo stesso passo; sullo stesso
 * bersaglio il progresso cresce col tempo trascorso da `since`.
 */
export function stepDwell(
  state: DwellState,
  targetId: string | null,
  now: number,
  thresholdMs: number,
): DwellStep {
  if (!targetId) {
    return { state: createDwellState(), progress: 0, triggered: false };
  }
  if (state.targetId !== targetId || state.since === null) {
    const instant = thresholdMs <= 0;
    return {
      state: { targetId, since: now, fired: instant },
      progress: instant ? 1 : 0,
      triggered: instant,
    };
  }
  const elapsed = Math.max(0, now - state.since);
  const progress =
    thresholdMs <= 0 ? 1 : Math.min(1, elapsed / thresholdMs);
  if (elapsed >= thresholdMs && !state.fired) {
    return {
      state: { ...state, fired: true },
      progress: 1,
      triggered: true,
    };
  }
  return { state, progress, triggered: false };
}
