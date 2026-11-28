/** Solo JPEG: il PDF lo incorpora come DCTDecode, senza ricodifica. */
export async function encodeJpeg(
  rgba: Uint8ClampedArray<ArrayBuffer>,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const image = new ImageData(rgba, width, height);
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error("Il dispositivo non riesce a esportare un render JPEG.");
    context.putImageData(image, 0, 0);
    const blob = await canvas.convertToBlob({
      type: "image/jpeg",
      quality: 0.95,
    });
    return new Uint8Array(await blob.arrayBuffer());
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context)
    throw new Error("Il dispositivo non riesce a esportare un render JPEG.");
  context.putImageData(image, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.95),
  );
  if (!blob)
    throw new Error("Il dispositivo non riesce a esportare un render JPEG.");
  return new Uint8Array(await blob.arrayBuffer());
}

/** readPixels legge dal basso: si riporta l'immagine in alto. */
export function flipRows(
  pixels: Uint8Array,
  width: number,
  height: number,
): Uint8ClampedArray<ArrayBuffer> {
  const flipped = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++)
    flipped.set(
      pixels.subarray(
        (height - 1 - row) * width * 4,
        (height - row) * width * 4,
      ),
      row * width * 4,
    );
  return flipped;
}
