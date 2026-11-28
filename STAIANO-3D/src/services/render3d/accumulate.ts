/**
 * Accumulo di più fotogrammi con jitter subpixel: è il supersampling del render
 * 3D. Modulo puro (niente three, niente DOM) per poterlo provare senza WebGL.
 */

/** Valore della sequenza di Halton per indice e base dati (indice da 1). */
export function halton(index: number, base: number): number {
  if (!Number.isInteger(index) || index < 1)
    throw new Error(
      "L'indice di Halton deve essere un intero maggiore di zero.",
    );
  if (!Number.isInteger(base) || base < 2)
    throw new Error("La base di Halton deve essere un intero maggiore di uno.");
  let result = 0;
  let fraction = 1;
  let rest = index;
  while (rest > 0) {
    fraction /= base;
    result += fraction * (rest % base);
    rest = Math.floor(rest / base);
  }
  return result;
}

/**
 * Offset di jitter in pixel, due valori per campione in [-0.5, 0.5).
 * Basi 2 e 3 non sono multiple fra loro: la griglia non si ripete.
 */
export function sampleOffsets(count: number): Float32Array {
  if (!Number.isInteger(count) || count < 1)
    throw new Error(
      "Il numero di campioni deve essere un intero maggiore di zero.",
    );
  const offsets = new Float32Array(count * 2);
  for (let index = 0; index < count; index++) {
    offsets[index * 2] = halton(index + 1, 2) - 0.5;
    offsets[index * 2 + 1] = halton(index + 1, 3) - 0.5;
  }
  return offsets;
}

/**
 * Somma i canali RGB del fotogramma appena letto. flipY serve perché readPixels
 * restituisce le righe dal basso, mentre l'immagine le vuole dall'alto.
 */
export function accumulateFrame(
  sum: Float32Array,
  rgba: Uint8Array,
  width: number,
  height: number,
  flipY: boolean,
): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1
  )
    throw new Error("Dimensioni del fotogramma non valide.");
  const pixels = width * height * 4;
  if (sum.length !== pixels)
    throw new Error(
      "Il buffer di accumulo non corrisponde alle dimensioni del fotogramma.",
    );
  if (rgba.length !== pixels)
    throw new Error(
      "I pixel letti non corrispondono alle dimensioni del fotogramma.",
    );
  for (let row = 0; row < height; row++) {
    const target = (flipY ? height - 1 - row : row) * width * 4;
    let source = row * width * 4;
    for (let column = 0; column < width; column++) {
      const at = target + column * 4;
      sum[at] += rgba[source];
      sum[at + 1] += rgba[source + 1];
      sum[at + 2] += rgba[source + 2];
      source += 4;
    }
  }
}

/** Media dei campioni accumulati in RGBA opaco, pronto per ImageData. */
export function averageFrame(
  sum: Float32Array,
  count: number,
): Uint8ClampedArray<ArrayBuffer> {
  if (!Number.isInteger(count) || count < 1)
    throw new Error(
      "Il numero di campioni deve essere un intero maggiore di zero.",
    );
  if (sum.length % 4 !== 0)
    throw new Error("Il buffer di accumulo non contiene pixel RGBA.");
  const average = new Uint8ClampedArray(sum.length);
  const scale = 1 / count;
  for (let at = 0; at < sum.length; at += 4) {
    average[at] = Math.min(255, Math.max(0, Math.round(sum[at] * scale)));
    average[at + 1] = Math.min(
      255,
      Math.max(0, Math.round(sum[at + 1] * scale)),
    );
    average[at + 2] = Math.min(
      255,
      Math.max(0, Math.round(sum[at + 2] * scale)),
    );
    average[at + 3] = 255;
  }
  return average;
}
