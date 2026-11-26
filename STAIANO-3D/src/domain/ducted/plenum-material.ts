import type { Plenum } from "@/schemas/project";

export type PlenumMaterial = NonNullable<Plenum["material"]>;

/**
 * Materiale di serie del corpo: la mandata si isola (aria fredda e condensa),
 * la ripresa no e resta in lamiera zincata. È una proposta, non un vincolo:
 * l'operatore può scegliere l'altro materiale nella scheda del plenum.
 */
export function defaultPlenumMaterial(
  use: Plenum["use"],
): PlenumMaterial {
  return use === "return" ? "galvanized" : "insulated";
}

/** Materiale effettivo: quello scelto, altrimenti quello di serie per il lato. */
export function plenumMaterial(
  plenum: Pick<Plenum, "use"> & { material?: Plenum["material"] },
): PlenumMaterial {
  return plenum.material ?? defaultPlenumMaterial(plenum.use);
}
