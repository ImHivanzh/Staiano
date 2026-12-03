/** Sole calcolato da ora locale e giorno dell'anno: modulo puro, nessuna dipendenza. */
export type SunSettings = {
  /** Ora solare locale, 0-24. */
  hour: number;
  /** Giorno dell'anno, 1-365. */
  dayOfYear: number;
  /** Latitudine in gradi, -66..66. */
  latitude: number;
  /** Rotazione del nord geografico rispetto all'asse -Z della pianta, in gradi orari. */
  northDeg: number;
};

export const DEFAULT_SUN_SETTINGS: SunSettings = {
  hour: 12,
  dayOfYear: 172,
  latitude: 41.9,
  northDeg: 0,
};

export const SEASONS = [
  { id: "primavera", label: "Primavera", dayOfYear: 80 },
  { id: "estate", label: "Estate", dayOfYear: 172 },
  { id: "autunno", label: "Autunno", dayOfYear: 265 },
  { id: "inverno", label: "Inverno", dayOfYear: 355 },
] as const;

const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
/** Sotto i 2° la luce raderebbe il piano: la direzione si alza, l'elevazione riportata resta vera. */
const MIN_LIGHT_ELEVATION = 2;

const SUNSET_LIGHT = "#ff9d5c";
const DAY_LIGHT = "#fff2dc";
const SUNSET_SKY = { horizon: "#f2c39c", zenith: "#7d9fc4", glow: "#ffb27a" };
const DAY_SKY = { horizon: "#dde6ea", zenith: "#a9c6e2", glow: "#fff1d2" };

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function mixHex(from: string, to: string, t: number): string {
  const a = parseInt(from.slice(1), 16);
  const b = parseInt(to.slice(1), 16);
  const channel = (shift: number) =>
    Math.round(
      ((a >> shift) & 255) + (((b >> shift) & 255) - ((a >> shift) & 255)) * t,
    );
  return `#${((channel(16) << 16) | (channel(8) << 8) | channel(0)).toString(16).padStart(6, "0")}`;
}

function validate(s: SunSettings): void {
  if (!(s.hour >= 0 && s.hour <= 24)) throw new Error("Ora non valida: 0-24");
  if (!(s.dayOfYear >= 1 && s.dayOfYear <= 365))
    throw new Error("Giorno dell'anno non valido: 1-365");
  if (!(s.latitude >= -66 && s.latitude <= 66))
    throw new Error("Latitudine non valida: -66..66");
  if (!(s.northDeg >= 0 && s.northDeg <= 360))
    throw new Error("Rotazione del nord non valida: 0-360");
}

/** Azimuth 0 = nord, 90 = est, 180 = sud; la direzione segue la convenzione scena nord = -Z, est = +X. */
export function solarPosition(s: SunSettings): {
  elevationDeg: number;
  azimuthDeg: number;
  direction: [number, number, number];
} {
  validate(s);
  const declination =
    23.44 * Math.sin((2 * Math.PI * (284 + s.dayOfYear)) / 365) * DEG;
  const hourAngle = 15 * (s.hour - 12) * DEG;
  const latitude = s.latitude * DEG;
  const sinElevation =
    Math.sin(latitude) * Math.sin(declination) +
    Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  const elevation = Math.asin(Math.min(1, Math.max(-1, sinElevation)));
  const azimuth = Math.atan2(
    -Math.cos(declination) * Math.sin(hourAngle),
    Math.sin(declination) * Math.cos(latitude) -
      Math.cos(declination) * Math.sin(latitude) * Math.cos(hourAngle),
  );
  const sceneAzimuth = azimuth + s.northDeg * DEG;
  const lightElevation = Math.max(elevation, MIN_LIGHT_ELEVATION * DEG);
  const horizontal = Math.cos(lightElevation);
  // Unitaria per costruzione: sin²/cos² su un unico angolo.
  const direction: [number, number, number] = [
    Math.sin(sceneAzimuth) * horizontal,
    Math.sin(lightElevation),
    -Math.cos(sceneAzimuth) * horizontal,
  ];
  return {
    elevationDeg: elevation * RAD,
    azimuthDeg: (((azimuth * RAD) % 360) + 360) % 360,
    direction,
  };
}

function lightFromElevation(elevationDeg: number) {
  return {
    color: mixHex(SUNSET_LIGHT, DAY_LIGHT, clamp01(elevationDeg / 40)),
    intensity: 1 + 2.2 * clamp01(elevationDeg / 45),
  };
}

/** Luce del sole: più bassa è l'elevazione, più calda e debole. */
export function sunLight(s: SunSettings): {
  color: string;
  intensity: number;
  elevationDeg: number;
} {
  const { elevationDeg } = solarPosition(s);
  return { ...lightFromElevation(elevationDeg), elevationDeg };
}

/** Elevazione della luce da fotografia: ombre lunghe, soggetto ancora leggibile. */
export const PHOTO_ELEVATION_DEG = 18;

/**
 * Luce da fotografia: **stesso azimuth del progetto** — il lato della casa che
 * prende luce non cambia — con l'elevazione abbassata, così le ombre si
 * allungano e il modello acquista peso. Un sole a mezzogiorno, per come cade,
 * non racconta niente.
 */
export function photoSunLight(
  settings: SunSettings,
  elevationDeg = PHOTO_ELEVATION_DEG,
): {
  direction: [number, number, number];
  elevationDeg: number;
  color: string;
  intensity: number;
} {
  const base = solarPosition(settings);
  // Sole già basso o sotto l'orizzonte: non si inventa niente.
  const elevation =
    base.elevationDeg > 3
      ? Math.min(base.elevationDeg, elevationDeg)
      : base.elevationDeg;
  const sceneAzimuth = (base.azimuthDeg + settings.northDeg) * DEG;
  const elevationRad = Math.max(elevation, MIN_LIGHT_ELEVATION) * DEG;
  const horizontal = Math.cos(elevationRad);
  return {
    direction: [
      Math.sin(sceneAzimuth) * horizontal,
      Math.sin(elevationRad),
      -Math.cos(sceneAzimuth) * horizontal,
    ],
    elevationDeg: elevation,
    ...lightFromElevation(elevation),
  };
}

/** Colori del cielo: tramonto sotto i 25°, giorno pieno sopra. */
export function skyColors(elevationDeg: number): {
  horizon: string;
  zenith: string;
  glow: string;
} {
  const t = clamp01(elevationDeg / 25);
  return {
    horizon: mixHex(SUNSET_SKY.horizon, DAY_SKY.horizon, t),
    zenith: mixHex(SUNSET_SKY.zenith, DAY_SKY.zenith, t),
    glow: mixHex(SUNSET_SKY.glow, DAY_SKY.glow, t),
  };
}

/** Ora leggibile per il cursore, arrotondata al quarto d'ora. */
export function clockLabel(hour: number): string {
  const total = Math.round((((hour % 24) + 24) % 24) * 60);
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Elevazione per l'interfaccia: null invece di un errore che spegnerebbe la scena. */
export function sunElevation(settings: SunSettings | null): number | null {
  if (!settings) return null;
  try {
    return solarPosition(settings).elevationDeg;
  } catch {
    return null;
  }
}

/** Didascalia pronta: la luce resta accesa anche sotto l'orizzonte, la frase non mente. */
export function sunCaption(settings: SunSettings | null): string | null {
  const elevation = sunElevation(settings);
  if (elevation === null) return null;
  return elevation > 0
    ? `Sole ${Math.round(elevation)}° sopra l'orizzonte`
    : "Sole sotto l'orizzonte";
}
