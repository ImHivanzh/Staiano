/** PNG del frame già orientato: il file non dipende più dal canvas a schermo. */
export function rgbaToPng(
  data: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return "";
  const pixels = new Uint8ClampedArray(data.length);
  pixels.set(data);
  context.putImageData(new ImageData(pixels, width, height), 0, 0);
  return canvas.toDataURL("image/png");
}
