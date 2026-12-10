import { z } from "zod";
import { sourceMetadataSchema } from "./radiator-schema";
import { airAirContoTermicoSchema } from "./conto-termico-schema";
export const dischargeConnectionSchema = z.object({
  connectionWidthMm: z.number().positive(),
  connectionHeightMm: z.number().positive(),
  dimensionBasis: z.enum(["ductOpening", "flangeMountingSpan"]),
  clearOpeningWidthMm: z.number().positive().nullable(),
  clearOpeningHeightMm: z.number().positive().nullable(),
  collarDepthMm: z.number().positive().nullable(),
  flangeOuterWidthMm: z.number().positive().nullable(),
  flangeOuterHeightMm: z.number().positive().nullable(),
  holePattern: z
    .object({
      diameterMm: z.number().positive(),
      horizontalPitchMm: z.number().positive(),
      horizontalCount: z.number().int().positive(),
      rows: z.number().int().positive(),
      verticalPitchMm: z.number().positive().nullable(),
    })
    .nullable(),
  drawingReference: z.string().min(1),
  conditions: z.string().min(1),
  sourceMetadata: sourceMetadataSchema,
});
export type DischargeConnection = z.infer<typeof dischargeConnectionSchema>;
export const hvacProductSchema = z
  .object({
    id: z.string().min(1),
    manufacturer: z.enum(["Daikin", "Mitsubishi Electric", "Gree"]),
    family: z.string().min(1),
    kind: z.enum(["split", "ducted"]),
    indoorModel: z.string().min(1),
    outdoorModel: z.string().nullable(),
    coolingCapacityW: z.number().positive(),
    heatingCapacityW: z.number().positive().nullable(),
    airflowOptions: z.array(
      z.object({ label: z.string(), airflowM3h: z.number().positive() }),
    ),
    defaultAirflowIndex: z.number().int().nonnegative().nullable(),
    staticPressurePa: z.number().nonnegative().nullable(),
    staticPressureOptionsPa: z.array(z.number().nonnegative()),
    widthMm: z.number().positive().nullable(),
    heightMm: z.number().positive().nullable(),
    depthMm: z.number().positive().nullable(),
    dischargeConnection: dischargeConnectionSchema.nullable().optional(),
    pairingVerified: z.boolean(),
    availability: z.enum(["published", "archived", "unknown"]),
    technicalNotes: z.string(),
    sourceMetadata: sourceMetadataSchema,
    // shortcut: campi energetici FASE I1 + blocco contoTermico (dati dichiarati CT 3.0) a mano in hvac.json da energy-recovery (vrv-canalizzati ducted); scripts/catalog-import/hvac.ts li perderebbe in rigenerazione, riapplicarli finché l'import non li produce.
    eer: z.number().positive().nullable().default(null),
    cop: z.number().positive().nullable().default(null),
    seer: z.number().positive().nullable().default(null),
    scop: z.number().positive().nullable().default(null),
    inputCoolingW: z.number().positive().nullable().default(null),
    inputHeatingW: z.number().positive().nullable().default(null),
    contoTermico: airAirContoTermicoSchema.nullable().optional(),
  })
  .superRefine((p, ctx) => {
    if (
      p.defaultAirflowIndex !== null &&
      !p.airflowOptions[p.defaultAirflowIndex]
    )
      ctx.addIssue({
        code: "custom",
        message: "Portata di calcolo non presente nel catalogo",
      });
    if (p.pairingVerified && !p.outdoorModel)
      ctx.addIssue({
        code: "custom",
        message: "Abbinamento dichiarato senza unità esterna",
      });
  });
export const hvacCatalogSchema = z
  .object({
    version: z.string().min(1),
    products: z.array(hvacProductSchema).min(1),
  })
  .superRefine((c, ctx) => {
    if (new Set(c.products.map((p) => p.id)).size !== c.products.length)
      ctx.addIssue({ code: "custom", message: "Prodotti HVAC duplicati" });
  });
export type HvacProduct = z.infer<typeof hvacProductSchema>;
