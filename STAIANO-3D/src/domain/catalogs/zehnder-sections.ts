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
  /** Centro degli attacchi sopra il bordo inferiore, metri (interasse = altezza − 58). */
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
  if (
    Math.abs(item.widthMm - (item.elements * PITCH_MM + base.widthAdditionMm)) > 1e-6 ||
    item.heightMm <= FIXED_END_M * 2 * 1000
  )
    return null;
  return {
    url: base.url,
    referenceMm: REFERENCE_MM,
    connectionAboveBottomM: (variant.heightMm - variant.interaxisMm) / 2000,
  };
}

/** Allunga solo il tratto centrale delle colonne: i collettori restano rigidi. */
export function zehnderSectionVertexY(
  y: number,
  heightMm: number,
  section: Pick<ZehnderSection, "referenceMm">,
) {
  const half = section.referenceMm / 2000;
  const delta = (heightMm - section.referenceMm) / 1000;
  const low = -half + FIXED_END_M;
  const high = half - FIXED_END_M;
  const t = Math.min(1, Math.max(0, (y - low) / (high - low)));
  return y + delta * (t - 0.5);
}
