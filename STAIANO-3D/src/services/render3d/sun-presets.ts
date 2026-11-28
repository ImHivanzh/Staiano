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
  // Nord ruotato: il sole pomeridiano arriva da sud-est e illumina le facciate
  // che la camera del dossier vede, con l'ombra che cade dietro la casa.
  northDeg: 210,
};
