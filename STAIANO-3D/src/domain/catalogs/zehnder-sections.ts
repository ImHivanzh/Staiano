import type { RadiatorVariant } from "./radiator-schema";
import type { Project } from "@/schemas/project";

/**
 * Zehnder Charleston: elemento Blender ripetuto al passo di catalogo.
 * Geometria in scripts/blender/zehnder-charleston.py: colonne ovali fra due collettori
 * continui, 46 mm di passo, profondità 62/100/136/173/210 mm per 2…6 colonne.
 */
const PITCH_MM = 46;
const REFERENCE_MM = 600;
const FIXED_END_M = 0.030;

const CHARLESTON = {
  2: { url: "/models/hvac/zehnder-charleston-2-realistic.glb", depthMm: 62, widthAdditionMm: 21 },
  3: { url: "/models/hvac/zehnder-charleston-3-realistic.glb", depthMm: 100, widthAdditionMm: 26 },
  4: { url: "/models/hvac/zehnder-charleston-4-realistic.glb", depthMm: 136, widthAdditionMm: 26 },
  5: { url: "/models/hvac/zehnder-charleston-5-realistic.glb", depthMm: 173, widthAdditionMm: 26 },
  6: { url: "/models/hvac/zehnder-charleston-6-realistic.glb", depthMm: 210, widthAdditionMm: 26 },
} as const;

export type ZehnderSection = {
  url: string;
  referenceMm: number;
  /** Centro degli attacchi sopra il bordo inferiore, metri (interasse = altezza − 58 con 2 colonne, − 66 con 3–6 colonne). */
  connectionAboveBottomM: number;
};

export function zehnderSectionFor(
  item: Pick<
    Project["radiators"][number],
    "manufacturer" | "elements" | "widthMm" | "heightMm" | "depthMm"
  >,
  variant: RadiatorVariant | null,
): ZehnderSection | null {
  if (
    !variant ||
    variant.manufacturer !== "Zehnder" ||
    item.manufacturer !== "Zehnder" ||
    variant.pitchMm !== PITCH_MM ||
    item.heightMm !== variant.heightMm ||
    item.depthMm !== variant.depthMm
  )
    return null;
  const columns = variant.columns ?? Number(variant.family.match(/^Charleston (\d) colonne$/)?.[1]);
  const base = CHARLESTON[columns as keyof typeof CHARLESTON];
  if (!base || base.depthMm !== item.depthMm) return null;
  const connectionAboveBottomM = (variant.heightMm - variant.interaxisMm) / 2000;
  if (
    Math.abs(item.widthMm - (item.elements * PITCH_MM + base.widthAdditionMm)) > 1e-6 ||
    // Le due zone d'estremità scalate misurano 4 × connectionAboveBottomM.
    item.heightMm <= connectionAboveBottomM * 4000
  )
    return null;
  return {
    url: base.url,
    referenceMm: REFERENCE_MM,
    connectionAboveBottomM,
  };
}

/**
 * Rimappa la quota del riferimento (600 mm, collettori Ø30 a 15 mm dal bordo) all'altezza
 * di catalogo. Le zone d'estremità di 30 mm sono scalate a 2 × connectionAboveBottomM
 * (58 mm con 2 colonne, 66 mm con 3–6): il centro collettore, a metà zona, finisce così
 * all'offset di catalogo dal bordo. Il tratto centrale si allunga fra le due zone.
 */
export function zehnderSectionVertexY(
  y: number,
  heightMm: number,
  section: Pick<ZehnderSection, "referenceMm" | "connectionAboveBottomM">,
) {
  const halfRef = section.referenceMm / 2000;
  const halfTgt = heightMm / 2000;
  const fixedTgt = 2 * section.connectionAboveBottomM;
  const lowRef = -halfRef + FIXED_END_M;
  const highRef = halfRef - FIXED_END_M;
  const lowTgt = -halfTgt + fixedTgt;
  const highTgt = halfTgt - fixedTgt;
  if (y <= lowRef) return -halfTgt + (y + halfRef) * (fixedTgt / FIXED_END_M);
  if (y >= highRef) return halfTgt - (halfRef - y) * (fixedTgt / FIXED_END_M);
  const t = (y - lowRef) / (highRef - lowRef);
  return lowTgt + t * (highTgt - lowTgt);
}

/**
 * Zehnder Nova Easy ZNV/ZNVV: elemento AEC-DATA ripetuto per numero di profili.
 * Geometria derivata da modello AEC-DATA/Zehnder, fonte aec-data.com
 * (consenso elaborazione/ridistribuzione dichiarato dall'operatore il
 * 2026-12-12; termini https://www.aec-data.com/en/licensing-conditions).
 * Generazione: scripts/blender/zehnder-nova.py (cella interna ritagliata dai
 * 3DS ufficiali NV/NVV-180-10: lamella 67 mm a passo 70,9 mm, collettori
 * top/bottom inclusi, staffe a parete escluse perche' solo sui profili
 * estremi). Corpo AEC 45,0/53,1 mm contro ingombri catalogo 47/55 mm:
 * il viewer allinea il fronte alla profondita' di catalogo.
 * ZNVL/ZNVLV (con alette) non hanno elemento: restano allo sketch.
 */
const NOVA_REFERENCE_MM = 1800;
const NOVA_CELL_MM = 70.9;
const NOVA_FIXED_END_M = 0.075;

const NOVA_ELEMENTS = {
  "": { url: "/models/hvac/zehnder-nova-element.glb", depthMm: 47, family: "Nova Easy verticale ZNV" },
  V: { url: "/models/hvac/zehnder-nova-double-element.glb", depthMm: 55, family: "Nova Easy verticale ZNVV" },
} as const;

export type NovaSection = {
  url: string;
  referenceMm: number;
  cellMm: number;
  profiles: number;
};

export function novaSectionFor(
  item: Pick<
    Project["radiators"][number],
    "manufacturer" | "widthMm" | "heightMm" | "depthMm"
  >,
  variant: RadiatorVariant | null,
): NovaSection | null {
  if (
    !variant ||
    variant.manufacturer !== "Zehnder" ||
    item.manufacturer !== "Zehnder" ||
    variant.construction !== "fixed"
  )
    return null;
  const match = variant.code?.match(/^ZNV(V)?-(\d{3})-(\d{3})-/);
  if (!match) return null;
  const element = NOVA_ELEMENTS[(match[1] ?? "") as "" | "V"];
  const profiles = Number(match[3]);
  if (
    Number(match[2]) * 10 !== variant.heightMm ||
    variant.family !== element.family ||
    profiles < 5 ||
    profiles > 8 ||
    (variant.heightMm !== 1800 && variant.heightMm !== 2000) ||
    item.heightMm !== variant.heightMm ||
    item.depthMm !== variant.depthMm ||
    variant.depthMm !== element.depthMm ||
    // pitchMm dei prodotti fissi Nova Easy e' la larghezza totale di catalogo.
    item.widthMm !== variant.pitchMm
  )
    return null;
  return {
    url: element.url,
    referenceMm: NOVA_REFERENCE_MM,
    cellMm: NOVA_CELL_MM,
    profiles,
  };
}

/**
 * Rimappa il riferimento 1800 mm all'altezza di catalogo (1800/2000):
 * zone terminali fisse da 75 mm (collettori e testate) solo traslate alle
 * estremita', tratto centrale delle lamelle allungato.
 */
export function novaSectionVertexY(
  y: number,
  heightMm: number,
  section: Pick<NovaSection, "referenceMm">,
) {
  const halfRef = section.referenceMm / 2000;
  const halfTgt = heightMm / 2000;
  const lowRef = -halfRef + NOVA_FIXED_END_M;
  const highRef = halfRef - NOVA_FIXED_END_M;
  const lowTgt = -halfTgt + NOVA_FIXED_END_M;
  const highTgt = halfTgt - NOVA_FIXED_END_M;
  if (y <= lowRef) return -halfTgt + (y + halfRef);
  if (y >= highRef) return halfTgt - (halfRef - y);
  const t = (y - lowRef) / (highRef - lowRef);
  return lowTgt + t * (highTgt - lowTgt);
}

/**
 * Zehnder Yucca / Yucca Asym: modelli interi AEC-DATA per taglia esatta.
 * Geometria derivata da modello AEC-DATA/Zehnder, fonte aec-data.com
 * (consenso elaborazione/ridistribuzione dichiarato dall'operatore il
 * 2026-12-12; termini https://www.aec-data.com/en/licensing-conditions).
 * Generazione: scripts/blender/zehnder-yucca.py (tubi orizzontali Ø20 a
 * passo 36 mm e collettori verticali Ø30: YS alterna sinistra/destra dai
 * collettori centrali, YA ha i collettori spostati a sinistra; raccordi
 * posteriori esclusi). Corpo AEC 45,0 mm contro ingombro catalogo 47 mm:
 * il viewer allinea il fronte alla profondità di catalogo (retro −2 mm).
 * Le versioni doppie YSD/YAD misurano 60,0 mm contro 64 mm (−4 mm, oltre
 * la tolleranza ±2 mm) e le altre taglie AEC non sono state scaricate in
 * questa wave: restano allo sketch procedurale.
 */
export type YuccaSection = {
  url: string;
};

const YUCCA_WHOLE = {
  "zehnder-ys-180-080-s011-9016": "/models/hvac/zehnder-yucca-ys-180-080.glb",
  "zehnder-ya-170-060-s011-9016": "/models/hvac/zehnder-yucca-ya-170-060.glb",
} as const;

export function yuccaSectionFor(
  item: Pick<
    Project["radiators"][number],
    "manufacturer" | "widthMm" | "heightMm" | "depthMm"
  >,
  variant: RadiatorVariant | null,
): YuccaSection | null {
  if (
    !variant ||
    variant.manufacturer !== "Zehnder" ||
    item.manufacturer !== "Zehnder" ||
    variant.construction !== "fixed"
  )
    return null;
  const url = YUCCA_WHOLE[variant.id as keyof typeof YUCCA_WHOLE];
  if (
    !url ||
    // pitchMm dei prodotti fissi Yucca e' la larghezza totale di catalogo.
    item.widthMm !== variant.pitchMm ||
    item.heightMm !== variant.heightMm ||
    item.depthMm !== variant.depthMm
  )
    return null;
  return { url };
}

/**
 * Zehnder Metropolitan Bar (MEP) / Spa (MET): modelli interi AEC-DATA per
 * taglia esatta. Geometria derivata da modello AEC-DATA/Zehnder, fonte
 * aec-data.com (consenso elaborazione/ridistribuzione dichiarato
 * dall'operatore il 2026-12-12; termini
 * https://www.aec-data.com/en/licensing-conditions).
 * Generazione: scripts/blender/zehnder-metropolitan.py (unico componente
 * corpo 39,0 mm = ingombro di catalogo; staffe e barra accessoria 'kov'
 * escluse). Copertura AEC reale della serie: 26 modelli, solo Bar (14,
 * tutte le taglie di catalogo) e Spa (12 di 13; manca MET-180-075);
 * verticale MEV (12) e orizzontale MEH (16) non hanno modelli AEC.
 * In questa wave sono convertite solo le 2 taglie pilota scaricate: le
 * altre 24 taglie AEC e le 29 senza modello restano allo sketch.
 */
export type MetropolitanSection = {
  url: string;
};

const METROPOLITAN_WHOLE = {
  "zehnder-mep-150-060-s012-9016": "/models/hvac/zehnder-metropolitan-mep-150-060.glb",
  "zehnder-met-150-050-s012-9016": "/models/hvac/zehnder-metropolitan-met-150-050.glb",
} as const;

export function metropolitanSectionFor(
  item: Pick<
    Project["radiators"][number],
    "manufacturer" | "widthMm" | "heightMm" | "depthMm"
  >,
  variant: RadiatorVariant | null,
): MetropolitanSection | null {
  if (
    !variant ||
    variant.manufacturer !== "Zehnder" ||
    item.manufacturer !== "Zehnder" ||
    variant.construction !== "fixed"
  )
    return null;
  const url = METROPOLITAN_WHOLE[variant.id as keyof typeof METROPOLITAN_WHOLE];
  if (
    !url ||
    // pitchMm dei prodotti fissi Metropolitan e' la larghezza totale.
    item.widthMm !== variant.pitchMm ||
    item.heightMm !== variant.heightMm ||
    item.depthMm !== variant.depthMm
  )
    return null;
  return { url };
}
