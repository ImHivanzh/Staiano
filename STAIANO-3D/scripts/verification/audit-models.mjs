/**
 * Elenca i prodotti di catalogo che non hanno un modello 3D dedicato.
 *
 * Le regole replicano quelle del viewer: ogni voce qui sotto rimanda al file che
 * decide il modello, così un cambio nel renderer va allineato anche qui.
 *   - terminali: src/configurator/viewer3d/ecoclima-diffuser-models.ts e
 *     terminal-models-coverage.test.ts
 *   - ventilconvettori: src/configurator/viewer3d/FanCoilMeshes.tsx e
 *     src/domain/catalogs/fan-coil-models.ts (la regola è replicata: il file
 *     mancante deve risultare mancante, non coperto)
 *   - split, cassette: public/models/{splits,cassettes}/manifest.json
 *   - pompe di calore: src/domain/catalogs/heat-pump-models.ts
 *   - stufe: prefisso del file in public/models/stoves
 *
 * Uso: node scripts/verification/audit-models.mjs [--json <percorso>]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (path) => JSON.parse(readFileSync(root + path, "utf8"));
const glb = (url) => existsSync(root + "public" + url);

/* Terminali Ecoclima: stesse famiglie senza modello dichiarate dal test di copertura. */
const diffuserMap = readFileSync(
  root + "src/configurator/viewer3d/ecoclima-diffuser-models.ts",
  "utf8",
);
const diffuserModels = {};
for (const [, model, list] of diffuserMap.matchAll(/^ {2}"([a-z0-9-]+)": \[([^\]]+)\]/gm)) {
  diffuserModels[model] = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}
const grilleFamilies = [
  ...(diffuserMap.match(/export const ecoclimaGrilleFamilies = \[([\s\S]*?)\];/)?.[1] ?? "").matchAll(/"([^"]+)"/g),
].map((m) => m[1]);
const withoutModel = /^(EGE|EVALI|EMV-(?!PFS$|BVS$|S$|J$|350$).+)$/;
const hvacGrille = (code) =>
  code === "EGA6" ? "ega6" : code === "EBL" ? "ebl" : code === "EGF" ? "egf" : ["EGF-PUSH", "EGFR-PUSH"].includes(code) ? "egf-push" : null;

const terminals = [];
for (const family of read("catalog-data/generated/ecoclima.json").families) {
  const code = family.familyCode;
  for (const variant of family.variants) {
    const hvac = hvacGrille(code);
    const diffuser = Object.keys(diffuserModels).find((model) => diffuserModels[model].includes(code));
    const urls = hvac ? [`/models/hvac/${hvac}-realistic.glb`]
      : diffuser ? [`/models/ecoclima/diffusers/${diffuser}.glb`]
      : grilleFamilies.includes(code) ? [`/models/ecoclima/${code.toLowerCase()}/${variant.id}.glb`]
      : code === "EDLS" ? [`/models/ecoclima/edls-${variant.slotWidthMm === 30 ? 30 : 20}-${variant.slotCount}.glb`]
      : /^EDFLB?(NA)?-\d+$/.test(code) ? [`/models/ecoclima/edfl-realistic-${variant.slotCount}.glb`]
      : [];
    const missingFile = urls.filter((url) => !glb(url));
    if (!urls.length && !withoutModel.test(code))
      terminals.push({ family: code, name: family.name, variant: variant.id, reason: "nessun percorso 3D" });
    for (const url of missingFile)
      terminals.push({ family: code, name: family.name, variant: variant.id, reason: `file assente: ${url}` });
  }
}

/* Ventilconvettori: famiglie coperte dai rami di FanCoilMeshes.tsx, elencate a mano
   perché i prefissi (Filomuro) nasconderebbero famiglie nuove. */
const fanCoilCovered = new Set([
  "AirLeaf SL",
  "AirLeaf SLS",
  "AirLeaf SLI",
  "AirLeaf RSI",
  "AirLeaf SLSI",
  "Filomuro Slim Fit",
  "Filomuro Slim Fit XL",
  "Filomuro Incasso",
  "OSMO SL",
  "Bi2 Air",
  "Bi2 Smart S1",
]);

/* Stessa regola di src/domain/catalogs/fan-coil-models.ts. Il file deve esistere:
   un GLB cancellato è un modello mancante, non una famiglia coperta. */
const FCZ_CABINETS = new Set(['640-486', '750-486', '980-486', '1200-486', '1320-486', '1320-591']);
const MULTI_WIDTHS = { 790: 600, 990: 800, 1190: 1000, 1440: 1200 };
const OSMO_RS_WIDTHS = new Set([680, 880, 1080, 1280, 1480]);
function dedicatedFanCoilUrl({ manufacturer, family, widthMm, heightMm, depthMm }) {
  if (manufacturer === 'Olimpia Splendid') {
    if (/^Bi2 Naked/.test(family)) {
      const series = depthMm === 126 ? 'ultraslim' : depthMm === 198 ? 'slim' : null;
      return series ? `/models/hvac/olimpia-bi2-naked-${series}-realistic.glb` : null;
    }
    return null;
  }
  if (manufacturer === 'Aermec') {
    if (family === 'FCZ') {
      const size = `${widthMm}-${heightMm}`;
      return FCZ_CABINETS.has(size) ? `/models/hvac/aermec-fcz-realistic-${size}.glb` : null;
    }
    if (['FCZ P', 'FCZ PO', 'FCZ PR', 'FCZ POR', 'FCZ PPC'].includes(family)) {
      const depth = depthMm;
      if (depth !== 453 && depth !== 558) return null;
      const right = family === 'FCZ PR' || family === 'FCZ POR';
      return `/models/hvac/aermec-fcz-bare${right ? '-right' : ''}-realistic-${depth}.glb`;
    }
    return null;
  }
  if (manufacturer !== 'Innova') return null;
  switch (family) {
    case "FÄRNA":
      return `/models/hvac/innova-farna-${widthMm < 720 ? "small" : "big"}-realistic.glb`;
    case "Ducto":
      return "/models/hvac/innova-ducto-realistic.glb";
    case "Ducto THIN":
      return "/models/hvac/innova-ducto-thin-realistic.glb";
    case "Ducto Multi": {
      const size = MULTI_WIDTHS[widthMm];
      return size ? `/models/hvac/innova-ducto-multi-realistic-${size}.glb` : null;
    }
    case "Ducto Multi THIN": {
      const size = MULTI_WIDTHS[widthMm];
      return size ? `/models/hvac/innova-ducto-multi-thin-realistic-${size}.glb` : null;
    }
    case "OSMO RS":
      return OSMO_RS_WIDTHS.has(widthMm) ? `/models/hvac/innova-osmo-rs-realistic-${widthMm}.glb` : null;
    default:
      return null;
  }
}

const fanCoils = read("catalog-data/generated/fan-coils.json").products;
const fanCoilMissing = new Map();
for (const product of fanCoils) {
  const key = `${product.manufacturer} | ${product.family}`;
  if (fanCoilCovered.has(product.family)) continue;
  const url = dedicatedFanCoilUrl(product);
  const reason = !url ? "nessun modello dedicato" : !glb(url) ? `file assente: ${url}` : null;
  if (reason) {
    if (!fanCoilMissing.has(key)) fanCoilMissing.set(key, { family: key, products: 0, reasons: new Set() });
    const row = fanCoilMissing.get(key);
    row.products += 1;
    row.reasons.add(reason);
  }
}

/* Split e cassette: famiglie del catalogo coperte dai manifest. */
const splitCovered = new Set([
  ...read("public/models/splits/manifest.json").map((m) => m.family),
  ...read("public/models/cassettes/manifest.json").map((m) => m.family),
]);
const splitMissing = [...new Set(
  (read("catalog-data/generated/splits.json").indoorUnits ?? []).map((u) => u.family),
)].filter((family) => !splitCovered.has(family));

/* Pompe di calore: stessa regola di heat-pump-models.ts. */
function heatPumpUrl({ manufacturer, family, widthMm, heightMm }) {
  let name = null;
  if (manufacturer === "Chaffoteaux" && /^(ARIANEXT|PIGMA ADVANCE HYBRID)/.test(family)) name = `chaffoteaux-arianext-${heightMm}`;
  else if (manufacturer === "Gree" && /^VERSATI III/.test(family)) name = `gree-versati-iii-${heightMm}`;
  else if (manufacturer === "Gree" && family === "VERSATI V") name = `gree-versati-v-${heightMm}`;
  else if (manufacturer === "Daikin" && family === "Altherma 3 M") name = `daikin-altherma-3m-${widthMm}`;
  else if (manufacturer === "Daikin" && /^Altherma 3 (R|H HT)/.test(family)) name = `daikin-altherma-3r-${heightMm}`;
  else if (manufacturer === "LG" && /^THERMA V Monoblocco G/.test(family)) name = `lg-therma-v-g-${widthMm}`;
  else if (manufacturer === "LG") name = `lg-therma-v-${widthMm}`;
  return name ? `/models/hvac/heat-pump-${name}.glb` : null;
}
const heatPumps = read("catalog-data/generated/heat-pumps.json").products;
const heatPumpMissing = heatPumps.filter((product) => {
  const url = heatPumpUrl(product);
  return !url || !glb(url);
});

/* Stufe: un prodotto è coperto quando esiste un GLB che inizia con il suo id. */
const stoveFiles = readdirSync(root + "public/models/stoves");
const stoves = read("catalog-data/generated/stoves-technical.json").products;
const stoveMissing = stoves.filter((product) => !stoveFiles.some((file) => file.startsWith(`${product.id}-`)));

/* Radiatori: la copertura si misura nel test src/configurator/viewer3d/radiator-coverage.test.ts,
   che chiama le stesse funzioni del viewer e scrive output/radiatori-copertura.json.
   Qui si riporta l'ultima misura disponibile, senza dichiarare copertura a naso. */
const radiatorCatalogs = ["cordivari", "cordivari-comfort", "cordivari-range", "global", "lazzarini", "zehnder"]
  .map((name) => ({ name, count: read(`catalog-data/generated/${name}.json`).products.length }));
const radiatorMeasurement = existsSync(root + "output/radiatori-copertura.json")
  ? read("output/radiatori-copertura.json")
  : null;

const fanCoilRows = [...fanCoilMissing.values()];
const report = {
  generatedAt: new Date().toISOString(),
  terminals: { missingCount: terminals.length, families: [...new Set(terminals.map((t) => t.family))], items: terminals },
  fanCoils: { missingCount: fanCoilRows.reduce((sum, row) => sum + row.products, 0), families: fanCoilRows.map((row) => ({ ...row, reasons: [...row.reasons] })) },
  splits: { missingCount: splitMissing.length, families: splitMissing },
  heatPumps: { missingCount: heatPumpMissing.length, families: [...new Set(heatPumpMissing.map((p) => p.family))] },
  stoves: { missingCount: stoveMissing.length, families: [...new Set(stoveMissing.map((p) => p.id))] },
  radiators: {
    catalogs: radiatorCatalogs,
    measured: radiatorMeasurement
      ? { total: radiatorMeasurement.total, tiers: radiatorMeasurement.tiers }
      : null,
    note: radiatorMeasurement
      ? "profilo = ricostruzione procedurale dedicata, non GLB"
      : "eseguire src/configurator/viewer3d/radiator-coverage.test.ts per la misura",
  },
};

const outIndex = process.argv.indexOf("--json");
const outPath = outIndex > 0 ? process.argv[outIndex + 1] : null;
const outFile = resolve(root, outPath ?? "output/modelli-mancanti.json");
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify(report, null, 2));

console.log("TERMINALI Ecoclima:");
console.log(`  varianti senza modello: ${terminals.length}, famiglie: ${report.terminals.families.join(", ")}`);
console.log("VENTILCONVETTORI:");
for (const row of fanCoilRows) console.log(`  ${row.family} - ${row.products} prodotti (${[...row.reasons].join(", ")})`);
console.log(`SPLIT: ${splitMissing.length ? splitMissing.join(", ") : "nessuna famiglia scoperta"}`);
console.log(`POMPE DI CALORE: ${heatPumpMissing.length} prodotti senza GLB`);
console.log(`STUFE: ${stoveMissing.length} prodotti senza GLB`);
console.log(
  radiatorMeasurement
    ? `RADIATORI: ${radiatorMeasurement.total} prodotti, elemento Blender ${radiatorMeasurement.tiers.glb}, profilo procedurale ${radiatorMeasurement.tiers.profilo}, senza geometria ${radiatorMeasurement.tiers.generico}`
    : `RADIATORI: ${radiatorCatalogs.reduce((sum, c) => sum + c.count, 0)} prodotti, misura nel test radiator-coverage`,
);
console.log(`report: ${outFile}`);
