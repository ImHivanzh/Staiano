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
  /**
   * Dopo lo scatto: nessun nuovo trigger (né ripartenza del timing su un
   * bersaglio diverso) finché `targetId` non torna null. Solo il null
   * riarmo — così guardare il pavimento in continuazione non fa catene.
   */
  needsRearm?: boolean;
};

export type DwellStep = {
  state: DwellState;
  /** Avanzamento 0..1 verso la soglia sul bersaglio corrente. */
  progress: number;
  /** Vero solo nel passo in cui la permanenza raggiunge la soglia. */
  triggered: boolean;
};

export function createDwellState(): DwellState {
  return { targetId: null, since: null, fired: false, needsRearm: false };
}

/**
 * Avanza di un passo. `targetId` null (o stringa vuota) azzera tutto e riarmo
 * anche dopo lo scatto. Prima dello scatto un bersaglio diverso ricomincia da
 * capo sullo stesso passo; dopo lo scatto invece lo stato resta agganciato
 * (`needsRearm`): stesso o diverso bersaglio, nessun trigger e nessun nuovo
 * timing finché non passa un null. Sullo stesso bersaglio (pre-scatto) il
 * progresso cresce col tempo trascorso da `since`.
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
  if (state.needsRearm || state.fired) {
    return {
      state: state.needsRearm ? state : { ...state, needsRearm: true },
      progress: 0,
      triggered: false,
    };
  }
  if (state.targetId !== targetId || state.since === null) {
    const instant = thresholdMs <= 0;
    return {
      state: {
        targetId,
        since: now,
        fired: instant,
        needsRearm: instant,
      },
      progress: instant ? 1 : 0,
      triggered: instant,
    };
  }
  const elapsed = Math.max(0, now - state.since);
  const progress = thresholdMs <= 0 ? 1 : Math.min(1, elapsed / thresholdMs);
  if (elapsed >= thresholdMs && !state.fired) {
    return {
      state: { ...state, fired: true, needsRearm: true },
      progress: 1,
      triggered: true,
    };
  }
  return { state, progress, triggered: false };
}
