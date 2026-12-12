/**
 * Profili Cordivari degli scaldasalviette, dalle schede tecniche 2025/2026.
 * Collettori e barre sono dati di scheda; il passo delle barre non è pubblicato e resta
 * illustrativo (shortcut: pitchMm scelto per profilo, da rivedere se arriva un disegno quotato).
 */
export type TowelProfile = {
  collector: {
    shape: "round" | "ellipse" | "box";
    /** Larghezza frontale, mm. */
    widthMm: number;
    /** Profondità, mm. */
    depthMm: number;
  };
  bar: {
    shape: "round" | "box";
    /** Altezza frontale, mm. */
    heightMm: number;
    /** Profondità, mm. */
    depthMm: number;
  };
  /** Due file di barre in profondità. */
  double: boolean;
  /** Fasce di barre (1 = continuo). */
  bands: number;
  /** Passo illustrativo, mm. */
  pitchMm: number;
  /** Coppia di collettori ravvicinati su un lato (es. Federica SX misurata da OBJ). */
  collectorPair?: {
    /** Interasse tra i due centri, mm. */
    interaxisMm: number;
    /** Distanza dal bordo del lato coppia al centro del primo collettore, mm. */
    firstCenterMm: number;
    /** Lato del prodotto dove sta la coppia, visto da davanti. */
    side: "left" | "right";
  };
  /** Tubi orizzontali a gruppi dal basso, davanti ai collettori (misurati da OBJ). */
  tubeGroups?: {
    /** Tubi per gruppo. */
    groupSize: number;
    /** Passo tra tubi dello stesso gruppo, mm. */
    intraPitchMm: number;
    /** Modulo tra gruppi, mm. */
    groupModuleMm: number;
    /** Centro del primo tubo dal bordo inferiore, mm. */
    firstCenterMm: number;
    /** Scostamento del centro dei tubi da quello dei collettori, mm (davanti se positivo). */
    frontOffsetMm: number;
  };
};

const round = (diameterMm: number) => ({
  shape: "round" as const,
  widthMm: diameterMm,
  depthMm: diameterMm,
});
const ellipse = (widthMm: number, depthMm: number) => ({
  shape: "ellipse" as const,
  widthMm,
  depthMm,
});
const box = (widthMm: number, depthMm: number) => ({
  shape: "box" as const,
  widthMm,
  depthMm,
});
const roundBar = (heightMm: number) => ({
  shape: "round" as const,
  heightMm,
  depthMm: heightMm,
});
const flatBar = (heightMm: number, depthMm: number) => ({
  shape: "box" as const,
  heightMm,
  depthMm,
});
const profile = (
  collector: TowelProfile["collector"],
  bar: TowelProfile["bar"],
  pitchMm: number,
  options: {
    double?: boolean;
    bands?: number;
    collectorPair?: TowelProfile["collectorPair"];
    tubeGroups?: TowelProfile["tubeGroups"];
  } = {},
): TowelProfile => ({
  collector,
  bar,
  double: options.double ?? false,
  bands: options.bands ?? 1,
  pitchMm,
  ...(options.collectorPair ? { collectorPair: options.collectorPair } : {}),
  ...(options.tubeGroups ? { tubeGroups: options.tubeGroups } : {}),
});

export const TOWEL_PROFILES: Record<string, TowelProfile> = {
  // Schede Comfort.
  "Alessandra CL 50": profile(round(30), flatBar(50, 10), 65),
  "Alessandra CL 70": profile(round(38), flatBar(70, 11), 85),
  "Alessandra inox lucido": profile(round(30), flatBar(30, 10), 55),
  "Alessandra inox satinato": profile(round(30), flatBar(30, 10), 55),
  Belen: profile(ellipse(30, 40), roundBar(25), 55),
  Claudia: profile(ellipse(30, 40), roundBar(25), 55),
  "Elen 18 inox lucido": profile(round(30), roundBar(18), 55),
  "Elen 18 inox satinato": profile(round(30), roundBar(18), 55),
  "Elen 18 Wide inox lucido": profile(round(30), roundBar(18), 55),
  "Elen 22 inox lucido": profile(round(30), roundBar(22), 55),
  "Elen 22 inox satinato": profile(round(30), roundBar(22), 55),
  Fabiana: profile(round(38), roundBar(38), 70),
  // Misurato dagli OBJ ufficiali Cordivari (federica_500_1214/1550_rev00): coppia SX
  // con centri a 19/69 mm dal bordo sinistro, tubi a gruppi di 4 (passo 56, modulo 336)
  // davanti ai collettori, tangenti (centri sfalsati di 38 mm in profondità).
  Federica: profile(round(38), roundBar(38), 70, {
    collectorPair: { interaxisMm: 50, firstCenterMm: 19, side: "left" },
    tubeGroups: {
      groupSize: 4,
      intraPitchMm: 56,
      groupModuleMm: 336,
      firstCenterMm: 19,
      frontOffsetMm: 38,
    },
  }),
  "Gloria 22 cromato": profile(round(30), roundBar(22), 55),
  "Gloria 22 Plus": profile(round(30), roundBar(22), 55, {
    double: true,
    bands: 5,
  }),
  "Katia VXn Plus": profile(round(30), flatBar(20, 15), 55, { double: true }),
  "Laura CL 22": profile(round(30), roundBar(22), 55),
  "Laura inox lucido": profile(round(30), roundBar(25), 55),
  "Laura inox satinato": profile(round(30), roundBar(25), 55),
  "Laura ottone": profile(round(30), roundBar(25), 55),
  "Laura rame antico": profile(round(30), roundBar(25), 55),
  "Leila inox lucido": profile(round(30), roundBar(18), 55),
  "Lisa 22": profile(ellipse(30, 40), roundBar(22), 55),
  "Lisa 22 Curvo": profile(ellipse(30, 40), roundBar(22), 55),
  "Lisa 22 cromato": profile(ellipse(30, 40), roundBar(22), 55),
  "Lisa 25": profile(ellipse(30, 40), roundBar(25), 55),
  "Lisa 25 Curvo": profile(ellipse(30, 40), roundBar(25), 55),
  "Lisa 25 cromato": profile(ellipse(30, 40), roundBar(25), 55),
  "Lucy 18 Plus": profile(round(30), roundBar(18), 55, {
    double: true,
    bands: 5,
  }),
  "Lucy 25 Plus": profile(round(30), roundBar(25), 55, {
    double: true,
    bands: 5,
  }),
  Roberta: profile(ellipse(30, 40), roundBar(22), 55),
  "Sandy inox lucido": profile(round(38), roundBar(25), 55),
  // Catalogo Range 2025.
  "Claudia Elite": profile(ellipse(30, 40), roundBar(25), 55),
  "Claudia centrale 50 mm": profile(ellipse(30, 40), roundBar(25), 55),
  "Claudia Square": profile(ellipse(30, 40), roundBar(25), 55),
  "Claudia Square centrale 50 mm": profile(ellipse(30, 40), roundBar(25), 55),
  "Claudia Wide": profile(ellipse(30, 40), roundBar(25), 55),
  Anna: profile(box(30, 30), flatBar(20, 15), 55, { bands: 5 }),
  "Anna centrale 50 mm": profile(box(30, 30), flatBar(20, 15), 55, {
    bands: 5,
  }),
  "Naike Square": profile(box(30, 30), flatBar(20, 15), 55, { bands: 5 }),
  "Naike Square centrale 50 mm": profile(box(30, 30), flatBar(20, 15), 55, {
    bands: 5,
  }),
  "Naike ST": profile(round(30), roundBar(18), 55, { bands: 5 }),
  "Naike ST centrale 50 mm": profile(round(30), roundBar(18), 55, {
    bands: 5,
  }),
  "Lucy 18": profile(round(30), roundBar(18), 55, {
    double: true,
    bands: 5,
  }),
  "Lucy 18 centrale 50 mm": profile(round(30), roundBar(18), 55, {
    double: true,
    bands: 5,
  }),
  "Lucy 18 Wide": profile(round(30), roundBar(25), 55, { bands: 5 }),
  "Lucy 25": profile(round(30), roundBar(25), 55, {
    double: true,
    bands: 5,
  }),
  "Lucy 25 centrale 50 mm": profile(round(30), roundBar(25), 55, {
    double: true,
    bands: 5,
  }),
  "Gloria 18": profile(round(30), roundBar(22), 55, { bands: 5 }),
  "Gloria 18 centrale 50 mm": profile(round(30), roundBar(22), 55, {
    bands: 5,
  }),
  "Gloria 22": profile(round(30), roundBar(22), 55, {
    double: true,
    bands: 5,
  }),
  "Gloria 22 centrale 50 mm": profile(round(30), roundBar(22), 55, {
    double: true,
    bands: 5,
  }),
  "Gloria 22 Wide": profile(round(30), flatBar(50, 10), 65, { bands: 5 }),
  Dory: profile(round(38), flatBar(50, 10), 65),
  "Dory centrale 50 mm": profile(round(38), flatBar(50, 10), 65),
  Daria: profile(round(30), flatBar(20, 15), 55),
  "Daria centrale 50 mm": profile(round(30), flatBar(20, 15), 55),
  "Katia VXn": profile(round(30), flatBar(20, 15), 55, { double: true }),
  "Katia VXn centrale 50 mm": profile(round(30), flatBar(20, 15), 55, {
    double: true,
  }),
  "Katia VX Wide": profile(round(38), flatBar(50, 10), 65),
  Samira: profile(round(30), flatBar(50, 25), 65, { bands: 3 }),
  "Samira centrale 50 mm": profile(round(30), flatBar(50, 25), 65, {
    bands: 3,
  }),
  "Samira Wide": profile(round(38), roundBar(38), 70),
};
