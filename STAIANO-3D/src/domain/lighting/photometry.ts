/** Apertura di default quando il catalogo non pubblica l'angolo del fascio. */
export const GENERIC_BEAM_DEG = 100;

/**
 * Distribuzione parametrica I(γ) = I0·cos^n γ, con n scelto perché l'intensità
 * scenda a metà a beam/2 (angolo a metà intensità di scheda). Sostituisce il
 * file IES finché il produttore non lo pubblica: la forma del fascio è
 * approssimata, il flusso totale è esatto.
 */
export function cosineExponent(beamDeg: number) {
  const half = (Math.min(170, Math.max(5, beamDeg)) / 2) * (Math.PI / 180);
  return Math.log(0.5) / Math.log(Math.cos(half));
}

/** I0 (cd) tale che l'integrale sull'emisfero inferiore dia esattamente `lumens`: Φ = 2π·I0/(n+1). */
export function peakIntensityCd(lumens: number, beamDeg: number) {
  return (lumens * (cosineExponent(beamDeg) + 1)) / (2 * Math.PI);
}

/** Intensità (cd) a `gammaRad` dall'asse verticale verso il basso; zero oltre l'orizzonte. */
export function intensityCd(lumens: number, beamDeg: number, gammaRad: number) {
  if (gammaRad >= Math.PI / 2) return 0;
  return (
    peakIntensityCd(lumens, beamDeg) *
    Math.cos(gammaRad) ** cosineExponent(beamDeg)
  );
}
