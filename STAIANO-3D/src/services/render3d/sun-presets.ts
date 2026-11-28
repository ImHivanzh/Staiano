import type { SunSettings } from "@/configurator/viewer3d/sun";

/**
 * Luce del dossier: pomeriggio d'estate alle latitudini italiane. Ombre nette
 * dalle aperture e cielo caldo, senza chiedere all'operatore di orientare la casa.
 * Modulo puro: il PDF lo importa senza trascinare three nel proprio bundle.
 */
export const DOSSIER_SUN: SunSettings = {
  hour: 16.5,
  dayOfYear: 172,
  latitude: 41.9,
  northDeg: 0,
};
