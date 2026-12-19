import { z } from "zod";
import { terminalCommercialOptionsSchema } from "@/domain/catalogs/ecoclima-price-schema";
import { roomTones } from "@/domain/room-tone";

export const CURRENT_SCHEMA_VERSION = 18;
const finite = z.number().finite();
/** Parametri del metodo termico beta UNI 12831 (dimensionamento preliminare). */
export const DEFAULT_THERMAL_BETA = {
  uExternalWallWm2k: 0.35,
  uWindowWm2k: 1.4,
  uDoorWm2k: 2.0,
  uRoofWm2k: 0.3,
  uFloorWm2k: 0.35,
  uInternalExcludedWm2k: 0.8,
  indoorTempC: 20,
  outdoorDesignTempC: -5,
  airChangesPerHour: 0.5,
} as const;
/** Assunzioni della stima stagionale dei consumi (ore equivalenti e costi). */
export const DEFAULT_SEASONAL_ASSUMPTIONS = {
  energyPriceEuroPerKwh: 0.25,
  heatingEquivalentHours: 1600,
  coolingEquivalentHours: 600,
  heatingLoadFactor: 0.55,
  coolingLoadFactor: 0.5,
  fallbackCop: 3.2,
  fallbackEer: 3.0,
} as const;
const thermalBetaSchema = z.object({
  uExternalWallWm2k: finite.min(0).max(10).default(0.35),
  uWindowWm2k: finite.min(0).max(10).default(1.4),
  uDoorWm2k: finite.min(0).max(10).default(2.0),
  uRoofWm2k: finite.min(0).max(10).default(0.3),
  uFloorWm2k: finite.min(0).max(10).default(0.35),
  uInternalExcludedWm2k: finite.min(0).max(10).default(0.8),
  indoorTempC: finite.min(-10).max(40).default(20),
  outdoorDesignTempC: finite.min(-30).max(20).default(-5),
  airChangesPerHour: finite.min(0).max(10).default(0.5),
});
const seasonalAssumptionsSchema = z.object({
  energyPriceEuroPerKwh: finite.min(0).max(100).default(0.25),
  heatingEquivalentHours: finite.min(0).max(8760).default(1600),
  coolingEquivalentHours: finite.min(0).max(8760).default(600),
  heatingLoadFactor: finite.min(0).max(1).default(0.55),
  coolingLoadFactor: finite.min(0).max(1).default(0.5),
  fallbackCop: finite.positive().max(20).default(3.2),
  fallbackEer: finite.positive().max(20).default(3.0),
});
/** Dichiarazioni per la stima Conto Termico 3.0 (DM 7/8/2025, III.A pompe di calore). */
export const DEFAULT_CONTOTERMINO = {
  climateZone: "E",
  subjectType: "privato",
  eligibleSpendEuro: null,
  replacesExistingGenerator: false,
  noOtherIncentives: false,
} as const;
export const CONTOTERMINO_CLIMATE_ZONES = ["A", "B", "C", "D", "E", "F"] as const;
export const CONTOTERMINO_SUBJECT_TYPES = [
  "privato",
  "pa",
  "paSpecial",
  "impresaPiccola",
  "impresaMedia",
  "impresaGrande",
  "etsNonEconomico",
] as const;
const contotermicoSchema = z.object({
  climateZone: z.enum(CONTOTERMINO_CLIMATE_ZONES).default("E"),
  subjectType: z.enum(CONTOTERMINO_SUBJECT_TYPES).default("privato"),
  eligibleSpendEuro: finite.min(0).nullable().default(null),
  replacesExistingGenerator: z.boolean().default(false),
  noOtherIncentives: z.boolean().default(false),
});
export type ContotermicoSettings = z.infer<typeof contotermicoSchema>;
export const DIMENSION_MODES = ["internal", "axis", "external"] as const;
export const DECISION_ORIGINS = [
  "calculated",
  "suggested",
  "confirmed",
  "manual",
] as const;
const id = z.string().min(1).max(120);
/** Quote dell'attacco dichiarate dall'operatore, mai dedotte dall'ingombro. */
export const connectionDeclarationSchema = z.object({
  connectionWidthMm: finite.positive(),
  connectionHeightMm: finite.positive(),
  dimensionBasis: z.enum(["ductOpening", "flangeMountingSpan"]).optional(),
  clearOpeningWidthMm: finite.positive().optional(),
  clearOpeningHeightMm: finite.positive().optional(),
  collarDepthMm: finite.positive().optional(),
  flangeOuterWidthMm: finite.positive().optional(),
  flangeOuterHeightMm: finite.positive().optional(),
  holePattern: z
    .object({
      diameterMm: finite.positive(),
      horizontalPitchMm: finite.positive(),
      horizontalCount: z.number().int().positive(),
      rows: z.number().int().positive(),
      verticalPitchMm: finite.positive().optional(),
    })
    .optional(),
});
export const manualDuctedMachineSchema = z.object({
  manufacturer: z.string().trim().min(1).max(100),
  model: z.string().trim().min(1).max(100),
  maxAirflowM3h: finite.positive(),
  coolingCapacityW: finite.positive().optional(),
  heatingCapacityW: finite.positive().optional(),
  widthMm: finite.positive().optional(),
  heightMm: finite.positive().optional(),
  depthMm: finite.positive().optional(),
  dischargeConnection: connectionDeclarationSchema.optional(),
  returnConnection: connectionDeclarationSchema.optional(),
});
export type ManualDuctedMachine = z.infer<typeof manualDuctedMachineSchema>;
export const pointSchema = z.object({
  x: finite.min(-10000).max(10000),
  y: finite.min(-10000).max(10000),
});
const drywallSideSchema = z.object({
  roomId: id,
  offsetM: finite
    .min(-2)
    .max(2)
    .refine((value) => Math.abs(value) >= 0.01),
});
const drywallSchema = drywallSideSchema
  .extend({ otherSide: drywallSideSchema.optional() })
  .refine((value) => value.otherSide?.roomId !== value.roomId);
export const wallSchema = z.object({
  id,
  floorId: id,
  start: pointSchema,
  end: pointSchema,
  thickness: finite.min(0.01).max(2),
  type: z.enum(["INTERNO", "ESTERNO"]),
  height: finite.positive().max(30).nullable(),
  locked: z.boolean().default(false),
  curveId: id.optional(),
  drywall: drywallSchema.optional(),
  /** `false`: nessun percorso lo può forare. Assente = forabile. */
  drillable: z.boolean().optional(),
  recognition: z
    .object({
      confidence: finite.min(0).max(1),
      origin: z.enum(DECISION_ORIGINS),
      reason: z.string().max(500),
    })
    .optional(),
});
export const importAnalysisSchema = z.object({
  algorithmVersion: z.string().max(50),
  analyzedAt: z.iso.datetime(),
  sourceType: z.enum(["raster", "pdf", "dxf", "dwg", "manual"]),
  scaleConfidence: z.enum(["high", "medium", "low"]),
  wallCandidates: z.number().int().nonnegative(),
  wallsAutoCreated: z.number().int().nonnegative(),
  wallsConfirmedByOperator: z.number().int().nonnegative(),
  wallsManual: z.number().int().nonnegative(),
  roomsDetected: z.number().int().nonnegative(),
  openingsDetected: z.number().int().nonnegative(),
  notes: z.array(z.string().max(500)).max(50),
  candidates: z
    .array(
      z.object({
        id,
        start: pointSchema,
        end: pointSchema,
        thicknessM: finite.positive().nullable(),
        confidence: finite.min(0).max(1),
        reason: z.string().max(500),
        status: z.enum(["automatic", "confirmed", "rejected", "pending"]),
      }),
    )
    .max(5000)
    .optional(),
  openingCandidates: z
    .array(
      z.object({
        start: pointSchema,
        end: pointSchema,
        confidence: finite.min(0).max(1),
        reason: z.string().max(500),
      }),
    )
    .max(2000)
    .optional(),
});
export type ImportAnalysis = z.infer<typeof importAnalysisSchema>;
export const floorSchema = z.object({
  id,
  name: z.string().min(1).max(100),
  elevationM: finite.min(-100).max(1000),
  scaleVerified: z.boolean(),
  background: z
    .object({
      dataUrl: z
        .string()
        .max(28_000_000)
        .regex(
          /^data:image\/(png|jpeg|webp);base64,(?:[A-Za-z0-9+\/]{4})*(?:[A-Za-z0-9+\/]{2}==|[A-Za-z0-9+\/]{3}=)?$/,
        ),
      widthPx: finite.positive().max(20000),
      heightPx: finite.positive().max(20000),
      metersPerPixel: finite.positive().max(100),
      origin: pointSchema,
      opacity: finite.min(0).max(1),
      filename: z.string().max(255),
    })
    .refine((value) => value.widthPx * value.heightPx <= 40_000_000, {
      message: "Sfondo troppo grande: massimo 40 milioni di pixel.",
    })
    .nullable(),
  importAnalysis: importAnalysisSchema.nullable().default(null),
});
export const ceilingBandSchema = z.object({
  id,
  name: z.string().trim().min(1).max(100),
  wallId: id,
  offsetM: finite.nonnegative().max(1000),
  lengthM: finite.positive().max(1000),
  depthM: finite.positive().max(100),
  elevationM: finite.positive().max(30),
});
export type CeilingBand = z.infer<typeof ceilingBandSchema>;
export const roomSchema = z.object({
  id,
  floorId: id,
  name: z.string().max(100),
  polygon: z.array(pointSchema).min(3).max(1000),
  wallIds: z.array(id).max(1000),
  geometryStatus: z.enum(["closed", "unresolved"]).default("closed"),
  netAreaM2: finite.nonnegative(),
  perimeterM: finite.nonnegative(),
  centroid: pointSchema,
  heightM: finite.positive().max(30),
  ceilingHeightM: finite.positive().max(30).nullable().default(null),
  ceilingBands: z.array(ceilingBandSchema).max(100).optional(),
  roof: z
    .object({ ridgeWallId: id, ridgeHeightM: finite.positive().max(30) })
    .optional(),
  volumeM3: finite.nonnegative(),
  designLoadW: finite.nonnegative(),
  systemType: z.enum([
    "none",
    "split",
    "vrv",
    "ducted",
    "radiator",
    "fanCoil",
    "floorHeating",
  ]),
  supplyPoints: z.number().int().min(1).max(100),
  returnPoints: z.number().int().min(1).max(100),
  usage: z.string().max(100).default(""),
  conditioningExclusion: z
    .object({ reason: z.string().trim().min(1).max(500) })
    .optional(),
});
const placement = z.object({
  id,
  installationId: id.optional(),
  roomId: id,
  floorId: id,
  wallId: id.nullable(),
  mounting: z.enum(["wall", "ceiling"]).optional(),
  position: pointSchema,
  rotation: finite,
  widthMm: finite.positive(),
  heightMm: finite.positive(),
  depthMm: finite.positive(),
  /** Quota scelta dall'operatore, quando la macchina non segue un ventilconvettore. */
  elevationOverrideM: finite.positive().max(30).optional(),
  productId: id,
  catalogVersion: z.string().max(100),
  locked: z.boolean().default(false),
});
/**
 * Comando a parete con display: dispositivo salvato generico (niente catalogo),
 * montato a parete e associato a un impianto (installationId obbligatorio).
 * `systemIds` vuoto comanda l'intero impianto; altrimenti le macchine elencate.
 */
export const wallControlSchema = z.object({
  id,
  scenarioId: id.nullable().optional(),
  scenarioExclusions: z.array(id).max(20).optional(),
  installationId: id,
  systemIds: z.array(id).max(100).default([]),
  roomId: id,
  floorId: id,
  wallId: id.nullable().default(null),
  position: pointSchema,
  rotation: finite,
  widthMm: finite.positive().default(120),
  depthMm: finite.positive().default(15),
  heightMm: finite.positive().default(80),
  elevationM: finite.min(0).max(30).default(1.4),
  on: z.boolean().default(true),
  mode: z.enum(["heat", "cool", "auto"]).default("auto"),
  setpointC: finite.min(5).max(40).default(21),
  name: z.string().max(60).default(""),
  locked: z.boolean().default(false),
});
export type WallControl = z.infer<typeof wallControlSchema>;
export const outdoorUnitSchema = z.object({
  id,
  floorId: id,
  position: pointSchema,
  rotation: finite,
  widthMm: finite.positive(),
  heightMm: finite.positive(),
  depthMm: finite.positive(),
  elevationM: finite.nonnegative().max(100),
  mounting: z.enum(["ground", "brackets"]).optional(),
  locked: z.boolean().default(false),
});
export const linearPlanSchema = z.object({
  updatedAt: z.iso.datetime(),
  airflowM3h: finite.positive(),
  familyCode: z.string().max(100),
  catalogVersion: z.string().max(100).optional(),
  supplyVariantId: id.optional(),
  supplyOperatingPointIndex: z.number().int().nonnegative().optional(),
  returnVariantId: id.optional(),
  returnOperatingPointIndex: z.number().int().nonnegative().optional(),
  operatingPointLabel: z.string().max(100),
  airflowPerMeterM3h: finite.positive().nullable(),
  returnFamilyCode: z.string().max(100).nullable().default(null),
  returnOperatingPointLabel: z.string().max(100).nullable().default(null),
  returnAirflowPerMeterM3h: finite.positive().nullable().default(null),
  requiredSupplyM: finite.nonnegative(),
  requiredReturnM: finite.nonnegative(),
  distribution: z
    .array(
      z.object({
        roomId: id,
        use: z.enum(["supply", "return"]),
        suggestedM: finite.nonnegative(),
        airflowM3h: finite.nonnegative(),
      }),
    )
    .max(2000),
  status: z.enum(["proposed", "accepted", "modified", "none"]),
});
export type LinearPlan = z.infer<typeof linearPlanSchema>;
export const plenumSchema = z.object({
  id,
  systemId: id.nullable(),
  /** undefined: plenum macchina storico; null: elemento ancora da collegare. */
  attachmentId: id.nullable().optional(),
  /** Bocchetta montata direttamente sul corpo, senza flessibile. */
  directTerminalId: id.nullable().optional(),
  portCount: z.number().int().min(1).max(24).optional(),
  portDiameterMm: finite.positive().max(2000).optional(),
  material: z.enum(["insulated", "galvanized"]).optional(),
  /** Direzione degli stacchi reali: dato del corpo, mai della bocchetta. */
  connectionPosition: z
    .enum([
      "lateral",
      "upper",
      "lower",
      "rear",
      "front",
      "left",
      "right",
      "custom",
    ])
    .optional(),
  /** Lato di ogni singolo stacco; se manca vale connectionPosition. */
  connectionPositions: z
    .array(
      z.enum([
        "lateral",
        "upper",
        "lower",
        "rear",
        "front",
        "left",
        "right",
        "custom",
      ]),
    )
    .max(24)
    .optional(),
  /** Faccia lunga opposta: stessi stacchi sulla stessa linea d'asse. */
  connectionMirrored: z.boolean().optional(),
  /**
   * Posizione di ogni stacco sulla sua faccia, frazioni dal centro (-0,5 … 0,5),
   * scelta nel configuratore grafico; null o assente = disposizione automatica.
   */
  portPositions: z
    .array(
      z
        .object({
          u: finite.min(-0.5).max(0.5),
          v: finite.min(-0.5).max(0.5),
        })
        .nullable(),
    )
    .max(24)
    .optional(),
  /** Ordine scelto degli stacchi (id dei terminali): vince sulla posizione. */
  portOrder: z.array(id).max(24).optional(),
  /** Ordine spostato a mano dal pannello: la scelta automatica non lo cambia. */
  portOrderManual: z.boolean().optional(),
  connectionNote: z.string().max(200).optional(),
  shape: z.enum(["rectangular", "trapezoidal"]).optional(),
  /** Un plenum di ripresa, uno di mandata: raccolgono bocchette di quel lato. */
  use: z.enum(["supply", "return"]).default("supply"),
  floorId: id,
  roomId: id.nullable(),
  /** Preferenza del singolo plenum: il flessibile resta nella sua stanza; assente = comportamento storico. */
  preferSameRoom: z.boolean().optional(),
  /** Percorso a ventaglio: i rami escono dritti dallo stacco e si distanziano. */
  fanRouting: z.boolean().optional(),
  /** Percorsi vincolati alla catena di stanze con meno muri da forare. */
  fewestHoles: z.boolean().optional(),
  /** Stanze extra in cui deve passare il flessibile; le stanze degli estremi sono sempre incluse. */
  routeRoomIds: z.array(id).max(50).optional(),
  position: pointSchema,
  rotation: finite,
  /** Rotazione propria del corpo rispetto al titolare (0 = posa di catalogo). */
  rotationOffset: finite.optional(),
  widthMm: finite.positive().max(10000),
  heightMm: finite.positive().max(10000),
  depthMm: finite.positive().max(10000),
  status: z.enum(["proposed", "confirmed", "manual"]),
  /** Corpo preso dal catalogo della bocchetta: segue le sue misure, non quelle dell'operatore. */
  catalogueBody: z.boolean().optional(),
  elevationM: finite.positive().max(30).optional(),
  model: z.string().max(100).optional(),
  locked: z.boolean().default(false),
  designSettings: z
    .object({
      edgeClearanceMm: finite.positive(),
      portClearanceMm: finite.positive(),
      collarLengthMm: finite.positive(),
      minimumBoxDepthMm: finite.positive(),
      expansionHalfAngleDeg: finite.positive(),
      faceWidthMm: finite.positive().nullable(),
      faceHeightMm: finite.positive().nullable().optional(),
    })
    .nullable()
    .default(null),
});
export type Plenum = z.infer<typeof plenumSchema>;
/**
 * `beam`: trave che pende dalla faccia del controsoffitto (o dal solaio se
 * assente); `heightMm` è lo spessore verso il basso.
 * `drywall`: finto pilastro cavo con pannelli perimetrali da 12,5 mm e interno
 * vuoto attraversabile dai flessibili; `heightMm` è l'altezza da terra.
 * `beam` + `hollow`: falsa trave cava in cartongesso, stessi pannelli ma con
 * il fondo aperto e le testate aperte.
 */
export const pillarSchema = z.object({
  id,
  floorId: id,
  kind: z.enum(["pillar", "beam", "drywall"]).optional(),
  /** Falsa trave cava: pannelli di cartongesso con interno attraversabile. */
  hollow: z.boolean().optional(),
  /** Segmenti della stessa falsa trave che segue più muri. */
  chainId: id.optional(),
  position: pointSchema,
  rotation: finite,
  widthMm: finite.positive().max(10000),
  depthMm: finite.positive().max(10000),
  heightMm: finite.positive().max(30000),
  /**
   * Contorno del finto pilastro disegnato come una stanza: punti relativi a
   * `position`, nel sistema non ruotato. Se c'è, l'impronta è il poligono e
   * `widthMm`/`depthMm` restano solo l'ingombro per la scheda.
   */
  profile: z.array(pointSchema).min(3).max(64).optional(),
  locked: z.boolean().default(false),
});
export type Pillar = z.infer<typeof pillarSchema>;
/** Volume di modellazione libera (strumenti tipo SketchUp): profilo piano estruso da `baseZ`; altezza 0 = faccia piana. */
export const solidSchema = z.object({
  id,
  floorId: id,
  // `top`: quota assoluta della faccia superiore sul vertice (falde inclinate del tetto).
  profile: z
    .array(pointSchema.extend({ top: finite.min(-100).max(1000).optional() }))
    .min(3)
    .max(256),
  holes: z.array(z.array(pointSchema).min(3).max(256)).max(32).optional(),
  baseZ: finite.min(-100).max(1000),
  heightM: finite.min(0).max(1000),
});
export type Solid = z.infer<typeof solidSchema>;
export const sketchLineSchema = z.object({
  id,
  floorId: id,
  start: pointSchema.extend({ z: finite.min(-100).max(1000) }),
  end: pointSchema.extend({ z: finite.min(-100).max(1000) }),
});
export type SketchLine = z.infer<typeof sketchLineSchema>;
export const ductSchema = z.object({
  id,
  systemId: id,
  plenumId: id,
  terminalId: id.nullable(),
  branchId: z.string().max(250).nullable(),
  reverseMachinePorts: z.boolean().optional(),
  /** Stacco del plenum macchina scelto dalla riparazione percorsi. */
  machinePort: z.number().int().min(0).optional(),
  /** Flessibile = tubo corrugato verso il terminale, non condotto rigido. */
  kind: z.enum(["rigid", "flexible"]).default("rigid"),
  flexibleProductId: z.literal("ecoclima-etf10").optional(),
  shape: z.enum(["circle", "rectangle"]),
  diameterMm: finite.positive().nullable(),
  widthMm: finite.positive().nullable(),
  heightMm: finite.positive().nullable(),
  routing: z.enum(["orthogonal", "manual"]),
  waypoints: z
    .array(pointSchema.extend({ elevationM: finite.min(0).max(30) }))
    .max(100),
  decisionOrigin: z.enum(DECISION_ORIGINS),
  locked: z.boolean().default(false),
});
export type Duct = z.infer<typeof ductSchema>;
export const projectSchema = z
  .object({
    schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
    id,
    name: z.string().trim().min(1).max(150),
    /** Codice umano stabile, unico nell'archivio; l'id resta la chiave. */
    code: z.string().trim().min(1).max(40),
    /** Indirizzo dell'immobile dichiarato in creazione/impostazioni. */
    address: z.string().trim().max(200).optional(),
    siteContext: z.object({
      latitude: finite.min(-66).max(66),
      longitude: finite.min(-180).max(180),
      northDeg: finite.min(0).max(360),
      anchor: z.object({ x: finite, z: finite }).optional(),
      buildings: z.object({
        latitude: finite.min(-66).max(66),
        longitude: finite.min(-180).max(180),
        radiusM: finite.min(50).max(300),
        items: z.array(z.object({
          id: z.string().max(100),
          footprint: z.array(z.object({ east: finite, north: finite })).min(3).max(2000),
          holes: z.array(z.array(z.object({ east: finite, north: finite })).min(3).max(2000)).max(100).optional(),
          heightM: finite.positive().max(1000),
          heightSource: z.enum(["height", "levels", "estimated", "manual"]),
          hidden: z.boolean().optional(),
        })).max(3000),
      }).optional(),
    }).optional(),
    /** Comune dell'immobile; la zona climatica resta in projectSettings.contotermico. */
    comune: z.string().trim().max(80).optional(),
    provincia: z.string().trim().max(4).optional(),
    /** Progetto temporaneo: si cancella dall'archivio alla chiusura. */
    temporary: z.boolean().optional(),
    floorFinish: z.enum(["oak", "stone"]).optional(),
    /** Aspetto personalizzato per ID componente, indipendente dalle finiture di catalogo. */
    componentColors: z.record(id, z.string().regex(/^#[0-9a-fA-F]{6}$/)).optional(),
    createdAt: z.iso.datetime(),
    /** Impronta dei percorsi già controllati (`route-stamp`). */
    routeStamp: z.string().max(40).optional(),
    updatedAt: z.iso.datetime(),
    floors: z.array(floorSchema).min(1).max(30),
    walls: z.array(wallSchema).max(5000),
    rooms: z.array(roomSchema).max(1000),
    /** Scenari A/B dentro lo stesso progetto: impianti alternativi confrontabili. */
    scenarios: z
      .array(
        z.object({
          id,
          label: z.string().trim().min(1).max(100),
          approval: z
            .object({
              status: z.enum(["draft", "proposed", "approved", "rejected"]),
              by: z.string().trim().min(1).max(100).optional(),
              at: z.iso.datetime().optional(),
              note: z.string().trim().max(500).optional(),
            })
            .optional(),
        }),
      )
      .max(20)
      .default([]),
    /** Scenario attivo in sola lettura; null solo senza scenari (compatibilità file legacy). */
    activeScenarioId: id.nullable().default(null),
    /** Scenario marcato finale: preimpostato in dossier; null = nessuno. */
    finalScenarioId: id.nullable().default(null),
    /**
     * Commenti di revisione ancorati a progetto, stanza o impianto.
     * L'ancora orfana è ammessa in schema: il commento resta visibile con
     * etichetta "elemento rimosso", così un progetto valido non smette di
     * caricarsi dopo l'eliminazione dell'elemento ancorato.
     */
    comments: z
      .array(
        z.object({
          id,
          author: z.string().trim().min(1).max(100),
          text: z.string().trim().min(1).max(2000),
          createdAt: z.iso.datetime(),
          resolved: z.boolean().default(false),
          anchorKind: z.enum(["project", "room", "installation"]),
          anchorId: id.nullable().optional(),
        }),
      )
      .max(500)
      .default([]),
    installations: z
      .array(
        z.object({
          id,
          scenarioId: id.nullable().optional(),
          scenarioExclusions: z.array(id).max(20).optional(),
          name: z.string().trim().min(1).max(100),
          type: z.enum([
            "radiator",
            "ducted",
            "split",
            "vrv",
            "fanCoil",
            "floorHeating",
          ]),
          radiatorDeltaTK: finite.min(1).max(100).optional(),
          roomAirPoints: z
            .record(
              id,
              z.object({
                supply: z.number().int().min(1).max(100),
                return: z.number().int().min(1).max(100),
              }),
            )
            .optional(),
          roomIds: z.array(id).min(1).max(1000),
        }),
      )
      .max(2000)
      .default([]),
    openings: z
      .array(
        z.object({
          id,
          wallId: id,
          floorId: id,
          offsetM: finite.nonnegative(),
          widthM: finite.positive(),
          heightM: finite.positive(),
          type: z.enum(["door", "window"]),
          sillHeightM: finite.nonnegative().max(30).nullable().default(null),
          /** Porte: lato della cerniera e verso di apertura guardando dall'inizio alla fine della parete. */
          hinge: z.enum(["start", "end"]).optional(),
          swing: z.enum(["left", "right"]).optional(),
        }),
      )
      .max(2000),
    hvacSystems: z
      .array(
        z.object({
          id,
          type: z.enum(["split", "vrv", "ducted"]),
          installationId: id.optional(),
          name: z.string().trim().max(100).optional(),
          plenumSettings: z
            .object({
              maxBranchVelocityMs: finite.min(0.5).max(10),
              grouping: z.enum(["terminal", "point"]),
            })
            .optional(),
          manufacturer: z.string().max(100),
          productId: id,
          roomIds: z.array(id),
          capacityW: finite.positive().nullable(),
          genericMachine: manualDuctedMachineSchema.optional(),
          /** Ventilconvettore catalogo che alimenta questa distribuzione aeraulica. */
          fanCoilId: id.optional(),
          /** Macchine previste sugli stessi ambienti: il carico si divide. */
          plannedMachines: z.number().int().min(1).max(100).optional(),
          /** Attacco di ripresa dichiarato: serve al plenum di ripresa. */
          returnConnection: connectionDeclarationSchema.optional(),
          dataOrigin: z.enum(["catalog", "manual", "fanCoil"]).optional(),
          airflowM3h: finite.positive().nullable(),
          catalogVersion: z.string().max(100),
          indoorUnits: z.array(placement),
          outdoorUnit: outdoorUnitSchema.nullable().default(null),
          compatibilityStatus: z.enum(["verified", "unverifiable", "invalid"]),
          linearPlan: linearPlanSchema.nullable().default(null),
          decisionOrigin: z.enum(DECISION_ORIGINS).optional(),
        }),
      )
      .max(1000),
    equipmentDrafts: z
      .array(
        z.object({
          id,
          scenarioId: id.nullable().optional(),
          scenarioExclusions: z.array(id).max(20).optional(),
          roomId: id,
          floorId: id,
          position: pointSchema,
          type: z.enum(["radiator", "fanCoil", "split", "vrv"]),
        }),
      )
      .max(2000)
      .optional(),
    heatPumpDrafts: z
      .array(
        z.object({
          id,
          scenarioId: id.nullable().optional(),
          scenarioExclusions: z.array(id).max(20).optional(),
          floorId: id,
          position: pointSchema,
          terminalIds: z.array(id).max(2000).optional(),
        }),
      )
      .max(2000)
      .optional(),
    ductedDrafts: z
      .array(
        z.object({
          id,
          scenarioId: id.nullable().optional(),
          scenarioExclusions: z.array(id).max(20).optional(),
          installationId: id,
          roomId: id,
          floorId: id,
          position: pointSchema,
          kind: z.enum(["machine", "terminal"]),
          use: z.enum(["supply", "return"]),
          machineId: id.optional(),
        }),
      )
      .max(2000)
      .optional(),
    plenums: z.array(plenumSchema).max(1000).default([]),
    pillars: z.array(pillarSchema).max(2000).optional(),
    solids: z.array(solidSchema).max(5000).optional(),
    sketchLines: z.array(sketchLineSchema).max(20000).optional(),
    ducts: z.array(ductSchema).max(5000).optional(),
    /**
     * Prezzi quotati a mano sulla distinta materiali (chiave = mappingKey della
     * riga). Descrizione e prezzo unitario sostituiscono catalogo e codice
     * gestionale nell'export Danea.
     */
    quoteLines: z
      .array(
        z.object({
          key: z.string().min(1).max(500),
          description: z.string().max(500).optional(),
          unitPriceCents: z
            .number()
            .int()
            .nonnegative()
            .max(100_000_000)
            .nullable()
            .optional(),
        }),
      )
      .max(5000)
      .optional(),
    /**
     * Illuminazione (stima preliminare): apparecchi generici per stanza e
     * scelte per stanza. Campi opzionali, senza salto di versione: i file
     * vecchi non hanno luci progettate e il 3D usa i faretti decorativi.
     */
    lightingFixtures: z
      .array(
        z.object({
          id,
          roomId: id,
          floorId: id,
          position: pointSchema,
          elevationM: finite.positive().max(30),
          lumens: finite.positive().max(100_000),
          watts: finite.positive().max(10_000),
          /** Angolo a metà intensità (gradi); assente = apertura generica. */
          beamDeg: finite.min(5).max(180).optional(),
          /** Articolo di catalogo (id FANEU…); assente = apparecchio generico. */
          productId: id.optional(),
        }),
      )
      .max(2000)
      .optional(),
    lightingRooms: z
      .record(
        id,
        z.object({
          use: z.enum(roomTones).optional(),
          targetLux: finite.positive().max(5000).optional(),
          fixtureLumens: finite.positive().max(100_000).optional(),
          fixtureWatts: finite.positive().max(10_000).optional(),
          fixtureBeamDeg: finite.min(5).max(180).optional(),
          productId: id.optional(),
        }),
      )
      .optional(),
    hydronicSystems: z
      .array(
        z.object({
          id,
          installationId: id.optional(),
          name: z.string().min(1).max(100),
          productId: id,
          catalogVersion: z.string().max(100),
          roomIds: z.array(id).min(1).max(1000),
          fanCoilIds: z.array(id).max(2000),
          terminalIds: z.array(id).max(2000).optional(),
          operatingPointIndex: z.number().int().nonnegative().max(100),
          outdoorUnit: outdoorUnitSchema,
          pipeWaypoints: z
            .array(
              z.object({
                fanCoilId: id,
                points: z.array(pointSchema).max(100),
              }),
            )
            .max(2000)
            .optional(),
        }),
      )
      .max(1000)
      .optional(),
    radiators: z
      .array(
        placement.extend({
          elements: z.number().int().positive().max(500),
          outputW: finite.positive(),
          deltaTK: finite.positive(),
          family: z.string().max(100),
          manufacturer: z.string().max(100),
          finishes: z
            .object({
              bodyColorId: z.string().max(200).optional(),
              valveColorId: z.string().max(200).optional(),
              lockshieldColorId: z.string().max(200).optional(),
              pipeCoverColorId: z.string().max(200).optional(),
              catalogVersion: z.string().max(100).optional(),
            })
            .optional(),
        }),
      )
      .max(2000),
    fanCoils: z
      .array(
        placement.extend({
          mounting: z.enum(["wall", "ceiling"]),
          elevationM: finite.positive().max(30),
          operatingPointIndex: z.number().int().nonnegative().max(100),
          controllerId: id.nullable().default(null),
          controllerBoard: z.string().max(100).nullable().default(null),
          panelType: z
            .enum(["traditional", "rasomuro", "grilles-top", "grilles-90"])
            .nullable()
            .default(null),
          coverType: z.enum(["fixed", "adjustable"]).nullable().default(null),
          /** Canale telescopico di mandata: accessorio opzionale della posa a soffitto. */
          telescopicDuct: z.boolean().optional(),
          /** Colore delle griglie a profilo ricurvo della posa a soffitto (listino Innova). */
          grilleColor: z.enum(["grey", "white"]).optional(),
          /** Chiavi (codice o descrizione) degli accessori di installazione tolti dalla lista. */
          accessoriesOff: z.array(z.string().max(200)).max(100).optional(),
          /** Canalizzato posato senza taglia: si sceglie dopo aver collegato le bocchette. */
          sizePending: z.boolean().optional(),
        }),
      )
      .max(2000)
      .optional(),
    wallControls: z.array(wallControlSchema).max(2000).default([]),
    floorHeatingSystems: z
      .array(
        z
          .object({
            id,
            installationId: id,
            roomId: id,
            supplyTempC: finite.optional(),
            returnTempC: finite.optional(),
            indoorTempC: finite.optional(),
            pipeToSurfaceResistanceM2KperW: finite.optional(),
            activeAreaFraction: finite.optional(),
            pipeSpacingMm: finite.optional(),
            maxCircuitLengthM: finite.optional(),
            connectionLengthPerCircuitM: finite.optional(),
            maxSurfaceTempC: finite.optional(),
          })
          .refine(
            (value) =>
              value.supplyTempC === undefined ||
              value.returnTempC === undefined ||
              value.supplyTempC > value.returnTempC,
            {
              message:
                "La temperatura di mandata deve essere maggiore del ritorno.",
            },
          )
          .refine(
            (value) =>
              value.indoorTempC === undefined ||
              value.supplyTempC === undefined ||
              value.indoorTempC < value.supplyTempC,
            {
              message:
                "La temperatura interna deve essere minore della mandata.",
            },
          ),
      )
      .max(2000)
      .default([]),
    airTerminals: z
      .array(
        placement.extend({
          use: z.enum(["supply", "return"]),
          requiredAirflowM3h: finite.nonnegative(),
          availableAirflowM3h: finite.positive(),
          noiseDbA: finite.nonnegative().nullable(),
          theoreticalLengthM: finite.positive().nullable(),
          family: z.string().max(100),
          depthMm: finite.positive().nullable(),
          systemId: id.nullable(),
          pendingSystemId: id.optional(),
          pendingMachineId: id.optional(),
          mounting: z.enum(["wall", "ceiling", "unknown"]),
          /** A parete con la lunghezza in verticale (feritoie verticali). */
          wallVertical: z.boolean().optional(),
          ceilingBandId: id.optional(),
          ceilingEdge: z.number().int().min(0).max(3).optional(),
          shape: z.enum(["rectangle", "circle", "unknown"]),
          elevationM: finite.positive().max(30).nullable(),
          operatingPointIndex: z
            .number()
            .int()
            .nonnegative()
            .max(500)
            .nullable(),
          noiseUpperBoundDbA: finite.nonnegative().nullable(),
          noiseLabel: z.string().max(50),
          pressureDropPa: finite.nonnegative().nullable(),
          throwM: finite.nonnegative().nullable(),
          openingMm: finite.nullable(),
          pointIndex: z.number().int().nonnegative().max(100).nullable(),
          unitIndex: z.number().int().nonnegative().max(1000).nullable(),
          legacyUnverified: z.boolean().default(false),
          commercialOptions: terminalCommercialOptionsSchema.optional(),
          decisionOrigin: z
            .enum(["calculated", "suggested", "confirmed", "manual"])
            .default("calculated"),
          style: z.string().max(100).default(""),
          color: z.string().max(100).default(""),
          finish: z.string().max(100).default(""),
          productCode: z.string().max(100).default(""),
          plenumId: id.nullable().default(null),
          proposalId: z.string().max(200).optional(),
          manualDimensions: z.boolean().optional(),
        }),
      )
      .max(2000),
    projectSettings: z.object({
      radiatorDeltaTK: finite.min(1).max(100),
      defaultHeightM: finite.positive().max(30),
      defaultCeilingHeightM: finite.positive().max(30).optional(),
      internalWallThicknessM: finite.min(0.01).max(2),
      externalWallThicknessM: finite.min(0.01).max(2).default(0.5),
      coefficientWm3: finite.positive().default(37),
      maxNoiseDbA: z.literal(37),
      dimensionMode: z.enum(DIMENSION_MODES).default("internal"),
      /** Mostra il riepilogo dei controlli prima di esportare; `false` lo salta per questo progetto. */
      exportChecksEnabled: z.boolean().optional(),
      /** Metodo di calcolo termico: convenzionale (default, storico) o beta UNI 12831. */
      thermalMethod: z
        .enum(["conventional", "uni12831-beta"])
        .default("conventional"),
      thermalBeta: thermalBetaSchema.default({ ...DEFAULT_THERMAL_BETA }),
      seasonalAssumptions: seasonalAssumptionsSchema.default({
        ...DEFAULT_SEASONAL_ASSUMPTIONS,
      }),
      contotermico: contotermicoSchema.default({
        ...DEFAULT_CONTOTERMINO,
      }),
    }),
    catalogVersions: z
      .record(z.string().max(100), z.string().max(100))
      .refine((value) => Object.keys(value).length <= 200, {
        message: "Troppe versioni di catalogo.",
      }),
    sourceFilesMetadata: z
      .array(
        z.object({
          id,
          filename: z.string().max(255),
          mimeType: z.string().max(100),
          sizeBytes: z.number().int().nonnegative(),
          importedAt: z.iso.datetime(),
          floorId: id,
          sourceType: z.enum(["raster", "pdf", "dxf", "dwg"]),
          originalDataUrl: z
            .string()
            .max(45_000_000)
            .regex(/^data:[^;]*;base64,/)
            .optional(),
        }),
      )
      .max(100),
  })
  .superRefine((p, ctx) => {
    const groups = [
      p.floors,
      p.walls,
      p.rooms,
      p.openings,
      p.hvacSystems,
      p.radiators,
      p.fanCoils ?? [],
      p.wallControls ?? [],
      p.floorHeatingSystems ?? [],
      p.airTerminals,
      p.plenums,
      p.pillars ?? [],
      p.solids ?? [],
      p.sketchLines ?? [],
      p.ducts ?? [],
      p.hydronicSystems ?? [],
      p.hydronicSystems?.map((s) => s.outdoorUnit) ?? [],
      p.hvacSystems.flatMap((s) => s.indoorUnits),
      p.hvacSystems.map((s) => s.outdoorUnit).filter((unit) => unit !== null),
      p.ductedDrafts ?? [],
      p.heatPumpDrafts ?? [],
      p.equipmentDrafts ?? [],
      p.scenarios,
      p.comments,
    ];
    const ids = groups.flat().map((e) => e.id);
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: "custom", message: "Identificativi duplicati" });
    const floors = new Set(p.floors.map((f) => f.id));
    for (const draft of p.heatPumpDrafts ?? []) {
      if (!floors.has(draft.floorId))
        ctx.addIssue({
          code: "custom",
          message: "Pompa da configurare senza piano coerente",
        });
    }
    const walls = new Map(p.walls.map((w) => [w.id, w]));
    const rooms = new Map(p.rooms.map((r) => [r.id, r]));
    for (const wall of p.walls)
      for (const side of [wall.drywall, wall.drywall?.otherSide].filter(
        (value) => value !== undefined,
      ))
        if (!rooms.get(side.roomId)?.wallIds.includes(wall.id))
          ctx.addIssue({
            code: "custom",
            message: "Cartongesso senza una stanza adiacente coerente",
          });
    for (const draft of p.equipmentDrafts ?? []) {
      if (rooms.get(draft.roomId)?.floorId !== draft.floorId)
        ctx.addIssue({
          code: "custom",
          message: "Apparecchio da configurare senza ambiente o piano coerente",
        });
    }
    const installations = new Map(
      p.installations.map((item) => [item.id, item]),
    );
    const scenarioIds = new Set(p.scenarios.map((s) => s.id));
    if (scenarioIds.size !== p.scenarios.length)
      ctx.addIssue({
        code: "custom",
        message: "Scenari con identificativi duplicati",
      });
    if (p.activeScenarioId !== null && !scenarioIds.has(p.activeScenarioId))
      ctx.addIssue({
        code: "custom",
        message: "Scenario attivo inesistente",
      });
    if (p.finalScenarioId !== null && !scenarioIds.has(p.finalScenarioId))
      ctx.addIssue({
        code: "custom",
        message: "Scenario finale inesistente",
      });
    for (const comment of p.comments) {
      // Solo la forma dell'ancora è obbligatoria: un'ancora orfana (stanza o
      // impianto eliminato) resta ammessa, mai un caricamento bloccato.
      if (comment.anchorKind === "project" && comment.anchorId != null)
        ctx.addIssue({
          code: "custom",
          message: "Commento ancorato al progetto con elemento incoerente",
        });
      if (comment.anchorKind !== "project" && !comment.anchorId)
        ctx.addIssue({
          code: "custom",
          message: "Commento senza elemento di ancoraggio",
        });
    }
    for (const installation of p.installations)
      if (
        installation.scenarioId != null &&
        !scenarioIds.has(installation.scenarioId)
      )
        ctx.addIssue({
          code: "custom",
          message: "Impianto associato a uno scenario inesistente",
        });
    for (const installation of p.installations) {
      const exclusions = installation.scenarioExclusions ?? [];
      for (const excludedId of exclusions)
        if (!scenarioIds.has(excludedId))
          ctx.addIssue({
            code: "custom",
            message: "Impianto escluso da uno scenario inesistente",
          });
      if (new Set(exclusions).size !== exclusions.length)
        ctx.addIssue({
          code: "custom",
          message: "Impianto con scenari esclusi duplicati",
        });
      if (
        installation.scenarioId != null &&
        exclusions.includes(installation.scenarioId)
      )
        ctx.addIssue({
          code: "custom",
          message:
            "Impianto escluso dallo stesso scenario a cui è assegnato",
        });
    }
    for (const system of p.hydronicSystems ?? [])
      if (
        system.installationId !== undefined &&
        !installations.has(system.installationId)
      )
        ctx.addIssue({
          code: "custom",
          message: "Sistema idronico associato a un impianto inesistente",
        });
    // Comando a parete: impianto (ducted/idronico), stanza servita, muro
    // della stanza e sistema specifico coerenti.
    for (const control of p.wallControls ?? []) {
      const installation = installations.get(control.installationId);
      const room = rooms.get(control.roomId);
      const systemsValid = control.systemIds.every((systemId) => {
        const system =
          p.hvacSystems.find((s) => s.id === systemId) ??
          p.hydronicSystems?.find((s) => s.id === systemId);
        return (
          system &&
          (system.installationId === undefined ||
            system.installationId === control.installationId)
        );
      });
      if (
        !installation ||
        !["ducted", "fanCoil", "radiator"].includes(installation.type) ||
        !room ||
        room.floorId !== control.floorId ||
        !installation.roomIds.includes(control.roomId) ||
        (control.wallId !== null && !room.wallIds.includes(control.wallId)) ||
        !systemsValid ||
        new Set(control.systemIds).size !== control.systemIds.length
      )
        ctx.addIssue({
          code: "custom",
          message: "Comando a parete associato a un impianto incoerente",
        });
      if (control.wallId && walls.get(control.wallId)?.floorId !== control.floorId)
        ctx.addIssue({
          code: "custom",
          message: "Comando a parete senza muro coerente",
        });
    }
    // Pavimento radiante: impianto dedicato che serve la stanza della riga.
    for (const row of p.floorHeatingSystems ?? []) {
      const installation = installations.get(row.installationId);
      const room = rooms.get(row.roomId);
      if (
        !installation ||
        installation.type !== "floorHeating" ||
        !room ||
        !installation.roomIds.includes(row.roomId)
      )
        ctx.addIssue({
          code: "custom",
          message: "Pavimento radiante associato a un impianto incoerente",
        });
    }
    for (const draft of [
      ...(p.equipmentDrafts ?? []),
      ...(p.heatPumpDrafts ?? []),
      ...(p.ductedDrafts ?? []),
    ])
      if (draft.scenarioId != null && !scenarioIds.has(draft.scenarioId))
        ctx.addIssue({
          code: "custom",
          message: "Elemento da configurare associato a uno scenario inesistente",
        });
    for (const draft of [
      ...(p.equipmentDrafts ?? []),
      ...(p.heatPumpDrafts ?? []),
      ...(p.ductedDrafts ?? []),
    ]) {
      const exclusions = draft.scenarioExclusions ?? [];
      for (const excludedId of exclusions)
        if (!scenarioIds.has(excludedId))
          ctx.addIssue({
            code: "custom",
            message:
              "Elemento da configurare escluso da uno scenario inesistente",
          });
      if (new Set(exclusions).size !== exclusions.length)
        ctx.addIssue({
          code: "custom",
          message: "Elemento da configurare con scenari esclusi duplicati",
        });
      if (
        draft.scenarioId != null &&
        exclusions.includes(draft.scenarioId)
      )
        ctx.addIssue({
          code: "custom",
          message:
            "Elemento da configurare escluso dallo stesso scenario a cui è assegnato",
        });
    }
    for (const draft of p.ductedDrafts ?? []) {
      const installation = installations.get(draft.installationId);
      if (
        installation?.type !== "ducted" ||
        // La macchina può stare in una stanza non servita dall'impianto.
        (draft.kind !== "machine" &&
          !installation.roomIds.includes(draft.roomId)) ||
        rooms.get(draft.roomId)?.floorId !== draft.floorId
      )
        ctx.addIssue({
          code: "custom",
          message:
            "Elemento da configurare senza impianto, stanza o piano coerenti",
        });
    }
    for (const terminal of p.airTerminals) {
      if (!terminal.installationId) continue;
      const installation = installations.get(terminal.installationId);
      const system = p.hvacSystems.find((s) => s.id === terminal.systemId);
      if (
        installation?.type !== "ducted" ||
        !installation.roomIds.includes(terminal.roomId) ||
        (system && system.installationId !== terminal.installationId)
      )
        ctx.addIssue({
          code: "custom",
          message: "Bocchetta associata a un impianto incoerente",
        });
    }
    if (installations.size !== p.installations.length)
      ctx.addIssue({
        code: "custom",
        message: "Impianti con identificativi duplicati",
      });
    for (const installation of p.installations) {
      if (
        new Set(installation.roomIds).size !== installation.roomIds.length ||
        installation.roomIds.some((roomId) => !rooms.has(roomId))
      )
        ctx.addIssue({
          code: "custom",
          message: "Stanze dell’impianto non valide",
        });
    }
    for (const [type, devices] of [
      ["radiator", p.radiators],
      ["fanCoil", p.fanCoils ?? []],
      ["ducted", p.hvacSystems.filter((s) => s.type === "ducted")],
      ["split", p.hvacSystems.filter((s) => s.type === "split")],
      ["vrv", p.hvacSystems.filter((s) => s.type === "vrv")],
    ] as const) {
      for (const device of devices) {
        if (!device.installationId) continue;
        const installation = installations.get(device.installationId);
        const roomIds = "roomIds" in device ? device.roomIds : [device.roomId];
        if (
          !installation ||
          installation.type !== type ||
          roomIds.some((roomId) => !installation.roomIds.includes(roomId))
        )
          ctx.addIssue({
            code: "custom",
            message:
              "Apparecchio associato a un impianto di tipo o stanze incoerenti",
          });
      }
    }
    for (const e of [
      ...p.walls,
      ...p.rooms,
      ...p.openings,
      ...p.radiators,
      ...(p.fanCoils ?? []),
      ...(p.wallControls ?? []),
      ...p.airTerminals,
      ...p.plenums,
      ...(p.pillars ?? []),
      ...(p.solids ?? []),
      ...(p.sketchLines ?? []),
      ...p.sourceFilesMetadata,
    ])
      if (!floors.has(e.floorId))
        ctx.addIssue({ code: "custom", message: "Piano inesistente" });
    for (const r of p.rooms)
      if (r.wallIds.some((wid) => walls.get(wid)?.floorId !== r.floorId))
        ctx.addIssue({ code: "custom", message: "Muri stanza incoerenti" });
    for (const room of p.rooms) {
      if (
        room.roof &&
        (!room.wallIds.includes(room.roof.ridgeWallId) ||
          room.roof.ridgeHeightM <= room.heightM)
      )
        ctx.addIssue({
          code: "custom",
          message:
            "Tetto: colmo superiore alla gronda e parete di riferimento necessari",
        });
      if (
        new Set(room.ceilingBands?.map((b) => b.id)).size !==
        (room.ceilingBands?.length ?? 0)
      )
        ctx.addIssue({
          code: "custom",
          message: "Fasce del controsoffitto duplicate",
        });
      for (const band of room.ceilingBands ?? [])
        if (
          !room.wallIds.includes(band.wallId) ||
          band.elevationM >= (room.ceilingHeightM ?? room.heightM)
        )
          ctx.addIssue({
            code: "custom",
            message: "Fascia del controsoffitto senza parete o quota coerente",
          });
    }
    for (const terminal of p.airTerminals)
      if (
        terminal.ceilingBandId &&
        (terminal.mounting !== "wall" ||
          terminal.wallId ||
          terminal.ceilingEdge === undefined ||
          !rooms
            .get(terminal.roomId)
            ?.ceilingBands?.some((b) => b.id === terminal.ceilingBandId))
      )
        ctx.addIssue({
          code: "custom",
          message: "Bocchetta senza fronte del controsoffitto coerente",
        });
    for (const o of p.openings)
      if (walls.get(o.wallId)?.floorId !== o.floorId)
        ctx.addIssue({ code: "custom", message: "Apertura senza muro" });
    for (const e of [
      ...p.radiators,
      ...(p.fanCoils ?? []),
      ...p.airTerminals,
      ...p.hvacSystems.flatMap((s) => s.indoorUnits),
    ]) {
      if (rooms.get(e.roomId)?.floorId !== e.floorId)
        ctx.addIssue({ code: "custom", message: "Apparecchio senza stanza" });
      if (e.wallId && walls.get(e.wallId)?.floorId !== e.floorId)
        ctx.addIssue({ code: "custom", message: "Apparecchio senza muro" });
    }
    for (const s of p.hvacSystems) {
      if ((s.type === "split" || s.type === "vrv") && !s.roomIds.length)
        ctx.addIssue({
          code: "custom",
          message:
            s.type === "vrv"
              ? "Sistema VRV senza stanza"
              : "Sistema split senza stanza",
        });
      if (
        (s.genericMachine || s.dataOrigin === "manual") &&
        s.type !== "ducted"
      )
        ctx.addIssue({
          code: "custom",
          message: "Macchina manuale ammessa solo nel sistema canalizzato",
        });
      if (s.dataOrigin === "manual" && !s.genericMachine)
        ctx.addIssue({
          code: "custom",
          message: "Dati macchina manuale mancanti",
        });
      if (!s.genericMachine && s.capacityW === null)
        ctx.addIssue({
          code: "custom",
          message: "Potenza del sistema di catalogo mancante",
        });
      if (s.roomIds.some((rid) => !rooms.has(rid)))
        ctx.addIssue({
          code: "custom",
          message: "Sistema con stanza inesistente",
        });
    }
    const airOwners = new Set<string>();
    for (const s of p.hvacSystems) {
      if (!s.fanCoilId) continue;
      if (
        s.type !== "ducted" ||
        !(p.fanCoils ?? []).some((unit) => unit.id === s.fanCoilId)
      )
        ctx.addIssue({
          code: "custom",
          message:
            "Distribuzione aeraulica senza ventilconvettore o tipo sistema coerenti",
        });
      if (airOwners.has(s.fanCoilId))
        ctx.addIssue({
          code: "custom",
          message: "Ventilconvettore collegato a più distribuzioni aerauliche",
        });
      airOwners.add(s.fanCoilId);
    }
    for (const t of p.airTerminals)
      if (
        t.systemId &&
        !p.hvacSystems.some(
          (s) =>
            s.id === t.systemId &&
            s.type === "ducted" &&
            s.roomIds.includes(t.roomId),
        )
      )
        ctx.addIssue({
          code: "custom",
          message: "Terminale senza sistema canalizzato coerente",
        });
    const plenumIds = new Map(p.plenums.map((pl) => [pl.id, pl]));
    for (const terminal of p.airTerminals)
      if (
        terminal.pendingSystemId &&
        (terminal.systemId ||
          !p.hvacSystems.some(
            (system) =>
              system.id === terminal.pendingSystemId &&
              system.type === "ducted" &&
              (system.roomIds.includes(terminal.roomId) ||
                system.indoorUnits.some(
                  (unit) => unit.floorId === terminal.floorId,
                )),
          ))
      )
        ctx.addIssue({
          code: "custom",
          message:
            "Punto bocchetta in attesa senza macchina di destinazione coerente",
        });
    const plenumUses = new Set<string>();
    for (const pl of p.plenums) {
      const system = p.hvacSystems.find((s) => s.id === pl.systemId);
      if (pl.systemId && (!system || system.type !== "ducted"))
        ctx.addIssue({
          code: "custom",
          message: "Plenum senza sistema canalizzato coerente",
        });
      const useKey = `${pl.attachmentId ?? pl.systemId}:${pl.use}`;
      if (
        (pl.attachmentId || pl.attachmentId === undefined) &&
        plenumUses.has(useKey)
      )
        ctx.addIssue({
          code: "custom",
          message: "Due plenums dello stesso lato sulla stessa macchina",
        });
      plenumUses.add(useKey);
      if (pl.directTerminalId) {
        const direct = p.airTerminals.find(
          (item) => item.id === pl.directTerminalId,
        );
        const machineOwner = p.hvacSystems.some((item) =>
          item.indoorUnits.some((unit) => unit.id === pl.attachmentId),
        );
        if (
          !direct ||
          !machineOwner ||
          direct.systemId !== pl.systemId ||
          direct.floorId !== pl.floorId ||
          direct.use !== pl.use ||
          direct.plenumId !== pl.id
        )
          ctx.addIssue({
            code: "custom",
            message: "Bocchetta diretta del plenum non coerente",
          });
      }
      if (pl.attachmentId) {
        const owner =
          p.airTerminals.find((t) => t.id === pl.attachmentId) ??
          p.hvacSystems
            .flatMap((s) => s.indoorUnits)
            .find((u) => u.id === pl.attachmentId);
        if (
          !owner ||
          owner.floorId !== pl.floorId ||
          ("use" in owner
            ? owner.use !== pl.use || owner.systemId !== pl.systemId
            : // La macchina ha un plenum per lato: mandata o ripresa.
              !system?.indoorUnits.some((u) => u.id === owner.id))
        )
          ctx.addIssue({
            code: "custom",
            message: "Collegamento plenum non coerente",
          });
      }
      if (
        pl.roomId &&
        pl.systemId &&
        !system?.roomIds.includes(pl.roomId) &&
        !system?.indoorUnits.some((unit) => unit.roomId === pl.roomId)
      )
        ctx.addIssue({
          code: "custom",
          message: "Plenum in stanza non servita dal sistema",
        });
      if (pl.roomId && rooms.get(pl.roomId)?.floorId !== pl.floorId)
        ctx.addIssue({ code: "custom", message: "Piano plenum incoerente" });
    }
    for (const t of p.airTerminals) {
      const body = t.plenumId ? plenumIds.get(t.plenumId) : undefined;
      if (
        t.plenumId &&
        (body?.systemId !== t.systemId ||
          body?.floorId !== t.floorId ||
          body?.use !== t.use ||
          (body?.attachmentId != null &&
            body.attachmentId !== t.id &&
            body?.directTerminalId !== t.id))
      )
        ctx.addIssue({
          code: "custom",
          message: "Terminale senza plenum coerente",
        });
    }
    for (const duct of p.ducts ?? []) {
      const plenum = plenumIds.get(duct.plenumId);
      const terminal = p.airTerminals.find((t) => t.id === duct.terminalId);
      if (
        !plenum ||
        plenum.systemId !== duct.systemId ||
        (duct.terminalId &&
          (!terminal ||
            terminal.systemId !== duct.systemId ||
            terminal.plenumId !== duct.plenumId ||
            terminal.floorId !== plenum.floorId)) ||
        // La bocchetta diretta non ha flessibili: il corpo del plenum la
        // contiene già.
        (terminal &&
          terminal.plenumId &&
          plenumIds.get(terminal.plenumId)?.directTerminalId === terminal.id)
      )
        ctx.addIssue({
          code: "custom",
          message: "Canale con collegamenti incoerenti",
        });
    }
    for (const room of p.rooms)
      if (room.ceilingHeightM !== null && room.ceilingHeightM >= room.heightM)
        ctx.addIssue({
          code: "custom",
          message: "Controsoffitto non inferiore all'altezza della stanza",
        });
    for (const system of p.hvacSystems)
      if (system.outdoorUnit && !floors.has(system.outdoorUnit.floorId))
        ctx.addIssue({
          code: "custom",
          message: "Unità esterna split/VRV/canalizzato senza piano coerente",
        });
    for (const system of p.hydronicSystems ?? []) {
      if (
        !floors.has(system.outdoorUnit.floorId) ||
        system.roomIds.some((rid) => !rooms.has(rid)) ||
        system.fanCoilIds.some(
          (fid) =>
            !p.fanCoils?.some(
              (u) => u.id === fid && system.roomIds.includes(u.roomId),
            ),
        )
      )
        ctx.addIssue({
          code: "custom",
          message: "Collegamenti impianto idronico incoerenti",
        });
    }
  });

export type Point = z.infer<typeof pointSchema>;
export type Wall = z.infer<typeof wallSchema>;
export type Room = z.infer<typeof roomSchema>;
export type Floor = z.infer<typeof floorSchema>;
export type Project = z.infer<typeof projectSchema>;
export type Selection = { kind: "room" | "wall" | "device"; id: string };
