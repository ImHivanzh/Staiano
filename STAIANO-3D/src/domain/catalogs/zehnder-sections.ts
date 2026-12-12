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
