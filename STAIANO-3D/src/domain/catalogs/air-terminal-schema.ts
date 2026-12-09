import { z } from "zod";
import { httpsUrlSchema, sourceMetadataSchema } from "./radiator-schema";
export const operatingPointSchema = z.object({
  airflowM3h: z.number().positive(),
  airflowPerMeterM3h: z.number().positive().nullable(),
  velocityMs: z.number().nonnegative().nullable(),
  pressureDropPa: z.number().nonnegative().nullable(),
  throwM: z.number().nonnegative().nullable(),
  noiseDbA: z.number().nonnegative().nullable(),
  noiseUpperBoundDbA: z.number().nonnegative().nullable(),
  noiseLabel: z.string(),
  referenceLengthM: z.number().positive().nullable(),
  quality: z.enum(["valid", "review"]).default("valid"),
  qualityNote: z.string().nullable().default(null),
  openingMm: z.number().finite().nullable().optional(),
  use: z.enum(["supply", "return", "transfer"]).optional(),
  settingCode: z.string().min(1).optional(),
});
export const airTerminalVariantSchema = z.object({
  id: z.string().min(1),
  widthMm: z.number().positive().nullable(),
  heightMm: z.number().positive().nullable(),
  depthMm: z.number().positive().nullable(),
  lengthMm: z.number().positive().nullable(),
  slotWidthMm: z.number().positive().nullable(),
  slotCount: z.number().int().positive().nullable(),
  commercialLengthsMm: z.array(z.number().positive()),
  effectiveAreaM2: z.number().positive().nullable(),
  operatingPoints: z.array(operatingPointSchema),
  nominalDiameterMm: z.number().positive().optional(),
  originalDimensionsMm: z.record(z.string(), z.number().finite()).optional(),
  publishedAirflowRangeM3h: z
    .tuple([z.number().nonnegative(), z.number().positive()])
    .refine(([low, high]) => low <= high)
    .optional(),
  faceWidthMm: z.number().positive().nullable().optional(),
  faceHeightMm: z.number().positive().nullable().optional(),
  bodyDepthMm: z.number().positive().nullable().optional(),
  modelCode: z.string().min(1).optional(),
  modelCodes: z.array(z.string().min(1)).optional(),
  dimensionNote: z.string().optional(),
  dimensionDrawing: z
    .object({
      localPath: z.string().startsWith("/catalog-assets/"),
      sourceUrl: httpsUrlSchema,
      sha256: z.string().length(64),
      caption: z.string().min(1),
    })
    .optional(),
  connectionDiameterMm: z.number().positive().nullable().optional(),
  connectionDiametersMm: z.array(z.number().positive()).optional(),
});
export const airTerminalFamilySchema = z.object({
  manufacturer: z.string().min(1),
  familyCode: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  type: z.enum(["linear", "grille", "diffuser", "valve"]),
  mountingType: z.string(),
  use: z.array(z.enum(["supply", "return", "transfer"])).min(1),
  isLinearPerMeter: z.boolean(),
  linearFaceLengthOffsetMm: z.number().nonnegative().optional(),
  image: z.string().startsWith("/catalog/").nullable(),
  operatingConditions: z.string(),
  variants: z.array(airTerminalVariantSchema).min(1),
  sourceMetadata: sourceMetadataSchema,
  supportingSources: z
    .array(z.object({ sourceMetadata: sourceMetadataSchema }))
    .optional(),
  mountings: z.array(z.enum(["wall", "ceiling"])).optional(),
  shape: z.enum(["rectangle", "circle"]).optional(),
  geometryNote: z.string().optional(),
  modelCodes: z.array(z.string().min(1)).optional(),
  modelCodeFaceOffsetsMm: z
    .record(
      z.string().min(1),
      z.object({
        widthMm: z.number().finite(),
        heightMm: z.number().finite(),
      }),
    )
    .optional(),
  finishes: z.array(z.string().min(1)).optional(),
  frameOptions: z.array(z.string().min(1)).optional(),
  closureOptions: z.array(z.string().min(1)).optional(),
  selectionStatus: z
    .enum(["verified", "partial", "dimensions-only"])
    .optional(),
});
export const airTerminalCatalogSchema = z
  .object({
    version: z.string().min(1),
    families: z.array(airTerminalFamilySchema).min(1),
  })
  .superRefine((c, ctx) => {
    const ids = c.families.flatMap((f) => f.variants.map((v) => v.id));
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: "custom", message: "Varianti terminali duplicate" });
    if (new Set(c.families.map((f) => f.familyCode)).size !== c.families.length)
      ctx.addIssue({ code: "custom", message: "Famiglie terminali duplicate" });
    for (const f of c.families) {
      if (f.linearFaceLengthOffsetMm !== undefined && !f.isLinearPerMeter)
        ctx.addIssue({
          code: "custom",
          message: "Lo sbordo del fronte è valido solo per terminali lineari.",
        });
      for (const v of f.variants)
        if (
          f.isLinearPerMeter &&
          (!v.commercialLengthsMm.length ||
            v.operatingPoints.some((p) => p.airflowPerMeterM3h === null))
        )
          ctx.addIssue({
            code: "custom",
            message: "Dati lineari per metro mancanti",
          });
    }
  });
export type OperatingPoint = z.infer<typeof operatingPointSchema>;
export type AirTerminalVariant = z.infer<typeof airTerminalVariantSchema>;
export type AirTerminalFamily = z.infer<typeof airTerminalFamilySchema>;
