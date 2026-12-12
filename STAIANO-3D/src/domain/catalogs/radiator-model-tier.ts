import { globalSectionFor } from "./global-sections";
import { radiatorSectionFor } from "./radiator-sections";
import type { RadiatorVariant } from "./radiator-schema";
import { tandemSectionFor } from "./tandem-sections";
import {
  metropolitanSectionFor,
  novaSectionFor,
  yuccaSectionFor,
  zehnderSectionFor,
} from "./zehnder-sections";

const ELEMENTS = 10;

/** Elemento rappresentativo: stessa geometria che sceglierebbe l'operatore. */
function itemFor(variant: RadiatorVariant) {
  const fixed = variant.construction === "fixed";
  return {
    manufacturer: variant.manufacturer,
    family: variant.family,
    widthMm: fixed ? variant.pitchMm : ELEMENTS * variant.pitchMm + variant.widthAdditionMm,
    heightMm: variant.heightMm,
    depthMm: variant.depthMm,
    elements: ELEMENTS,
  };
}

/**
 * True se nel viewer la variante è renderizzata da un GLB dedicato
 * (geometria originale del produttore convertita): cascata dei resolver
 * in DeviceMeshes (Ardesia, Global, Tandem, Charleston, Nova, Yucca,
 * Metropolitan). I profili towel procedurali (Federica, Lisa, ...) non
 * hanno GLB: restano false anche se misurati da OBJ ufficiali.
 */
export function hasOriginalModel(variant: RadiatorVariant): boolean {
  const item = itemFor(variant);
  return Boolean(
    radiatorSectionFor(item, variant) ||
      globalSectionFor(item, variant) ||
      tandemSectionFor(item, variant) ||
      zehnderSectionFor(item, variant) ||
      novaSectionFor(item, variant) ||
      yuccaSectionFor(item, variant) ||
      metropolitanSectionFor(item, variant),
  );
}

/**
 * True se almeno una variante del gruppo ha il modello originale.
 * Per Yucca/Metropolitan (gate whitelist per singola taglia) il pallino
 * segnala che il modello originale esiste per alcune taglie della famiglia.
 */
export function radiatorFamilyHasOriginalModel(
  products: RadiatorVariant[],
): boolean {
  return products.some(hasOriginalModel);
}
