import type { Floor } from "@/schemas/project";

const MAX_DIMENSION_PX = 20000;
const MAX_PIXELS = 40_000_000;
function assertRasterSize(width: number, height: number) {
  if (width > MAX_DIMENSION_PX || height > MAX_DIMENSION_PX || width * height > MAX_PIXELS)
    throw new Error("Risoluzione troppo elevata. Ridurre la planimetria.");
}
function ascii(bytes: Uint8Array, start: number, length: number) {
  return String.fromCharCode(...bytes.slice(start, start + length));
}
function be16(bytes: Uint8Array, offset: number) {
  return (bytes[offset] << 8) | bytes[offset + 1];
}
function be32(bytes: Uint8Array, offset: number) {
  return bytes[offset] * 2 ** 24 + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];
}
function le16(bytes: Uint8Array, offset: number) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}
function le24(bytes: Uint8Array, offset: number) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}
function le32(bytes: Uint8Array, offset: number) {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}
/** Dimensioni dall'header, prima di decodificare; null se non leggibili in questa lettura. */
function imageDimensions(
  header: Uint8Array,
  type: string,
): { width: number; height: number } | null {
  if (type === "image/png") {
    if (header.length < 24 || ascii(header, 12, 4) !== "IHDR") return null;
    return { width: be32(header, 16), height: be32(header, 20) };
  }
  if (type === "image/webp") {
    const chunk = ascii(header, 12, 4);
    if (chunk === "VP8X" && header.length >= 30)
      return { width: le24(header, 24) + 1, height: le24(header, 27) + 1 };
    if (chunk === "VP8L" && header.length >= 25 && header[20] === 0x2f) {
      const bits = le32(header, 21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (
      chunk === "VP8 " &&
      header.length >= 30 &&
      header[23] === 0x9d &&
      header[24] === 0x01 &&
      header[25] === 0x2a
    )
      return { width: le16(header, 26) & 0x3fff, height: le16(header, 28) & 0x3fff };
    return null;
  }
  if (type === "image/jpeg") {
    const sofMarkers = new Set([
      0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
    ]);
    // shortcut: scansione nei primi 1 MB (APPn/EXIF inclusi); oltre, ripiego sul controllo post-decode.
    let offset = 2;
    while (offset < header.length) {
      if (header[offset] !== 0xff) return null;
      let markerAt = offset + 1;
      while (markerAt < header.length && header[markerAt] === 0xff) markerAt++;
      if (markerAt >= header.length) return null;
      const marker = header[markerAt];
      if (marker === 0xda || marker === 0xd9) return null;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        offset = markerAt + 1;
        continue;
      }
      if (markerAt + 2 >= header.length) return null;
      const length = be16(header, markerAt + 1);
      if (length < 2) return null;
      if (sofMarkers.has(marker)) {
        if (markerAt + 8 > header.length) return null;
        return { width: be16(header, markerAt + 6), height: be16(header, markerAt + 4) };
      }
      offset = markerAt + 1 + length;
    }
  }
  return null;
}
export async function readRaster(
  file: File,
): Promise<NonNullable<Floor["background"]>> {
  if (file.size > 15 * 1024 * 1024)
    throw new Error("Immagine troppo grande. Limite 15 MB.");
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
    throw new Error("Usare PNG, JPEG o WebP per lo sfondo immagine.");
  const signature = new Uint8Array(
    await file.slice(0, Math.min(file.size, 1024 * 1024)).arrayBuffer(),
  );
  const png =
    signature[0] === 137 &&
    signature[1] === 80 &&
    signature[2] === 78 &&
    signature[3] === 71;
  const jpeg =
    signature[0] === 255 && signature[1] === 216 && signature[2] === 255;
  const webp =
    ascii(signature, 0, 4) === "RIFF" &&
    ascii(signature, 8, 4) === "WEBP";
  if (
    (file.type === "image/png" && !png) ||
    (file.type === "image/jpeg" && !jpeg) ||
    (file.type === "image/webp" && !webp)
  )
    throw new Error(
      "Il contenuto del file non corrisponde al formato immagine dichiarato.",
    );
  // Cap applicato sull'header, prima di creare Image: un IHDR enorme non decodifica.
  const dimensions = imageDimensions(signature, file.type);
  if (dimensions) assertRasterSize(dimensions.width, dimensions.height);
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Immagine non leggibile."));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error("Il file non contiene un'immagine valida."));
    image.src = dataUrl;
  });
  assertRasterSize(img.width, img.height);
  return {
    dataUrl,
    widthPx: img.width,
    heightPx: img.height,
    metersPerPixel: 10 / img.width,
    origin: { x: 0, y: 0 },
    opacity: 0.5,
    filename: file.name.slice(0, 255),
  };
}
