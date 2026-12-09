import type { FanCoilProduct } from "./fan-coil-schema";

/**
 * Modelli Blender in public/models/hvac, generati da scripts/blender/innova-farna.py,
 * innova-ducto.py e aermec-fcz.py. Le famiglie elencate qui non usano piu il corpo
 * procedurale: aggiungerne una significa generare il GLB e verificarlo con
 * scripts/blender/verify-fidelity.py.
 */
export function fanCoilModelUrl(
  product: Pick<
    FanCoilProduct,
    "manufacturer" | "family" | "widthMm" | "heightMm" | "depthMm"
  > | null,
): string | null {
  if (!product) return null;
  if (product.manufacturer === "Olimpia Splendid") {
    // Bi2 Naked da incasso: si vede il pannello a filo muro. La serie si distingue
    // dalla profondità di incasso (126 ultraslim, 198 slim), non dal nome del modello.
    if (/^Bi2 Naked/.test(product.family)) {
      const series =
        product.depthMm === 126 ? "ultraslim" : product.depthMm === 198 ? "slim" : null;
      return series ? `/models/hvac/olimpia-bi2-naked-${series}-realistic.glb` : null;
    }
    return null;
  }
  if (product.manufacturer === "Aermec") {
    if (product.family === "FCZ") {
      // Mobile a vista: una taglia per combinazione di catalogo, così i piedini
      // cilindrici restano tondi con la scala non uniforme del viewer.
      const size = `${product.widthMm}-${product.heightMm}`;
      return FCZ_CABINETS.has(size) ? `/models/hvac/aermec-fcz-realistic-${size}.glb` : null;
    }
    if (
      ["FCZ P", "FCZ PO", "FCZ PR", "FCZ POR", "FCZ PPC"].includes(
        product.family,
      )
    ) {
      // Il gruppo nudo è lo stesso: cambia la profondità della taglia, non la famiglia.
      // PR/POR hanno gli attacchi idraulici a destra: usano la variante specchiata.
      const depth = product.depthMm;
      if (depth !== 453 && depth !== 558) return null;
      const right = product.family === "FCZ PR" || product.family === "FCZ POR";
      return `/models/hvac/aermec-fcz-bare${right ? "-right" : ""}-realistic-${depth}.glb`;
    }
    return null;
  }
  if (product.manufacturer !== "Innova") return null;
  switch (product.family) {
    case "FÄRNA":
      return `/models/hvac/innova-farna-${product.widthMm < 720 ? "small" : "big"}-realistic.glb`;
    case "Ducto":
      return "/models/hvac/innova-ducto-realistic.glb";
    case "Ducto THIN":
      return "/models/hvac/innova-ducto-thin-realistic.glb";
    case "Ducto Multi": {
      const size = multiWidth(product.widthMm);
      return size ? `/models/hvac/innova-ducto-multi-realistic-${size}.glb` : null;
    }
    case "Ducto Multi THIN": {
      const size = multiWidth(product.widthMm);
      return size ? `/models/hvac/innova-ducto-multi-thin-realistic-${size}.glb` : null;
    }
    case "OSMO RS": {
      const width = OSMO_RS_WIDTHS.has(product.widthMm) ? product.widthMm : null;
      return width ? `/models/hvac/innova-osmo-rs-realistic-${width}.glb` : null;
    }
    default:
      return null;
  }
}

/** Larghezze della scheda OSMO 2026: estremità tonde e passo alette non si deformano. */
const OSMO_RS_WIDTHS = new Set([680, 880, 1080, 1280, 1480]);

/** Combinazioni larghezza-altezza della scheda FCZ (versione a vista). */
const FCZ_CABINETS = new Set([
  "640-486",
  "750-486",
  "980-486",
  "1200-486",
  "1320-486",
  "1320-591",
]);

/**
 * Un GLB per larghezza: l'imbocco DN 160 non deve ovalizzarsi con la scala in X del
 * viewer. Solo le larghezze di catalogo hanno un modello; le altre tornano al corpo
 * procedurale invece di essere riscalate.
 */
const MULTI_WIDTHS: Record<number, number> = { 790: 600, 990: 800, 1190: 1000, 1440: 1200 };

function multiWidth(widthMm: number) {
  return MULTI_WIDTHS[widthMm] ?? null;
}
