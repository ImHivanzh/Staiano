/**
 * Composizione di una bocchetta lineare a partire dai moduli di catalogo.
 *
 * Regola di progetto: si minimizza il numero di "stacchi", dove ogni modulo
 * pesa ceil(lunghezza_mm / 1000). A parità di stacchi pesano meno i moduli e
 * poi la lunghezza totale (sfrido minimo). Così 3 m diventano 2000 + 1000
 * (3 stacchi) e non 1500 + 1500 (4 stacchi).
 */

/** Limite dell'editor: oltre questo totale il punto non è più componibile. */
export const MAX_TOTAL_MM = 10000;

export type ModuleComposition = {
  /** Moduli dal più lungo al più corto. */
  lengthsMm: number[];
  totalMm: number;
  modules: number;
  /** Somma dei pesi ceil(modulo / 1000): la metrica richiesta. */
  stacchi: number;
};

const staccoWeight = (mm: number) => Math.ceil(mm / 1000);

const CACHE_LIMIT = 500;
const cache = new Map<string, ModuleComposition | null>();

function clone(composition: ModuleComposition): ModuleComposition {
  return { ...composition, lengthsMm: [...composition.lengthsMm] };
}

function remember(key: string, value: ModuleComposition | null) {
  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(key, value);
}

/**
 * Compone i moduli per coprire almeno `requiredMm`.
 * Restituisce `null` se non ci sono moduli validi o se il punto supera il
 * limite componibile dell'editor.
 */
export function composeModules(
  requiredMm: number,
  eligibleMm: readonly number[],
): ModuleComposition | null {
  const lengths = [
    ...new Set(
      eligibleMm
        .filter((mm) => Number.isFinite(mm) && mm > 0)
        .map((mm) => Math.round(mm)),
    ),
  ].sort((a, b) => b - a);
  if (!lengths.length || !Number.isFinite(requiredMm) || requiredMm <= 0)
    return null;
  const target = Math.ceil(requiredMm);
  if (target > MAX_TOTAL_MM) return null;
  const maxLength = lengths[0];
  // La composizione ottimale non supera target + modulo più lungo: togliere
  // un modulo la porterebbe sotto il fabbisogno.
  const limit = target + maxLength;
  const key = `${target}|${lengths.join(",")}`;
  if (cache.has(key)) {
    const cached = cache.get(key)!;
    return cached ? clone(cached) : null;
  }

  const INF = Number.POSITIVE_INFINITY;
  const bestStacchi = new Array<number>(limit + 1).fill(INF);
  const bestModules = new Array<number>(limit + 1).fill(INF);
  const choice = new Array<number>(limit + 1).fill(0);
  bestStacchi[0] = 0;
  bestModules[0] = 0;
  for (let sum = 1; sum <= limit; sum++) {
    for (const length of lengths) {
      if (length > sum) continue;
      const previous = sum - length;
      if (bestStacchi[previous] === INF) continue;
      const stacchi = bestStacchi[previous] + staccoWeight(length);
      const modules = bestModules[previous] + 1;
      if (
        stacchi < bestStacchi[sum] ||
        (stacchi === bestStacchi[sum] && modules < bestModules[sum])
      ) {
        bestStacchi[sum] = stacchi;
        bestModules[sum] = modules;
        choice[sum] = length;
      }
    }
  }

  let bestSum = -1;
  for (let sum = target; sum <= limit; sum++) {
    if (bestStacchi[sum] === INF) continue;
    if (
      bestSum < 0 ||
      bestStacchi[sum] < bestStacchi[bestSum] ||
      (bestStacchi[sum] === bestStacchi[bestSum] &&
        bestModules[sum] < bestModules[bestSum]) ||
      (bestStacchi[sum] === bestStacchi[bestSum] &&
        bestModules[sum] === bestModules[bestSum] &&
        sum < bestSum)
    )
      bestSum = sum;
  }
  if (bestSum < 0) {
    remember(key, null);
    return null;
  }

  const lengthsMm: number[] = [];
  for (let sum = bestSum; sum > 0; sum -= choice[sum])
    lengthsMm.push(choice[sum]);
  const result: ModuleComposition = {
    lengthsMm,
    totalMm: bestSum,
    modules: lengthsMm.length,
    stacchi: bestStacchi[bestSum],
  };
  remember(key, result);
  return clone(result);
}

/** Compone i moduli a partire dalla portata richiesta per il punto. */
export function composeModulesForAirflow(
  requiredAirflowM3h: number,
  airflowPerMeterM3h: number,
  eligibleMm: readonly number[],
): ModuleComposition | null {
  if (
    !Number.isFinite(requiredAirflowM3h) ||
    requiredAirflowM3h <= 0 ||
    !Number.isFinite(airflowPerMeterM3h) ||
    airflowPerMeterM3h <= 0
  )
    return null;
  return composeModules(
    (requiredAirflowM3h / airflowPerMeterM3h) * 1000,
    eligibleMm,
  );
}
