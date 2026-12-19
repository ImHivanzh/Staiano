import { roomTone, type RoomTone } from "@/domain/room-tone";

/**
 * Illuminamento consigliato (lx) per tipo di ambiente residenziale. Sono valori
 * di buona pratica, non requisiti di legge: in casa non esiste una norma
 * cogente (UNI EN 12464-1 vale per i posti di lavoro). Da verificare sul testo
 * prima di presentarli come normativi. Il piano di lavoro è a `WORK_PLANE_M`.
 */
export const LIGHTING_TARGET_LUX: Record<RoomTone, number> = {
  living: 150,
  bedroom: 100,
  kitchen: 300,
  bath: 200,
  study: 300,
  passage: 100,
  service: 100,
  outdoor: 50,
  other: 150,
};

export const lightingUseFor = (name: string, usage = ""): RoomTone =>
  roomTone(name, usage);

export const WORK_PLANE_M = 0.85;
export const DEFAULT_MAINTENANCE_FACTOR = 0.8;
/** Interasse massimo / distanza apparecchio-piano di lavoro (diffusori incassati). */
export const SPACING_TO_HEIGHT = 1.25;

/**
 * Fattore di utilizzazione per riflettanze 70/50/20 in funzione dell'indice del
 * locale, riferito al flusso in uscita dall'apparecchio (come i lumen di
 * catalogo dei LED integrati: LOR già incluso). Ordine di grandezza, non dato
 * di produttore; coerente entro ~15% con il calcolo punto per punto.
 */
const UTILIZATION: readonly (readonly [number, number])[] = [
  [0.6, 0.55],
  [1, 0.7],
  [1.5, 0.78],
  [2, 0.83],
  [3, 0.88],
  [5, 0.92],
];

/** Indice del locale K = a·b / (h·(a+b)); per un poligono a+b ≈ perimetro/2. */
export function roomIndex(
  areaM2: number,
  perimeterM: number,
  mountingHeightM: number,
) {
  return areaM2 / (mountingHeightM * (perimeterM / 2));
}

export function utilizationFactor(k: number) {
  if (k <= UTILIZATION[0][0]) return UTILIZATION[0][1];
  for (let i = 1; i < UTILIZATION.length; i++) {
    const [k1, u1] = UTILIZATION[i];
    if (k <= k1) {
      const [k0, u0] = UTILIZATION[i - 1];
      return u0 + ((u1 - u0) * (k - k0)) / (k1 - k0);
    }
  }
  return UTILIZATION[UTILIZATION.length - 1][1];
}

export type LumenInput = {
  areaM2: number;
  perimeterM: number;
  /** Quota dell'intradosso del soffitto (m). */
  ceilingM: number;
  targetLux: number;
  fixtureLumens: number;
  maintenanceFactor?: number;
  workPlaneM?: number;
};

export type LumenPlan = {
  roomIndex: number;
  utilization: number;
  mountingHeightM: number;
  maxSpacingM: number;
  requiredLumens: number;
  /** Apparecchi minimi per raggiungere il target. */
  count: number;
};

/** Metodo del flusso totale: Φ = E·A / (UF·MF), N = ceil(Φ / Φ_apparecchio). */
export function planLumens(input: LumenInput): LumenPlan {
  const mf = input.maintenanceFactor ?? DEFAULT_MAINTENANCE_FACTOR;
  const plane = input.workPlaneM ?? WORK_PLANE_M;
  for (const value of [
    input.areaM2,
    input.perimeterM,
    input.ceilingM,
    input.targetLux,
    input.fixtureLumens,
    mf,
  ])
    if (!Number.isFinite(value) || value <= 0)
      throw new Error("Superficie, quote, lux e lumen devono essere positivi.");
  if (mf > 1) throw new Error("Il fattore di manutenzione non supera 1.");
  const mountingHeightM = Math.max(0.5, input.ceilingM - plane);
  const k = roomIndex(input.areaM2, input.perimeterM, mountingHeightM);
  const utilization = utilizationFactor(k);
  const requiredLumens = (input.targetLux * input.areaM2) / (utilization * mf);
  return {
    roomIndex: k,
    utilization,
    mountingHeightM,
    maxSpacingM: SPACING_TO_HEIGHT * mountingHeightM,
    requiredLumens,
    count: Math.max(1, Math.ceil(requiredLumens / input.fixtureLumens)),
  };
}
