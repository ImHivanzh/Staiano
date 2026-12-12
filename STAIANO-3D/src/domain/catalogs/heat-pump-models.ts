import type { HeatPumpProduct } from "./heat-pump-schema";

/** Blender models in public/models/hvac, built by scripts/blender/heat-pump-outdoor-units.py. */
export function heatPumpModelUrl(
  product: Pick<
    HeatPumpProduct,
    "manufacturer" | "family" | "widthMm" | "heightMm"
  >,
): string | null {
  const { manufacturer, family, widthMm, heightMm } = product;
  let name: string | null = null;
  if (manufacturer === "Chaffoteaux" && /^(ARIANEXT|PIGMA ADVANCE HYBRID)/.test(family))
    name = `chaffoteaux-arianext-${heightMm}`;
  else if (manufacturer === "Gree" && /^VERSATI III/.test(family))
    name = `gree-versati-iii-${heightMm}`;
  else if (manufacturer === "Gree" && family === "VERSATI V")
    name = `gree-versati-v-${heightMm}`;
  else if (manufacturer === "Daikin" && family === "Altherma 3 M")
    name = `daikin-altherma-3m-${widthMm}`;
  // I GLB Altherma 3 R / 3 H HT sono nominati con l'altezza dell'unità; le versioni di catalogo
  // salvate nei vecchi progetti hanno larghezza e altezza invertite (es. ERGA 740×884), quindi la chiave è il lato minore.
  else if (manufacturer === "Daikin" && /^Altherma 3 (R|H HT)/.test(family))
    name = `daikin-altherma-3r-${Math.min(widthMm, heightMm)}`;
  else if (manufacturer === "LG" && /^THERMA V Monoblocco G/.test(family))
    name = `lg-therma-v-g-${widthMm}`;
  else if (manufacturer === "LG") name = `lg-therma-v-${widthMm}`;
  return name ?`/models/hvac/heat-pump-${name}.glb` : null;
}
