import type { RadiatorVariant } from "./radiator-schema";
import type { Project } from "@/schemas/project";

/**
 * Elementi Blender di scripts/blender/cordivari-tandem.py, cordivari-rosy.py e cordivari-living.py:
 * altezza di riferimento e teste fisse. Un elemento per famiglia, ripetuto al passo di catalogo.
 */
export const TANDEM_SECTIONS = {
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
  // scripts/blender/cordivari-living.py: collettori orizzontali, lame tra le due testate.
  "Alice 18 verticale": {
    url: "/models/hvac/cordivari-alice18-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: false,
  },
  "Alice 18 orizzontale": {
    url: "/models/hvac/cordivari-alice18-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: true,
  },
  "Alice 18 Tandem verticale": {
    url: "/models/hvac/cordivari-alice18-tandem-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: false,
  },
  "Alice 18 Tandem orizzontale": {
    url: "/models/hvac/cordivari-alice18-tandem-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: true,
  },
  "Alice 22 verticale": {
    url: "/models/hvac/cordivari-alice22-element.glb",
    pitchMm: 30,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: false,
  },
  "Alice 22 orizzontale": {
    url: "/models/hvac/cordivari-alice22-element.glb",
    pitchMm: 30,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: true,
  },
  "Alice 22 Tandem verticale": {
    url: "/models/hvac/cordivari-alice22-tandem-element.glb",
    pitchMm: 30,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: false,
  },
  "Alice 22 Tandem orizzontale": {
    url: "/models/hvac/cordivari-alice22-tandem-element.glb",
    pitchMm: 30,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: true,
  },
  "Alice 25 verticale": {
    url: "/models/hvac/cordivari-alice25-element.glb",
    pitchMm: 37,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: false,
  },
  "Alice 25 orizzontale": {
    url: "/models/hvac/cordivari-alice25-element.glb",
    pitchMm: 37,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: true,
    heightAdditionMm: -9,
  },
  "Alice 25 Tandem verticale": {
    url: "/models/hvac/cordivari-alice25-tandem-element.glb",
    pitchMm: 37,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: false,
  },
  "Alice 25 Tandem orizzontale": {
    url: "/models/hvac/cordivari-alice25-tandem-element.glb",
    pitchMm: 37,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: true,
    heightAdditionMm: -9,
  },
  "Doriana verticale": {
    url: "/models/hvac/cordivari-doriana-element.glb",
    pitchMm: 36,
    referenceMm: 1800,
    fixedEndMm: 48,
    horizontal: false,
  },
  "Doriana orizzontale": {
    url: "/models/hvac/cordivari-doriana-element.glb",
    pitchMm: 36,
    referenceMm: 1800,
    fixedEndMm: 48,
    horizontal: true,
    heightAdditionMm: 9,
  },
  // Giada 18: elemento ritagliato dall'OBJ ufficiale 250×1800 (tmp/preview/official3d/giada18/):
  // corpi tondi Ø18 a passo 25, collettori orizzontali Ø30 con centro a 15 mm dagli estremi
  // (fixedEnd 32 come Alice 18, stesso collettore), profondità corpo 47 mm (Alice 18: 55).
  "Giada 18 inox lucido verticale": {
    url: "/models/hvac/cordivari-giada18-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: false,
  },
  "Giada 18 inox lucido orizzontale": {
    url: "/models/hvac/cordivari-giada18-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: true,
  },
  "Giada 18 inox satinato verticale": {
    url: "/models/hvac/cordivari-giada18-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: false,
  },
  "Giada 18 inox satinato orizzontale": {
    url: "/models/hvac/cordivari-giada18-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: true,
  },
  "Karin VX verticale": {
    url: "/models/hvac/cordivari-karin-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: false,
  },
  "Karin VX orizzontale": {
    url: "/models/hvac/cordivari-karin-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: true,
  },
  "Karin VX Tandem verticale": {
    url: "/models/hvac/cordivari-karin-tandem-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: false,
  },
  "Karin VX Tandem orizzontale": {
    url: "/models/hvac/cordivari-karin-tandem-element.glb",
    pitchMm: 25,
    referenceMm: 1800,
    fixedEndMm: 32,
    horizontal: true,
  },
  "Keira verticale": {
    url: "/models/hvac/cordivari-keira-element.glb",
    pitchMm: 30,
    referenceMm: 1800,
    fixedEndMm: 40,
    horizontal: false,
  },
  "Keira Tandem verticale": {
    url: "/models/hvac/cordivari-keira-tandem-element.glb",
    pitchMm: 30,
    referenceMm: 1800,
    fixedEndMm: 40,
    horizontal: false,
  },
  "Tamara verticale": {
    url: "/models/hvac/cordivari-tamara-element.glb",
    pitchMm: 60,
    referenceMm: 1800,
    fixedEndMm: 34,
    horizontal: false,
  },
  "Tamara orizzontale": {
    url: "/models/hvac/cordivari-tamara-element.glb",
    pitchMm: 60,
    referenceMm: 1800,
    fixedEndMm: 34,
    horizontal: true,
  },
  "Rosy 70 verticale": {
    url: "/models/hvac/cordivari-rosy70-element.glb",
    pitchMm: 76,
    referenceMm: 1800,
    fixedEndMm: 46,
    horizontal: false,
  },
  "Rosy 70 orizzontale": {
    url: "/models/hvac/cordivari-rosy70-element.glb",
    pitchMm: 76,
    referenceMm: 1800,
    fixedEndMm: 46,
    horizontal: true,
  },
  "Rosy 70 Tandem verticale": {
    url: "/models/hvac/cordivari-rosy70-tandem-element.glb",
    pitchMm: 76,
    referenceMm: 1800,
    fixedEndMm: 46,
    horizontal: false,
  },
  "Rosy 70 Tandem orizzontale": {
    url: "/models/hvac/cordivari-rosy70-tandem-element.glb",
    pitchMm: 76,
    referenceMm: 1800,
    fixedEndMm: 46,
    horizontal: true,
  },
  "Rosy Max verticale": {
    url: "/models/hvac/cordivari-rosy-max-element.glb",
    pitchMm: 56,
    referenceMm: 1800,
    fixedEndMm: 41,
    horizontal: false,
  },
} as const;

export type TandemSection = {
  url: string;
  pitchMm: number;
  referenceMm: number;
  fixedEndMm: number;
  /** Tubi orizzontali: l'elemento è ruotato di 90° e ripetuto in altezza. */
  horizontal: boolean;
  /** Orizzontale: quota fissa dell'altezza (es. Alice 25: n × 37 − 9). */
  heightAdditionMm?: number;
  /** Dimensione lungo l'asse di ripetizione: larghezza (verticale) o altezza (orizzontale). */
  stackMm: number;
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
    // Orizzontale: l'altezza è n × passo + quota fissa (es. Alice 25: n × 37 − 9).
    const count =
      (item.heightMm -
        ("heightAdditionMm" in base ? base.heightAdditionMm : 0)) /
      base.pitchMm;
    if (
      variant.construction !== "fixed" ||
      item.widthMm !== variant.pitchMm ||
      !Number.isInteger(count) ||
      item.widthMm <= base.fixedEndMm * 2
    )
      return null;
    return {
      ...base,
      count,
      stackMm: item.heightMm,
      lengthMm: item.widthMm,
    };
  }
  if (
    variant.pitchMm !== base.pitchMm ||
    Math.abs(
      item.widthMm -
        (item.elements * variant.pitchMm + variant.widthAdditionMm),
    ) > 1e-6 ||
    item.heightMm <= base.fixedEndMm * 2
  )
    return null;
  return {
    ...base,
    count: item.elements,
    stackMm: item.widthMm,
    lengthMm: item.heightMm,
  };
}

/**
 * Scala uniforme sull'asse di ripetizione per far combaciare l'ingombro di catalogo.
 * Si scalano insieme passo e larghezza dell'elemento: il collettore resta continuo, senza
 * vuoti o sovrapposizioni. Il passo interno si scosta della stessa percentuale.
 * shortcut: scostamento massimo ~5,3% (Arianna Tandem con 6 elementi); le quote di posa
 * restano quelle dei campi di catalogo.
 */
export function tandemStackFactor(
  section: Pick<TandemSection, "count" | "pitchMm" | "stackMm">,
) {
  const span = section.count * section.pitchMm - 0.4;
  return span > 0 ? section.stackMm / span : 1;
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
