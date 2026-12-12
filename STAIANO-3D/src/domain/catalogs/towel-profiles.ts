/**
 * Profili Cordivari degli scaldasalviette, dalle schede tecniche 2025/2026.
 * Collettori e barre sono dati di scheda. Il passo illustrativo vale solo per i profili
 * senza layout: quelli con layout sono misurati dagli OBJ ufficiali Cordivari, e le formule
 * alle altezze non misurate da OBJ restano estrapolazioni (shortcut: pitchMm scelto per
 * profilo, da rivedere se arriva un disegno quotato).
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
  /**
   * Griglia slot misurata dagli OBJ ufficiali Cordivari: passo costante, primo centro
   * a firstCenterMm dal basso (assente = slot centrati, conteggio round(H/pitch)) e
   * gap a fasce come slot omessi. frontOffsetMm sposta il centro barre rispetto ai
   * collettori (in doppia fila: ±offset).
   */
  layout?: {
    pitchMm: number;
    firstCenterMm?: number;
    frontOffsetMm?: number;
    gaps?: {
      /** Slot omessi per gap. */
      slots: number;
      /** Estremità da cui parte la progressione dei gap. Default "bottom". */
      anchor?: "bottom" | "top";
      /** Indice del primo slot omesso contando dall'ancora. Default: periodo-slots. */
      firstSlot?: number;
      /** Passo costante tra inizi gap, in slot. */
      periodSlots?: number;
      /** Variazione del passo a ogni gap, in slot. */
      periodDeltaSlots?: number;
      /** Passo minimo tra gap, in slot. */
      periodMinSlots?: number;
      /** Numero di fasce: periodo = floor(slotCount/bands) + periodAdjustSlots. */
      bands?: number;
      /** Fasce = round(H/bandModuleMm) quando bands è assente. */
      bandModuleMm?: number;
      periodAdjustSlots?: number;
      /** Singolo gap centrato a questa frazione dell'altezza in slot (prodotti Wide). */
      atFraction?: number;
      /** Gruppo estremo lontano dall'ancora minimo: l'ultimo gap viene spostato verso l'ancora. */
      minFarBars?: number;
    };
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
    layout?: TowelProfile["layout"];
  } = {},
): TowelProfile => ({
  collector,
  bar,
  double: options.double ?? false,
  bands: options.bands ?? 1,
  pitchMm,
  ...(options.collectorPair ? { collectorPair: options.collectorPair } : {}),
  ...(options.tubeGroups ? { tubeGroups: options.tubeGroups } : {}),
  ...(options.layout ? { layout: options.layout } : {}),
});

// Griglie misurate dagli OBJ ufficiali Cordivari (tmp/preview/official3d/misure-cordivari-wave2.json).
const elenLayout: TowelProfile["layout"] = {
  pitchMm: 25,
  firstCenterMm: 17.5,
  frontOffsetMm: 24,
  gaps: { slots: 3, anchor: "top", bandModuleMm: 375 },
};
const gloriaLayout: TowelProfile["layout"] = {
  pitchMm: 40,
  firstCenterMm: 15,
  frontOffsetMm: 26,
  gaps: { slots: 2, firstSlot: 7, periodSlots: 8, minFarBars: 5 },
};
const lucy25Layout: TowelProfile["layout"] = {
  pitchMm: 37,
  firstCenterMm: 17.5,
  frontOffsetMm: 27.5,
  gaps: {
    slots: 2,
    firstSlot: 12,
    periodSlots: 8,
    periodDeltaSlots: -1,
    periodMinSlots: 6,
    minFarBars: 4,
  },
};
const claudiaLayout: TowelProfile["layout"] = {
  pitchMm: 36,
  firstCenterMm: 21.5,
  gaps: { slots: 2, anchor: "top", bands: 3, periodAdjustSlots: -1 },
};

export const TOWEL_PROFILES: Record<string, TowelProfile> = {
  // Schede Comfort.
  // Misurato da OBJ (alessandra_cl50_*_rev00): barre 50×10 davanti (offset +20), passo 130, margini 30/30.
  "Alessandra CL 50": profile(round(30), flatBar(50, 10), 130, {
    layout: { pitchMm: 130, firstCenterMm: 30, frontOffsetMm: 20 },
  }),
  "Alessandra CL 70": profile(round(38), flatBar(70, 11), 85),
  "Alessandra inox lucido": profile(round(30), flatBar(30, 10), 55),
  "Alessandra inox satinato": profile(round(30), flatBar(30, 10), 55),
  // Collettori ovali 40×30 misurati da OBJ (belen_500_*): scheda errata a 30×40.
  Belen: profile(ellipse(40, 30), roundBar(25), 44, {
    layout: {
      pitchMm: 44,
      gaps: { slots: 2, firstSlot: 4, periodSlots: 6 },
    },
  }),
  Claudia: profile(ellipse(40, 30), roundBar(25), 36, {
    layout: claudiaLayout,
  }),
  "Elen 18 inox lucido": profile(round(30), roundBar(18), 25, {
    layout: elenLayout,
  }),
  "Elen 18 inox satinato": profile(round(30), roundBar(18), 25, {
    layout: elenLayout,
  }),
  "Elen 18 Wide inox lucido": profile(round(30), roundBar(18), 55),
  "Elen 22 inox lucido": profile(round(30), roundBar(22), 55),
  "Elen 22 inox satinato": profile(round(30), roundBar(22), 55),
  // Barre davanti tangenti ai collettori (offset +38), gruppi da 5 ogni 7 slot.
  Fabiana: profile(round(38), roundBar(38), 53, {
    layout: {
      pitchMm: 53,
      firstCenterMm: 19,
      frontOffsetMm: 38,
      gaps: { slots: 2, firstSlot: 5, periodSlots: 7 },
    },
  }),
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
  "Gloria 22 cromato": profile(round(30), roundBar(22), 40, {
    layout: gloriaLayout,
  }),
  "Gloria 22 Plus": profile(round(30), roundBar(22), 40, {
    double: true,
    layout: gloriaLayout,
  }),
  "Katia VXn Plus": profile(round(30), flatBar(20, 15), 55, { double: true }),
  "Laura CL 22": profile(round(30), roundBar(22), 55),
  "Laura inox lucido": profile(round(30), roundBar(25), 55),
  "Laura inox satinato": profile(round(30), roundBar(25), 55),
  "Laura ottone": profile(round(30), roundBar(25), 55),
  "Laura rame antico": profile(round(30), roundBar(25), 55),
  "Leila inox lucido": profile(round(30), roundBar(18), 55),
  // Lisa 22: collettori ovali 40×30 da OBJ, slot centrati pitch 44, fasce dall'alto.
  "Lisa 22": profile(ellipse(40, 30), roundBar(22), 44, {
    layout: {
      pitchMm: 44,
      gaps: {
        slots: 3,
        anchor: "top",
        bands: 3,
        periodAdjustSlots: 1,
        firstSlot: 9,
      },
    },
  }),
  // Lisa 22 Curvo: barre incurvate di ~11 mm (misura OBJ nel frame locale): resta illustrativo, GLB dedicato in follow-up.
  "Lisa 22 Curvo": profile(ellipse(30, 40), roundBar(22), 55),
  "Lisa 22 cromato": profile(ellipse(40, 30), roundBar(22), 44, {
    layout: {
      pitchMm: 44,
      gaps: {
        slots: 3,
        anchor: "top",
        bands: 3,
        periodAdjustSlots: 1,
        firstSlot: 9,
      },
    },
  }),
  "Lisa 25": profile(ellipse(30, 40), roundBar(25), 55),
  "Lisa 25 Curvo": profile(ellipse(30, 40), roundBar(25), 55),
  "Lisa 25 cromato": profile(ellipse(30, 40), roundBar(25), 55),
  "Lucy 18 Plus": profile(round(30), roundBar(18), 25, {
    double: true,
    layout: elenLayout,
  }),
  // Lucy 25 Plus: depth catalogo 80 è l'involucro dichiarato; l'OBJ@1219 misura corpo 78,5 (scarto 1,5 mm noto).
  "Lucy 25 Plus": profile(round(30), roundBar(25), 37, {
    double: true,
    layout: lucy25Layout,
  }),
  Roberta: profile(ellipse(30, 40), roundBar(22), 55),
  "Sandy inox lucido": profile(round(38), roundBar(25), 55),
  // Catalogo Range 2025.
  // Elite: stessa pagina/OBJ della Claudia base. Square/Wide: nessuna pagina 3D, restano illustrativi.
  "Claudia Elite": profile(ellipse(40, 30), roundBar(25), 36, {
    layout: claudiaLayout,
  }),
  "Claudia centrale 50 mm": profile(ellipse(40, 30), roundBar(25), 36, {
    layout: claudiaLayout,
  }),
  "Claudia Square": profile(ellipse(30, 40), roundBar(25), 55),
  "Claudia Square centrale 50 mm": profile(ellipse(30, 40), roundBar(25), 55),
  "Claudia Wide": profile(ellipse(30, 40), roundBar(25), 55),
  Anna: profile(box(30, 30), flatBar(20, 15), 55, { bands: 5 }),
  "Anna centrale 50 mm": profile(box(30, 30), flatBar(20, 15), 55, {
    bands: 5,
  }),
  "Naike Square": profile(box(30, 30), flatBar(20, 15), 40, {
    layout: {
      pitchMm: 40,
      firstCenterMm: 60,
      gaps: { slots: 2, firstSlot: 4, periodSlots: 7 },
    },
  }),
  "Naike Square centrale 50 mm": profile(box(30, 30), flatBar(20, 15), 40, {
    layout: {
      pitchMm: 40,
      firstCenterMm: 60,
      gaps: { slots: 2, firstSlot: 4, periodSlots: 7 },
    },
  }),
  "Naike ST": profile(round(30), roundBar(18), 55, { bands: 5 }),
  "Naike ST centrale 50 mm": profile(round(30), roundBar(18), 55, {
    bands: 5,
  }),
  "Lucy 18": profile(round(30), roundBar(18), 25, {
    layout: elenLayout,
  }),
  "Lucy 18 centrale 50 mm": profile(round(30), roundBar(18), 25, {
    layout: elenLayout,
  }),
  "Lucy 18 Wide": profile(round(30), roundBar(18), 25, {
    layout: {
      pitchMm: 25,
      firstCenterMm: 12.5,
      frontOffsetMm: 24,
      gaps: { slots: 4, atFraction: 2 / 3 },
    },
  }),
  "Lucy 25": profile(round(30), roundBar(25), 37, {
    layout: lucy25Layout,
  }),
  "Lucy 25 centrale 50 mm": profile(round(30), roundBar(25), 37, {
    layout: lucy25Layout,
  }),
  "Gloria 18": profile(round(30), roundBar(22), 55, { bands: 5 }),
  "Gloria 18 centrale 50 mm": profile(round(30), roundBar(22), 55, {
    bands: 5,
  }),
  "Gloria 22": profile(round(30), roundBar(22), 40, {
    layout: gloriaLayout,
  }),
  "Gloria 22 centrale 50 mm": profile(round(30), roundBar(22), 40, {
    layout: gloriaLayout,
  }),
  "Gloria 22 Wide": profile(round(30), roundBar(22), 40, {
    layout: {
      pitchMm: 40,
      firstCenterMm: 17.5,
      frontOffsetMm: 26,
      gaps: { slots: 2, atFraction: 2 / 3 },
    },
  }),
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
