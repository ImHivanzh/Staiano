import type { RadiatorVariant } from "./radiator-schema";
import type { Project } from "@/schemas/project";

/**
 * Reference heights and fixed end zones of scripts/blender/global-radiators.py.
 * heightsMm/connectionMm dai cataloghi Global generati (VIP: interasse+90;
 * OSCAR/OSCAR TONDO: interasse+46); il test di copertura guarda da deriva.
 */
type GlobalSectionDef = {
  url: string;
  referenceMm: number;
  heightsMm: readonly number[];
  connectionMm: number;
};

const GLOBAL_SECTIONS: Record<
  "VIP" | "OSCAR" | "OSCAR TONDO",
  GlobalSectionDef
> = {
  VIP: {
    url: "/models/hvac/global-vip-section.glb",
    referenceMm: 690,
    heightsMm: [440, 590, 690, 790, 890],
    connectionMm: 90,
  },
  OSCAR: {
    url: "/models/hvac/global-oscar-section.glb",
    referenceMm: 1246,
    heightsMm: [946, 1046, 1246, 1446, 1646, 1846, 2046],
    connectionMm: 46,
  },
  "OSCAR TONDO": {
    url: "/models/hvac/global-oscar-tondo-section.glb",
    referenceMm: 1246,
    heightsMm: [946, 1046, 1246, 1446, 1646, 1846, 2046],
    connectionMm: 46,
  },
} as const;
const BOTTOM_FIXED_M = 0.055;
const TOP_FIXED_M = 0.085;
const PITCH_MM = 80;
const DEPTH_MM = 95;

export type GlobalSection = {
  url: string;
  referenceMm: number;
  /** Centre of the side connections above the bottom edge, metres. */
  connectionAboveBottomM: number;
};

/**
 * Oscar/VIP di catalogo -> elemento fuso GLB ripetuto a passo 80 mm (qualsiasi
 * numero di elementi); lo sketch resta solo per misure fuori catalogo.
 * La famiglia viene da item.family, così un progetto storico la cui variante
 * non si risolve più (productId/catalogVersion vecchi) non ricade sullo sketch.
 */
export function globalSectionFor(
  item: Pick<
    Project["radiators"][number],
    "manufacturer" | "family" | "elements" | "widthMm" | "heightMm" | "depthMm"
  >,
  variant: RadiatorVariant | null,
): GlobalSection | null {
  if (item.manufacturer !== "Global") return null;
  const family =
    item.family in GLOBAL_SECTIONS ? item.family : variant?.family;
  if (!family || !(family in GLOBAL_SECTIONS)) return null;
  if (
    variant &&
    (variant.manufacturer !== "Global" ||
      variant.family !== family ||
      variant.pitchMm !== PITCH_MM ||
      variant.depthMm !== DEPTH_MM)
  )
    return null;
  const base = GLOBAL_SECTIONS[family as keyof typeof GLOBAL_SECTIONS];
  if (
    item.depthMm !== DEPTH_MM ||
    !Number.isInteger(item.elements) ||
    item.elements < 1 ||
    item.widthMm !== item.elements * PITCH_MM ||
    !base.heightsMm.includes(item.heightMm)
  )
    return null;
  return {
    url: base.url,
    referenceMm: base.referenceMm,
    connectionAboveBottomM: base.connectionMm / 2000,
  };
}

/** Stretches only the plain middle of the front panel; both cast ends keep their shape. */
export function globalSectionVertexY(
  y: number,
  heightMm: number,
  section: Pick<GlobalSection, "referenceMm">,
) {
  const half = section.referenceMm / 2000,
    delta = (heightMm - section.referenceMm) / 1000,
    low = -half + BOTTOM_FIXED_M,
    high = half - TOP_FIXED_M,
    t = Math.min(1, Math.max(0, (y - low) / (high - low)));
  return y + delta * (t - 0.5);
}
