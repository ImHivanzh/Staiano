import raw from "../../../catalog-data/generated/fan-coils.json" with { type: "json" };
import { catalogHistory } from "./catalog-history";
import {
  fanCoilCatalogSchema,
  type FanCoilProduct,
  type FanCoilControl,
} from "./fan-coil-schema";
export {
  fanCoilCatalogSchema,
  fanCoilProductSchema,
  controlProductSchema,
} from "./fan-coil-schema";
export type {
  FanCoilProduct,
  FanCoilControl,
  FanCoilCatalog,
  FanCoilOperatingPoint,
} from "./fan-coil-schema";
export const fanCoilCatalog = fanCoilCatalogSchema.parse(raw);
export const fanCoilCatalogAtVersion = catalogHistory(
  [fanCoilCatalog],
  "fanCoils",
  fanCoilCatalogSchema.parse,
);
export function fanCoilProductAtVersion(id: string, version: string) {
  return (
    fanCoilCatalogAtVersion(version)?.products.find((p) => p.id === id) ?? null
  );
}
export function fanCoilControlAtVersion(id: string, version: string) {
  return (
    fanCoilCatalogAtVersion(version)?.controls.find((p) => p.id === id) ?? null
  );
}

/**
 * Il ventilconvettore si calcola e si disegna sempre al punto di massima
 * potenza pubblicata: le velocità inferiori restano solo nella scheda.
 */
export function fanCoilMaximumPoint(
  product: Pick<FanCoilProduct, "operatingPoints">,
) {
  return product.operatingPoints.reduce(
    (best, point, index) =>
      point.coolingW + point.heatingW >
      best.point.coolingW + best.point.heatingW
        ? { index, point }
        : best,
    { index: 0, point: product.operatingPoints[0] },
  );
}

export type FanCoilCategory = "ducted" | "ambient";

export function isConcealedFanCoil(
  product: Pick<FanCoilProduct, "family"> | null | undefined,
) {
  return [
    "AirLeaf SLI",
    "AirLeaf RSI",
    "AirLeaf SLSI",
    "FCZ P",
    "FCZ PO",
    "FCZ PR",
    "FCZ POR",
    "FCZ PPC",
    "Bi2 Naked SLI",
    "Bi2 Naked SLIR",
  ].includes(product?.family ?? "");
}

/**
 * Prodotti per installazione ad incasso con faccia anteriore a filo muro:
 * il corpo resta nella parete o nel vuoto tecnico e il pannello chiude il vano.
 * Le serie canalizzabili (Aermec FCZ P/PO/PR/POR/PPC) sono nascoste ma distribuite a
 * canali: non richiedono il filo muro e non hanno pannello frontale.
 */
export function isRecessedFanCoil(
  product: Pick<FanCoilProduct, "family" | "features"> | null | undefined,
) {
  if (isDuctedFanCoil(product)) return false;
  return (
    isConcealedFanCoil(product) ||
    (product?.features ?? []).some((feature) =>
      /installazione ad incasso/i.test(feature),
    )
  );
}

/**
 * Famiglie canalizzabili: il costruttore le pubblica per distribuzione a canali
 * (Aermec FCZ, FCZ P, FCZ PO, FCZ PR, FCZ POR e FCZ PPC, scheda FCZ-P_I_UN50_16).
 * Restano ventilconvettori, ma non hanno pannello frontale a filo muro.
 */
const DUCTED_FAMILIES: readonly string[] = [
  "FCZ",
  "FCZ P",
  "FCZ PO",
  "FCZ PR",
  "FCZ POR",
  "FCZ PPC",
];

export function isDuctedFanCoil(
  product: Pick<FanCoilProduct, "family"> | null | undefined,
) {
  return DUCTED_FAMILIES.includes(product?.family ?? "");
}

/**
 * Gruppi nudi canalizzabili Aermec FCZ P/PO/PR/POR/PPC: a soffitto si posano
 * distesi, con l'altezza di catalogo in verticale e la profondità in pianta.
 * Non sono cassette da controsoffitto, quindi la faccia frontale non guarda in basso.
 */
export function isHorizontalCeilingFanCoil(
  product: Pick<FanCoilProduct, "family"> | null | undefined,
) {
  return ["FCZ P", "FCZ PO", "FCZ PR", "FCZ POR", "FCZ PPC"].includes(
    product?.family ?? "",
  );
}

export const fanCoilCategoryLabels: Record<FanCoilCategory, string> = {
  ducted: "Ventilconvettori canalizzabili",
  ambient: "Ventilconvettori a parete e a soffitto",
};

export function fanCoilCategory(
  product: Pick<FanCoilProduct, "manufacturer" | "family">,
): FanCoilCategory {
  return isDuctedFanCoil(product) ? "ducted" : "ambient";
}

/** Ordine di presentazione: prima i canalizzabili, poi gli altri. */
export const fanCoilCategories: readonly FanCoilCategory[] = [
  "ducted",
  "ambient",
];

/**
 * Posa che il progetto sa rappresentare: lo schema ammette parete e soffitto,
 * quindi il solo incasso a pavimento (Innova Filoterra) resta nel catalogo ma
 * non si posa finché lo schema di progetto non lo prevede.
 */
export function placeableFanCoilMountings(
  product: Pick<FanCoilProduct, "mountings">,
): ("wall" | "ceiling")[] {
  return product.mountings.filter(
    (mounting): mounting is "wall" | "ceiling" => mounting !== "floor",
  );
}

/** Only the documented M7 families and board/pipe pairings can be associated. */
export function controllerBoardFor(
  product: FanCoilProduct,
  control: FanCoilControl,
): string | null {
  if (
    product.manufacturer !== "Innova" ||
    control.manufacturer !== product.manufacturer ||
    control.series !== "M7"
  )
    return null;
  // Filomuro Slim Fit / XL: schede M7 dedicate (Listino 2026, p. 165), una per
  // il collegamento via cavo e una per il Bluetooth; il listino le dà per tutti
  // i modelli della serie, quindi non passa dall'elenco delle famiglie AirLeaf.
  if (["Filomuro Slim Fit", "Filomuro Slim Fit XL"].includes(product.family))
    return control.connection === "bluetooth" ? "ESE791II" : "ESE790II";
  if (
    !["AirLeaf SLI", "AirLeaf RSI", "AirLeaf SLSI"].includes(product.family) ||
    !control.compatibleFamilies.includes(product.family)
  )
    return null;
  const board =
    control.connection === "bluetooth"
      ? product.pipes === "2"
        ? "ESE746II"
        : "ESE741II"
      : product.pipes === "2"
        ? "ESE745II"
        : "ESE748II";
  return control.requiredBoards.includes(board) ? board : null;
}
export function compatibleFanCoilControls(
  product: FanCoilProduct,
  catalog = fanCoilCatalog,
) {
  return catalog.controls.filter(
    (control) => controllerBoardFor(product, control) !== null,
  );
}

export type FanCoilPanelType =
  "traditional" | "rasomuro" | "grilles-top" | "grilles-90";
export type FanCoilCoverType = "fixed" | "adjustable";

const AERMEC_COVER_GROUPS: Readonly<Record<string, number>> = {
  "100": 100,
  "101": 100,
  "102": 100,
  "150": 100,
  "200": 200,
  "201": 200,
  "202": 200,
  "250": 200,
  "300": 300,
  "301": 300,
  "302": 300,
  "350": 300,
  "400": 500,
  "401": 500,
  "402": 500,
  "450": 500,
  "500": 500,
  "501": 500,
  "502": 500,
  "550": 500,
  "600": 800,
  "601": 800,
  "602": 800,
  "650": 800,
  "700": 800,
  "701": 800,
  "702": 800,
  "750": 800,
  "800": 800,
  "801": 800,
  "802": 800,
  "850": 800,
  "900": 900,
  "901": 900,
  "950": 900,
  "1000": 900,
  "1001": 900,
};

export function fanCoilPanelOptions(
  product: Pick<FanCoilProduct, "family" | "pipes">,
  mounting: "wall" | "ceiling",
): FanCoilPanelType[] {
  if (product.family === "AirLeaf RSI" || product.family === "AirLeaf SLSI")
    return mounting === "wall" ? ["traditional", "rasomuro"] : [];
  if (product.family === "AirLeaf SLI")
    return product.pipes === "2"
      ? ["traditional", "rasomuro"]
      : ["traditional"];
  if (product.family === "Bi2 Naked SLI")
    return mounting === "wall"
      ? ["traditional", "grilles-90"]
      : ["grilles-top", "grilles-90"];
  if (product.family === "Bi2 Naked SLIR" && mounting === "wall")
    return ["traditional"];
  return [];
}

export function fanCoilDefaultPanelType(
  product: Pick<FanCoilProduct, "family" | "pipes">,
  mounting: "wall" | "ceiling",
): FanCoilPanelType | null {
  return fanCoilPanelOptions(product, mounting)[0] ?? null;
}

export function fanCoilPanelTypeValid(
  product: FanCoilProduct,
  mounting: "wall" | "ceiling",
  panelType: FanCoilPanelType | null,
) {
  const options = fanCoilPanelOptions(product, mounting);
  return options.length
    ? panelType !== null && options.includes(panelType)
    : panelType === null;
}

export function fanCoilPanelTypeLabel(panelType: FanCoilPanelType) {
  return {
    traditional: "Incasso tradizionale · pannello metallico",
    rasomuro: "Incasso RASOMURO · filomuro",
    "grilles-top": "Griglie · plenum superiore",
    "grilles-90": "Griglie · plenum 90°",
  }[panelType];
}

export function fanCoilRecessDepthMm(
  product: Pick<FanCoilProduct, "family" | "depthMm" | "recessDepthMm">,
  panelType: FanCoilPanelType | null,
) {
  if (product.family.startsWith("Bi2 Naked") && panelType === "traditional")
    return product.recessDepthMm ?? product.depthMm;
  if (["AirLeaf SLI", "AirLeaf RSI", "AirLeaf SLSI"].includes(product.family))
    return panelType === "rasomuro" && product.family !== "AirLeaf SLSI"
      ? 162
      : panelType
        ? 142
        : product.depthMm;
  return product.depthMm;
}

/** Official Innova cover dimensions; null means no measured panel is declared. */
export function fanCoilPanelDimensions(
  product: Pick<FanCoilProduct, "family" | "model" | "pipes">,
  panelType: FanCoilPanelType | null,
) {
  if (
    !panelType ||
    !["traditional", "rasomuro"].includes(panelType) ||
    !["AirLeaf SLI", "AirLeaf RSI", "AirLeaf SLSI"].includes(product.family)
  )
    return null;
  const size = Number(product.model.match(/\b(200|400|600|800|1000)\b/)?.[1]);
  if (!size) return null;
  const rasomuro = panelType === "rasomuro";
  if (rasomuro && product.pipes !== "2") return null;
  const slim = product.family === "AirLeaf SLSI";
  const heightMm = rasomuro
    ? slim
      ? 523
      : 723
    : slim
      ? 553
      : product.pipes === "4"
        ? 814
        : 754;
  return {
    widthMm: size + (rasomuro ? 507 : 572),
    heightMm,
    depthMm: 30,
  };
}

/** MZA/MZU compatibility is published by FCZ-P model code; cover dimensions are not. */
export function fanCoilCoverAccessory(
  product: Pick<FanCoilProduct, "manufacturer" | "family" | "model">,
  coverType: FanCoilCoverType | null,
) {
  if (
    product.manufacturer !== "Aermec" ||
    product.family !== "FCZ P" ||
    !coverType
  )
    return null;
  const model = product.model.match(/^FCZ(\d{3,4})P$/)?.[1];
  if (!model) return null;
  const size = AERMEC_COVER_GROUPS[model];
  return size
    ? {
        code: `${coverType === "fixed" ? "MZA" : "MZU"}${size}`,
        description: `Mobile di copertura Aermec FCZ P · alette ${coverType === "fixed" ? "fisse" : "orientabili"}`,
      }
    : null;
}

export function fanCoilCoverTypeValid(
  product: FanCoilProduct,
  coverType: FanCoilCoverType | null,
) {
  return (
    coverType === null || fanCoilCoverAccessory(product, coverType) !== null
  );
}

/** Accessorio di installazione: codice di listino, ingombro e prezzo netto. */
export type FanCoilAccessory = {
  code: string;
  description: string;
  /** Prezzo netto di listino (Listino Innova 2026), quando il documento lo pubblica. */
  priceEuro?: number;
  /** Foro e ingombro come da listino, es. «foro 504x98 mm · griglia 534x128x40 mm». */
  sizes?: string;
  /** Ruolo nella posa: la vista 3D sa cosa disegnare e cosa togliere. */
  role?: "panel" | "supply-grille" | "intake-grille";
};

/** Chiave stabile di un accessorio, usata per escluderlo dalla lista. */
export function fanCoilAccessoryKey(accessory: FanCoilAccessory): string {
  return accessory.code || accessory.description;
}

const AIRLEAF_RECESSED_FAMILIES: readonly string[] = [
  "AirLeaf SLI",
  "AirLeaf RSI",
  "AirLeaf SLSI",
];

/**
 * Dati di listino degli accessori AirLeaf incasso (Listino Innova 2026,
 * pp. 200-204), per taglia 200/400/600/800/1000.
 */
const AIRLEAF_LIST = {
  casing: {
    traditional: { prices: [140, 150, 160, 180, 190], height: 725 },
    slim: { prices: [140, 160, 170, 180, 190], height: 525 },
    fourPipe: { prices: [150, 160, 180, 190, 210], height: 785 },
    rasomuro: { prices: [240, 270, 310, 330, 360], height: 746, depth: 162 },
    rasomuroSlim: {
      prices: [140, 160, 170, 190, 200],
      height: 546,
      depth: 142,
    },
  },
  panel: {
    wall: [270, 310, 340, 390, 420],
    wallSlim: [310, 350, 390, 420, 470],
    wallFourPipe: [300, 340, 370, 420, 470],
    ceiling: [270, 310, 340, 390, 420],
    ceilingFourPipe: [300, 340, 370, 420, 470],
    rasomuroWall: [190, 220, 240, 270, 300],
    rasomuroWallSlim: [320, 350, 390, 420, 480],
    rasomuroCeiling: [190, 220, 240, 270, 300],
  },
  supplyGrille: [110, 120, 130, 140, 160],
  intakeGrille: [140, 150, 160, 170, 180],
  intakeAdapter: [70, 80, 90, 100, 110],
  telescopicDuct: [130, 150, 180, 190, 210],
} as const;

/**
 * Codice di listino e prezzo della macchina (Listino Innova 2026, pp. 194-197),
 * attacchi idraulici di serie a sinistra; la versione destra aggiunge BB0646II.
 * Nel prezzo non sono inclusi cassaforma e pannello: restano accessori.
 */
const AIRLEAF_UNIT_LIST: Readonly<
  Record<string, readonly { code: string; priceEuro: number }[]>
> = {
  SLI: [
    { code: "F070000010", priceEuro: 385 },
    { code: "F070000025", priceEuro: 435 },
    { code: "F070000041", priceEuro: 505 },
    { code: "F070000060", priceEuro: 595 },
    { code: "F070000078", priceEuro: 655 },
  ],
  "SLI 4 tubi": [
    { code: "F210000010", priceEuro: 545 },
    { code: "F210000025", priceEuro: 605 },
    { code: "F210000041", priceEuro: 675 },
    { code: "F210000060", priceEuro: 805 },
    { code: "F210000078", priceEuro: 885 },
  ],
  RSI: [
    { code: "F180000543", priceEuro: 555 },
    { code: "F180000322", priceEuro: 655 },
    { code: "F180000323", priceEuro: 755 },
    { code: "F180000324", priceEuro: 875 },
    { code: "F180000629", priceEuro: 975 },
  ],
  SLSI: [
    { code: "F050000543", priceEuro: 545 },
    { code: "F050000322", priceEuro: 595 },
    { code: "F050000323", priceEuro: 685 },
    { code: "F050000324", priceEuro: 785 },
    { code: "F050000629", priceEuro: 885 },
  ],
};

/** Prezzo e codice della macchina Filomuro per versione del comando. */
const FILOMURO_UNIT_LIST: Readonly<
  Record<
    string,
    {
      sizes: readonly string[];
      /** Touchpad a bordo + telecomando (versione autonoma). */
      touchpad: readonly { code: string; priceEuro: number }[];
      /** Predisposta per comandi remoti a muro (M7, Smart Touch, 0-10 V). */
      remote: readonly { code: string; priceEuro: number }[];
    }
  >
> = {
  "Filomuro Slim Fit": {
    sizes: ["SW 400", "SW 600", "SW 800"],
    touchpad: [
      { code: "F250012012", priceEuro: 790 },
      { code: "F250012220", priceEuro: 870 },
      { code: "F250012030", priceEuro: 960 },
    ],
    remote: [
      { code: "F25001236M", priceEuro: 650 },
      { code: "F25001236N", priceEuro: 730 },
      { code: "F25001236P", priceEuro: 820 },
    ],
  },
  "Filomuro Slim Fit XL": {
    sizes: ["SW XL 400", "SW XL 800"],
    touchpad: [
      { code: "F280012012", priceEuro: 910 },
      { code: "F280012030", priceEuro: 1110 },
    ],
    remote: [
      { code: "F28001236M", priceEuro: 770 },
      { code: "F28001236P", priceEuro: 990 },
    ],
  },
};

/**
 * Codice e prezzo di listino dell'apparecchio, quando il documento li pubblica.
 * Sul Filomuro il codice cambia con il comando: con un comando a muro (M7) si
 * ordina la versione predisposta per comandi remoti, più economica; senza
 * comando si ordina quella con touchpad e telecomando.
 */
export function fanCoilUnitCommercial(
  product: Pick<FanCoilProduct, "family" | "pipes" | "model">,
  control?: Pick<FanCoilControl, "series"> | null,
): { code?: string; priceEuro?: number; variant?: string } {
  if (
    product.family === "Filomuro Slim Fit" ||
    product.family === "Filomuro Slim Fit XL"
  ) {
    const list = FILOMURO_UNIT_LIST[product.family];
    const index = list.sizes.indexOf(product.model);
    if (index < 0) return {};
    const remote = !!control;
    const row = (remote ? list.remote : list.touchpad)[index];
    return row
      ? {
          code: row.code,
          priceEuro: row.priceEuro,
          variant: remote
            ? "predisposto per comandi remoti"
            : "con touchpad e telecomando",
        }
      : {};
  }
  const key =
    product.family === "AirLeaf SLI"
      ? product.pipes === "4"
        ? "SLI 4 tubi"
        : "SLI"
      : product.family === "AirLeaf RSI"
        ? "RSI"
        : product.family === "AirLeaf SLSI"
          ? "SLSI"
          : null;
  if (!key) return {};
  const size = Number(product.model.match(/\b(200|400|600|800|1000)\b/)?.[1]);
  const row = size ? AIRLEAF_UNIT_LIST[key]?.[size / 200 - 1] : undefined;
  return row ? { code: row.code, priceEuro: row.priceEuro } : {};
}

/** Griglie a profilo ricurvo della posa a soffitto: ingombri per taglia (listino Innova). */
export function airLeafCeilingGrilleMm(product: FanCoilProduct) {
  if (!AIRLEAF_RECESSED_FAMILIES.includes(product.family)) return null;
  const size = Number(product.model.match(/\b(200|400|600|800|1000)\b/)?.[1]);
  if (!size) return null;
  const widthMm = 334 + 200 * (size / 200 - 1);
  return {
    supply: { widthMm, heightMm: 128 },
    intake: { widthMm, heightMm: 150 },
    depthMm: 40,
  };
}

export function airLeafRecessedAccessories(
  product: FanCoilProduct,
  mounting: "wall" | "ceiling",
  panelType: FanCoilPanelType | null,
  options: { telescopicDuct?: boolean; grilleColor?: "grey" | "white" } = {},
): FanCoilAccessory[] {
  if (
    !AIRLEAF_RECESSED_FAMILIES.includes(product.family) ||
    !panelType ||
    !["traditional", "rasomuro"].includes(panelType)
  )
    return [];
  const size = Number(product.model.match(/\b(200|400|600|800|1000)\b/)?.[1]);
  const grille = airLeafCeilingGrilleMm(product);
  if (!size || !grille) return [];
  const index = size / 200 - 1;
  const slim = product.family === "AirLeaf SLSI";
  const at = <T>(values: readonly T[]) => values[index];
  const widthMm = 714 + 200 * index;
  // Le griglie a profilo ricurvo esistono grigie e bianche con lo stesso prezzo:
  // il bianco aggiunge 201 al codice (listino Innova 2026, p. 199).
  const white = options.grilleColor === "white";
  const grilleCode = (base: number) =>
    `DR${String(base + index).padStart(4, "0")}II${white ? "201" : ""}`;
  const grilleColorLabel = white ? "bianca" : "grigia";
  // Posa a soffitto (listino Innova 2026, pp. 198-203): oltre a cassaforma e
  // pannello servono le due griglie a profilo ricurvo e il raccordo di
  // aspirazione; il canale telescopico di mandata è opzionale.
  const ceilingKit: FanCoilAccessory[] =
    mounting === "ceiling"
      ? [
          {
            code: grilleCode(550),
            description: `Griglia di mandata a profilo ricurvo ${grilleColorLabel} Innova ${product.model}`,
            priceEuro: at(AIRLEAF_LIST.supplyGrille),
            role: "supply-grille",
            sizes: `foro ${grille.supply.widthMm - 30}x${grille.supply.heightMm - 30} mm · griglia ${grille.supply.widthMm}x${grille.supply.heightMm}x${grille.depthMm} mm`,
          },
          {
            code: grilleCode(559),
            description: `Griglia di aspirazione a profilo ricurvo ${grilleColorLabel} Innova ${product.model}`,
            priceEuro: at(AIRLEAF_LIST.intakeGrille),
            role: "intake-grille",
            sizes: `foro ${grille.intake.widthMm - 30}x${grille.intake.heightMm - 30} mm · griglia ${grille.intake.widthMm}x${grille.intake.heightMm}x${grille.depthMm} mm`,
          },
          {
            code: `DB${String(194 + index).padStart(4, "0")}II`,
            description: `Raccordo aspirazione aria Innova ${product.model}`,
            priceEuro: at(AIRLEAF_LIST.intakeAdapter),
            sizes: `${305 + 200 * index}x143x108 mm`,
          },
          ...(options.telescopicDuct
            ? [
                {
                  code: `DB${String(160 + index).padStart(4, "0")}II`,
                  description: `Canale telescopico di mandata aria Innova ${product.model} (opzionale)`,
                  priceEuro: at(AIRLEAF_LIST.telescopicDuct),
                  sizes: `${(307.5 + 200 * index).toFixed(1).replace(".", ",")}x302/590x120,5 mm`,
                },
              ]
            : []),
        ]
      : [];
  if (panelType === "rasomuro") {
    if (product.pipes !== "2") return [];
    const casing = slim
      ? AIRLEAF_LIST.casing.rasomuroSlim
      : AIRLEAF_LIST.casing.rasomuro;
    return [
      {
        code: `L${String((slim ? 1049 : 1040) + index).padStart(5, "0")}II`,
        description: `Cassaforma RASOMURO Innova ${product.family}`,
        priceEuro: at(casing.prices),
        sizes: `${widthMm + 20}x${casing.height}x${casing.depth} mm`,
      },
      {
        code: `LC${String((slim ? 1095 : mounting === "wall" ? 1081 : 1086) + index).padStart(4, "0")}II`,
        description: `Pannello estetico RASOMURO Innova AirLeaf ${product.family.replace("AirLeaf ", "")} ${mounting === "wall" ? "verticale" : "orizzontale"}`,
        role: "panel",
        priceEuro: at(
          slim
            ? AIRLEAF_LIST.panel.rasomuroWallSlim
            : mounting === "wall"
              ? AIRLEAF_LIST.panel.rasomuroWall
              : AIRLEAF_LIST.panel.rasomuroCeiling,
        ),
      },
      ...ceilingKit,
    ];
  }
  const casing = slim
    ? AIRLEAF_LIST.casing.slim
    : product.pipes === "2"
      ? AIRLEAF_LIST.casing.traditional
      : AIRLEAF_LIST.casing.fourPipe;
  return [
    {
      code: slim
        ? `L${String(700 + index).padStart(5, "0")}II`
        : product.pipes === "2"
          ? `L${String(568 + index).padStart(5, "0")}II`
          : `L${String(1064 + index).padStart(5, "0")}II`,
      description: `Cassaforma tradizionale Innova ${product.family}`,
      priceEuro: at(casing.prices),
      sizes: `${widthMm}x${casing.height}x142 mm`,
    },
    {
      code: slim
        ? `LC${String(692 + index).padStart(4, "0")}II`
        : product.pipes === "2"
          ? mounting === "wall"
            ? `LC${String(578 + index).padStart(4, "0")}II`
            : `LC${String(618 + index).padStart(4, "0")}II`
          : mounting === "wall"
            ? `LC${String(759 + index).padStart(4, "0")}II`
            : `LC${String(764 + index).padStart(4, "0")}II`,
      description: `Pannello estetico tradizionale Innova ${product.family} ${mounting === "wall" ? "parete" : "soffitto"}`,
      role: "panel",
      priceEuro: at(
        slim
          ? AIRLEAF_LIST.panel.wallSlim
          : product.pipes !== "2"
            ? mounting === "wall"
              ? AIRLEAF_LIST.panel.wallFourPipe
              : AIRLEAF_LIST.panel.ceilingFourPipe
            : mounting === "wall"
              ? AIRLEAF_LIST.panel.wall
              : AIRLEAF_LIST.panel.ceiling,
      ),
    },
    ...ceilingKit,
  ];
}

function bi2NakedAccessories(
  product: FanCoilProduct,
  panelType: FanCoilPanelType | null,
) {
  if (!product.family.startsWith("Bi2 Naked") || !panelType) return [];
  const size = Number(
    product.model.match(/\b(1600|1400|1100|200|400|600|800)\b/)?.[1],
  );
  if (!size) return [];
  const code = (n: number) => `B${String(n).padStart(4, "0")}`;
  if (size >= 1100) {
    if (panelType === "traditional")
      return [
        {
          code: "B0894",
          description: "Cassaforma Olimpia Splendid Bi2 Naked",
        },
        {
          code: product.family === "Bi2 Naked SLIR" ? "B0954" : "B0959",
          description:
            product.family === "Bi2 Naked SLIR"
              ? "Pannello di chiusura radiante Olimpia Splendid Bi2 Naked"
              : "Pannello metallico di chiusura Olimpia Splendid Bi2 Naked",
        },
      ];
    if (product.family !== "Bi2 Naked SLI") return [];
    const large = size === 1600;
    return [
      {
        code: large ? "B0889" : "B0888",
        description: "Kit di aspirazione Olimpia Splendid Bi2 Naked",
      },
      {
        code:
          panelType === "grilles-top"
            ? large
              ? "B0891"
              : "B0890"
            : large
              ? "B0893"
              : "B0892",
        description:
          panelType === "grilles-top"
            ? "Plenum di mandata superiore Olimpia Splendid Bi2 Naked"
            : "Plenum di mandata 90° coibentato Olimpia Splendid Bi2 Naked",
      },
      {
        code: large ? "B0881" : "B0880",
        description: "Griglia di mandata Olimpia Splendid Bi2 Naked",
      },
      {
        code: large ? "B0883" : "B0882",
        description: "Griglia di aspirazione Olimpia Splendid Bi2 Naked",
      },
      {
        code: "",
        description: "Pannello di copertura da realizzare in cantiere",
      },
    ];
  }
  const i = size / 200 - 1;
  if (panelType === "traditional")
    return [
      {
        code: code(568 + i),
        description: "Cassaforma Olimpia Splendid Bi2 Naked",
      },
      {
        code: code((product.family === "Bi2 Naked SLIR" ? 950 : 955) + i),
        description:
          product.family === "Bi2 Naked SLIR"
            ? "Pannello di chiusura radiante Olimpia Splendid Bi2 Naked"
            : "Pannello metallico di chiusura Olimpia Splendid Bi2 Naked",
      },
    ];
  if (product.family !== "Bi2 Naked SLI") return [];
  return [
    {
      code: code(194 + i),
      description: "Kit di aspirazione Olimpia Splendid Bi2 Naked",
    },
    {
      code: code((panelType === "grilles-top" ? 160 : 165) + i),
      description:
        panelType === "grilles-top"
          ? "Plenum di mandata superiore Olimpia Splendid Bi2 Naked"
          : "Plenum di mandata 90° coibentato Olimpia Splendid Bi2 Naked",
    },
    {
      code: code(550 + i),
      description: "Griglia di mandata Olimpia Splendid Bi2 Naked",
    },
    {
      code: code(559 + i),
      description: "Griglia di aspirazione Olimpia Splendid Bi2 Naked",
    },
    {
      code: "",
      description: "Pannello di copertura da realizzare in cantiere",
    },
  ];
}

/** Schede M7 a bordo macchina per famiglia (Listino Innova 2026, pp. 165-166). */
const M7_BOARD_PRICES: Readonly<Record<string, number>> = {
  ESE745II: 170,
  ESE746II: 200,
  ESE748II: 190,
  ESE741II: 220,
  ESE790II: 170,
  ESE791II: 200,
};

export function fanCoilInstallationAccessories(
  product: FanCoilProduct,
  mounting: "wall" | "ceiling",
  panelType: FanCoilPanelType | null,
  coverType: FanCoilCoverType | null = null,
  options: {
    /**
     * Canale telescopico di mandata: nella posa a soffitto il listino lo dà
     * opzionale, quindi si aggiunge solo se l'operatore lo chiede.
     */
    telescopicDuct?: boolean;
    /** Chiavi degli accessori tolti dall'operatore (checkbox deselezionata). */
    removed?: readonly string[];
    /** Comando M7 scelto: la scheda di collegamento che gli spetta sta in lista. */
    control?: FanCoilControl | null;
    /** Colore delle griglie a profilo ricurvo della posa a soffitto. */
    grilleColor?: "grey" | "white";
  } = {},
): FanCoilAccessory[] {
  const cover = fanCoilCoverAccessory(product, coverType);
  const board = options.control
    ? controllerBoardFor(product, options.control)
    : null;
  const boardAccessory: FanCoilAccessory[] =
    board && M7_BOARD_PRICES[board]
      ? [
          {
            code: board,
            description: `Scheda di collegamento comando Innova ${board}`,
            priceEuro: M7_BOARD_PRICES[board],
          },
        ]
      : [];
  const all = [
    ...airLeafRecessedAccessories(product, mounting, panelType, options),
    ...bi2NakedAccessories(product, panelType),
    ...(cover ? [cover] : []),
    ...boardAccessory,
  ];
  return options.removed?.length
    ? all.filter(
        (item) => !options.removed!.includes(fanCoilAccessoryKey(item)),
      )
    : all;
}
