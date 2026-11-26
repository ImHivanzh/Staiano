/** Famiglie lineari a feritoie: Ecoclima le chiama diffusori, in cantiere sono bocchette. */
const SLOT_FAMILIES = /^(EDLS|EDLH|EDFL|EBL|EBV|EBA|EBIA)/;
const GRILLE_FAMILIES = /^EG/;

function articleNoun(familyCode: string): string {
  const code = familyCode.toUpperCase();
  if (SLOT_FAMILIES.test(code)) return "BOCCHETTA";
  if (GRILLE_FAMILIES.test(code)) return "GRIGLIA";
  if (code.startsWith("ED")) return "DIFFUSORE";
  return "BOCCHETTA";
}

const mm = (value: number) => String(Math.round(value));

/**
 * Descrizione compatta per l'import nei gestionali (Danea, EasyFatt):
 * `ECOCLIMA EDLSB20-FB BOCCHETTA DI MANDATA FER.1 20MM L.2000`.
 * Il modello è sempre il codice articolo scelto, mai dedotto dalla famiglia.
 */
export function compactTerminalDescription(input: {
  familyCode: string;
  use: "supply" | "return";
  modelCode?: string | null;
  slotCount?: number | null;
  slotWidthMm?: number | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  diameterMm?: number | null;
}): string {
  const details: string[] = [];
  if (input.slotCount)
    details.push(
      `FER.${input.slotCount}${input.slotWidthMm ? ` ${mm(input.slotWidthMm)}MM` : ""}`,
    );
  if (input.lengthMm) details.push(`L.${mm(input.lengthMm)}`);
  else if (input.widthMm && input.heightMm)
    details.push(`${mm(input.widthMm)}X${mm(input.heightMm)}MM`);
  else if (input.diameterMm) details.push(`Ø${mm(input.diameterMm)}MM`);
  return [
    "ECOCLIMA",
    input.modelCode ?? input.familyCode,
    `${articleNoun(input.familyCode)} DI ${input.use === "supply" ? "MANDATA" : "RIPRESA"}`,
    ...details,
  ].join(" ");
}
