import { z } from "zod";
import snapshot from "../../../catalog-data/generated/fan-europe-lighting.json" with { type: "json" };

/**
 * Apparecchi di illuminazione generale del catalogo pubblico FAN Europe Intec
 * Indoor 2026 (`scripts/catalog-import/fan-europe-lighting.py`). Solo i dati che
 * il PDF scrive: flusso e potenza obbligatori, angolo del fascio null se non
 * pubblicato. Ingombri, CCT, CRI e fotometria IES non sono acquisiti.
 */
const luminaireSchema = z.object({
  id: z.string().regex(/^FANEU\d{8}$/),
  code: z.string().min(1),
  ean: z
    .string()
    .regex(/^\d{13}$/)
    .nullable(),
  family: z.string().nullable(),
  category: z.enum(["recessed", "surface"]),
  lumens: z.number().positive(),
  watts: z.number().positive(),
  beamDeg: z.number().min(5).max(180).nullable(),
  sourceMetadata: z.object({
    manufacturer: z.string(),
    sourceUrl: z.string().startsWith("https://"),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    page: z.number().int().positive(),
  }),
});

export type Luminaire = z.infer<typeof luminaireSchema>;

export const luminaireCatalog = z
  .object({
    manufacturer: z.string(),
    sourceSha256: z.string(),
    products: z.array(luminaireSchema),
  })
  .parse(snapshot);

const byId = new Map(luminaireCatalog.products.map((item) => [item.id, item]));
export const luminaireById = (id: string): Luminaire | undefined =>
  byId.get(id);

export const luminaireCategoryLabels: Record<Luminaire["category"], string> = {
  recessed: "Incasso",
  surface: "Faretto, plafoniera, binario",
};
