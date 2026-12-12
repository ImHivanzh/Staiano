import type { FanCoilProduct } from "./fan-coil-schema";

/**
 * Modelli Blender in public/models/hvac, generati da scripts/blender/innova-farna.py,
 * innova-ducto.py, aermec-fcz.py, olimpia-bi2.py e olimpia-bi2-naked.py.
 * Le famiglie elencate qui non usano piu il corpo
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
    const size = `${product.widthMm}-${product.heightMm}-${product.depthMm}`;
    // Bi2 Naked da incasso: si vede il pannello a filo muro. La serie si distingue
    // dalla profondità di incasso (126 ultraslim, 198 slim), non dal nome del modello.
    // Un GLB per larghezza: la griglia a listelli non deve dimezzarsi in scala X.
    if (/^Bi2 Naked/.test(product.family)) {
      const series =
        product.depthMm === 126 ? "ultraslim" : product.depthMm === 198 ? "slim" : null;
      return series && OLIMPIA_NAKED_ENVELOPES.has(`${series}-${size}`)
        ? `/models/hvac/olimpia-bi2-naked-${series}-realistic-${product.widthMm}.glb`
        : null;
    }
    // SLR: stessa scocca frontale della SL (pannello radiante interno, catalogo
    // Olimpia IT_Bi2 pp. 150/158); cambia solo la profondità delle taglie grandi
    // (200 vs 179). Gate esatto per famiglia: Bi2 Air a D200 e SLR a D179 tornano
    // al corpo procedurale, i GLB si condividono solo a inviluppo coincidente.
    const model = OLIMPIA_MODELS[product.family] as
      | { kind: "air" | "smart"; envelopes: Set<string> }
      | undefined;
    return model && model.envelopes.has(size)
      ? `/models/hvac/olimpia-bi2-${model.kind}-realistic-${size}.glb`
      : null;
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
  const size = `${product.widthMm}-${product.heightMm}-${product.depthMm}`;
  switch (product.family) {
    case "FÄRNA":
      return `/models/hvac/innova-farna-${product.widthMm < 720 ? "small" : "big"}-realistic.glb`;
    case "AirLeaf SL":
      return AIRLEAF_SL_ENVELOPES.has(size)
        ? `/models/hvac/innova-airleaf-sl-realistic-${product.widthMm}x${product.heightMm}x${product.depthMm}.glb`
        : null;
    case "AirLeaf SLS":
      return AIRLEAF_SLS_ENVELOPES.has(size)
        ? `/models/hvac/innova-airleaf-sls-realistic-${product.widthMm}x${product.heightMm}x${product.depthMm}.glb`
        : null;
    case "AirLeaf SLI":
    case "AirLeaf RSI":
    case "AirLeaf SLSI":
      // Solo il corpo: il pannello estetico dipende dal tipo scelto in scheda
      // (tradizionale/rasomuro) e lo risolve fanCoilSliModelUrls.
      return fanCoilSliModelUrls(product, null)?.core ?? null;
    case "Ducto":
      return DUCTO_ENVELOPES.has(size)
        ? `/models/hvac/innova-ducto-realistic-${product.widthMm}.glb`
        : null;
    case "Ducto THIN":
      return DUCTO_THIN_ENVELOPES.has(size)
        ? `/models/hvac/innova-ducto-thin-realistic-${product.widthMm}.glb`
        : null;
    case "Ducto Multi": {
      const sizeLabel = multiWidth(product.widthMm);
      return sizeLabel && DUCTO_MULTI_ENVELOPES.has(size)
        ? `/models/hvac/innova-ducto-multi-realistic-${sizeLabel}.glb`
        : null;
    }
    case "Ducto Multi THIN": {
      const sizeLabel = multiWidth(product.widthMm);
      return sizeLabel && DUCTO_MULTI_THIN_ENVELOPES.has(size)
        ? `/models/hvac/innova-ducto-multi-thin-realistic-${sizeLabel}.glb`
        : null;
    }
    case "OSMO RS": {
      const width = OSMO_RS_WIDTHS.has(product.widthMm) ? product.widthMm : null;
      return width && product.heightMm === 580 && product.depthMm === 129
        ? `/models/hvac/innova-osmo-rs-realistic-${width}.glb`
        : null;
    }
    case "OSMO SL": {
      const width = OSMO_RS_WIDTHS.has(product.widthMm) ? product.widthMm : null;
      return width && product.heightMm === 580 && product.depthMm === 129
        ? `/models/hvac/innova-osmo-sl-realistic-${width}.glb`
        : null;
    }
    case "Filomuro Slim Fit":
      return FILOMURO_SLIM_ENVELOPES.has(size)
        ? `/models/hvac/innova-filomuro-realistic-${product.widthMm}.glb`
        : null;
    case "Filomuro Slim Fit XL":
      return FILOMURO_XL_ENVELOPES.has(size)
        ? `/models/hvac/innova-filomuro-xl-realistic-${product.widthMm}.glb`
        : null;
    case "Filomuro Incasso":
      return FILOMURO_INCASSO_ENVELOPES.has(size)
        ? `/models/hvac/innova-filomuro-incasso-realistic-${product.widthMm}.glb`
        : null;
    default:
      return null;
  }
}

export type FanCoilSliModels = { core: string; panel: string | null };

type ModelProduct = Pick<
  FanCoilProduct,
  "manufacturer" | "family" | "widthMm" | "heightMm" | "depthMm"
>;

/**
 * Coppia corpo+pannello per AirLeaf SLI/RSI/SLSI a incasso. Il pannello
 * estetico ha quote proprie (fanCoilPanelDimensions): un GLB per inviluppo
 * pannello effettivo, null fuori dalle combinazioni di catalogo (il viewer
 * tiene allora il pannello procedurale). Fuori gate sul corpo: tutto null,
 * mai una riscalatura; senza pannello richiesto vale solo il corpo.
 */
export function fanCoilSliModelUrls(
  product: ModelProduct | null,
  panel: Pick<FanCoilProduct, "widthMm" | "heightMm" | "depthMm"> | null,
): FanCoilSliModels | null {
  if (!product || product.manufacturer !== "Innova") return null;
  const heights =
    product.family === "AirLeaf SLSI"
      ? SLI_SLIM_HEIGHTS
      : product.family === "AirLeaf RSI"
        ? SLI_2T_HEIGHTS
        : product.family === "AirLeaf SLI"
          ? SLI_ALL_HEIGHTS
          : null;
  if (
    !heights ||
    !SLI_CORE_WIDTHS.has(product.widthMm) ||
    !heights.has(product.heightMm) ||
    product.depthMm !== 126
  )
    return null;
  const core = `/models/hvac/innova-sli-core-realistic-${product.widthMm}x${product.heightMm}.glb`;
  const panelUrl =
    panel &&
    panel.depthMm === 30 &&
    SLI_PANEL_ENVELOPES.has(`${panel.widthMm}-${panel.heightMm}`)
      ? `/models/hvac/innova-sli-panel-realistic-${panel.widthMm}x${panel.heightMm}.glb`
      : null;
  return { core, panel: panelUrl };
}

/** Larghezze della scheda OSMO 2026: estremità tonde e passo alette non si deformano. */
const OSMO_RS_WIDTHS = new Set([680, 880, 1080, 1280, 1480]);

/**
 * Inviluppi (W-H-D mm) per famiglia dei GLB generati da scripts/blender/olimpia-bi2.py.
 * Fuori da queste quote esatte niente riscalatura: si torna al corpo procedurale.
 * SL e SLR condividono i file Air/Smart a inviluppo coincidente; i D200 sono SLR.
 */
const OLIMPIA_AIR_SMALL = ["695-599-150", "895-599-150", "1095-599-150", "1295-599-150"];
const OLIMPIA_MODELS: Record<
  string,
  { kind: "air" | "smart"; envelopes: Set<string> }
> = {
  "Bi2 Air": {
    kind: "air",
    envelopes: new Set([...OLIMPIA_AIR_SMALL, "1345-599-179", "1415-599-179"]),
  },
  "Bi2 SLR Air": {
    kind: "air",
    envelopes: new Set([...OLIMPIA_AIR_SMALL, "1345-599-200", "1415-599-200"]),
  },
  "Bi2 Smart S1": {
    kind: "smart",
    envelopes: new Set(["759-579-150", "959-579-150", "1159-579-150", "1359-579-150"]),
  },
  "Bi2 SLR SMART S1": {
    kind: "smart",
    envelopes: new Set(["759-579-150", "959-579-150", "1159-579-150", "1359-579-150"]),
  },
};

/** Inviluppi Bi2 Naked (serie-W-H-D): un GLB per larghezza, griglia a passo fisso. */
const OLIMPIA_NAKED_ENVELOPES = new Set([
  "ultraslim-525-576-126",
  "ultraslim-725-576-126",
  "ultraslim-925-576-126",
  "ultraslim-1125-576-126",
  "slim-1110-599-198",
  "slim-1180-599-198",
]);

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

/**
 * Inviluppi di catalogo (W-H-D mm) dei GLB Innova per taglia: fuori da queste
 * quote esatte niente riscalatura, si torna allo schizzo procedurale.
 */
const AIRLEAF_SL_ENVELOPES = new Set([
  "735-579-129", "935-579-129", "1135-579-129", "1335-579-129", "1535-579-129",
  "737-639-131", "937-639-131", "1137-639-131", "1337-639-131", "1537-639-131",
]);
const AIRLEAF_SLS_ENVELOPES = new Set([
  "735-379-129", "935-379-129", "1135-379-129", "1335-379-129", "1535-379-129",
]);
const DUCTO_ENVELOPES = new Set([
  "590-240-695", "790-240-695", "990-240-695", "1190-240-695", "1440-240-695",
]);
const DUCTO_THIN_ENVELOPES = new Set([
  "590-185-575", "790-185-575", "990-185-575", "1190-185-575", "1440-185-575",
]);
const DUCTO_MULTI_ENVELOPES = new Set([
  "790-240-695", "990-240-695", "1190-240-695", "1440-240-695",
]);
const DUCTO_MULTI_THIN_ENVELOPES = new Set([
  "790-185-575", "990-185-575", "1190-185-575", "1440-185-575",
]);
const FILOMURO_SLIM_ENVELOPES = new Set(["815-335-128", "1015-335-128", "1215-335-128"]);
const FILOMURO_XL_ENVELOPES = new Set(["845-335-215", "1245-335-215"]);
const FILOMURO_INCASSO_ENVELOPES = new Set(["804-307-128", "1004-307-128", "1204-307-128"]);

/** Corpo a incasso SLI/RSI/SLSI: stesse larghezze, altezza per versione tubi. */
const SLI_CORE_WIDTHS = new Set([525, 725, 925, 1125, 1325]);
const SLI_2T_HEIGHTS = new Set([576]);
const SLI_ALL_HEIGHTS = new Set([576, 639]);
const SLI_SLIM_HEIGHTS = new Set([376]);

/** Inviluppi pannello (W-H mm) effettivamente combinati in fan-coil.ts. */
const SLI_PANEL_ENVELOPES = new Set([
  ...[772, 972, 1172, 1372, 1572].flatMap((w) => [553, 754, 814].map((h) => `${w}-${h}`)),
  ...[707, 907, 1107, 1307, 1507].flatMap((w) => [523, 723].map((h) => `${w}-${h}`)),
]);
