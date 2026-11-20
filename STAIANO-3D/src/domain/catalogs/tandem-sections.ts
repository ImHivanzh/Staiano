import type { RadiatorVariant } from "./radiator-schema";
import type { Project } from "@/schemas/project";

/** Elementi Blender di scripts/blender/cordivari-tandem.py: altezza di riferimento e teste fisse. */
const TANDEM_SECTIONS = {
  "Tamara Tandem verticale": {
    url: "/models/hvac/cordivari-tamara-tandem-element.glb",
    pitchMm: 60,
    referenceMm: 1800,
    fixedEndMm: 22,
    horizontal: false,
  },
  "Tamara Tandem orizzontale": {
    url: "/models/hvac/cordivari-tamara-tandem-element.glb",
    pitchMm: 60,
    referenceMm: 1800,
    fixedEndMm: 22,
    horizontal: true,
  },
  "Arianna Tandem": {
    url: "/models/hvac/cordivari-arianna-tandem-element.glb",
    pitchMm: 56,
    referenceMm: 1830,
    fixedEndMm: 30,
    horizontal: false,
  },
  // scripts/blender/cordivari-rosy.py: lame 50×10 a passo 56, collettori Ø38 a 29 mm dagli estremi.
  "Rosy verticale": {
    url: "/models/hvac/cordivari-rosy-element.glb",
    pitchMm: 56,
    referenceMm: 1800,
    fixedEndMm: 50,
    horizontal: false,
  },
  "Rosy orizzontale": {
    url: "/models/hvac/cordivari-rosy-element.glb",
    pitchMm: 56,
    referenceMm: 1800,
    fixedEndMm: 50,
    horizontal: true,
  },
  "Rosy Tandem verticale": {
    url: "/models/hvac/cordivari-rosy-tandem-element.glb",
    pitchMm: 56,
    referenceMm: 1800,
    fixedEndMm: 50,
    horizontal: false,
  },
  "Rosy Tandem orizzontale": {
    url: "/models/hvac/cordivari-rosy-tandem-element.glb",
    pitchMm: 56,
    referenceMm: 1800,
    fixedEndMm: 50,
    horizontal: true,
  },
} as const;

export type TandemSection = {
  url: string;
  pitchMm: number;
  referenceMm: number;
  fixedEndMm: number;
  /** Tubi orizzontali: l'elemento è ruotato di 90° e ripetuto in altezza. */
  horizontal: boolean;
  /** Numero di elementi da ripetere. */
  count: number;
  /** Lunghezza dei tubi, mm: altezza (verticale) o larghezza (orizzontale). */
  lengthMm: number;
};

/** Solo i modelli di catalogo con quote esatte usano l'elemento Blender; gli altri restano a schizzo. */
export function tandemSectionFor(
  item: Pick<
    Project["radiators"][number],
    "manufacturer" | "elements" | "widthMm" | "heightMm" | "depthMm"
  >,
  variant: RadiatorVariant | null,
): TandemSection | null {
  if (
    !variant ||
    variant.manufacturer !== "Cordivari" ||
    item.manufacturer !== "Cordivari" ||
    !(variant.family in TANDEM_SECTIONS) ||
    item.heightMm !== variant.heightMm ||
    item.depthMm !== variant.depthMm
  )
    return null;
  const base = TANDEM_SECTIONS[variant.family as keyof typeof TANDEM_SECTIONS];
  if (base.horizontal) {
    const count = item.heightMm / base.pitchMm;
    if (
      variant.construction !== "fixed" ||
      item.widthMm !== variant.pitchMm ||
      !Number.isInteger(count) ||
      item.widthMm <= base.fixedEndMm * 2
    )
      return null;
    return { ...base, count, lengthMm: item.widthMm };
  }
  if (
    variant.pitchMm !== base.pitchMm ||
    Math.abs(
      item.widthMm - (item.elements * variant.pitchMm + variant.widthAdditionMm),
    ) > 1e-6 ||
    item.heightMm <= base.fixedEndMm * 2
  )
    return null;
  return { ...base, count: item.elements, lengthMm: item.heightMm };
}

/** Allunga solo la parte centrale dei tubi; le teste e ogni coordinata X/Z restano uguali. */
export function tandemSectionVertexY(
  y: number,
  lengthMm: number,
  section: Pick<TandemSection, "referenceMm" | "fixedEndMm">,
) {
  const half = section.referenceMm / 2000,
    fixed = section.fixedEndMm / 1000,
    delta = (lengthMm - section.referenceMm) / 1000;
  return Math.abs(y) >= half - fixed
    ? y + (Math.sign(y) * delta) / 2
    : y * (1 + delta / (2 * (half - fixed)));
}
