/**
 * Lato lungo della fotografia esportata. Sotto i 2560 px il render si vede
 * morbido appena lo si guarda a piena risoluzione: la finestra dell'operatore
 * non è la misura del file che consegna.
 */
export const PHOTO_LONG_EDGE = 2560;

/**
 * Tetto di memoria: ogni pixel costa ~12 volte i suoi 4 byte (tre target
 * RGBA float del tracer più il buffer OIDN), quindi il budget si ferma a
 * 2560×1440 e non alla risoluzione massima del canvas.
 */
export const MAX_PHOTO_PIXELS = PHOTO_LONG_EDGE * 1440;

/**
 * Oltre, un canvas minuscolo chiederebbe un ingrandimento assurdo: sotto i
 * 640 px la foto resta 4 volte il canvas, non 2560.
 */
const MAX_RENDER_SCALE = 4;

/**
 * Rapporto fra i pixel tracciati dal path tracer e quelli del canvas.
 *
 * Sopra 1 si sale fino al lato lungo della fotografia, così il file esportato
 * resta nitido anche quando la finestra è piccola. Sotto 1 si scende solo se il
 * canvas da solo supera il tetto di memoria: tracciare ancora meno pixel e
 * ingrandirli stempera i bordi, e nessun denoise li recupera.
 */
export function photoRenderScale(width: number, height: number) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const forLongEdge = PHOTO_LONG_EDGE / Math.max(w, h);
  const forMemory = Math.sqrt(MAX_PHOTO_PIXELS / (w * h));
  return Math.min(Math.max(1, forLongEdge), forMemory, MAX_RENDER_SCALE);
}
