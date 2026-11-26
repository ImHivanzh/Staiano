/** Famiglie lineari a feritoie: Ecoclima le chiama diffusori, in cantiere sono bocchette. */
const SLOT_FAMILIES = /^(EDLS|EDLH|EDFL|EBL|EBV|EBA|EBIA)/;
const GRILLE_FAMILIES = /^EG/;

function articleNoun(familyCode: string, familyName?: string | null): string {
  const code = familyCode.toUpperCase(),
    name = familyName?.toLowerCase() ?? "";
  if (SLOT_FAMILIES.test(code)) return "BOCCHETTA";
  if (/valvol/.test(name)) return "VALVOLA";
  if (/grigli/.test(name)) return "GRIGLIA";
  if (/diffusor/.test(name)) return "DIFFUSORE";
  if (/bocchett/.test(name)) return "BOCCHETTA";
  if (GRILLE_FAMILIES.test(code)) return "GRIGLIA";
  if (code.startsWith("ED")) return "DIFFUSORE";
  return "BOCCHETTA";
}

/** Tipologia presa dal nome di catalogo: a scomparsa, circolare, a feritoie… */
function articleTypology(
  familyName: string | null | undefined,
  circular: boolean | undefined,
): string | null {
  const name = familyName?.toLowerCase() ?? "";
  if (/a scomparsa/.test(name)) return "A SCOMPARSA";
  if (/antiluce/.test(name)) return "ANTILUCE";
  if (/pedonabil/.test(name)) return "PEDONABILE";
  if (/maglia quadra/.test(name)) return "A MAGLIA QUADRA";
  if (/circolar/.test(name)) return "CIRCOLARE";
  if (/quadrat/.test(name)) return "QUADRATO";
  if (/lineare|lineari/.test(name)) return "LINEARE";
  if (/feritoi/.test(name)) return "A FERITOIE";
  if (/forellinat/.test(name)) return "FORELLINATA";
  if (/barre/.test(name)) return "A BARRE";
  return circular ? "CIRCOLARE" : null;
}

const mm = (value: number) => String(Math.round(value));

/** Colore sempre scritto per esteso, anche quando il codice modello lo sottintende. */
export function compactColorLabel(color?: string | null): string | null {
  const code = color?.trim().toUpperCase().replace(/\s+/g, "");
  if (!code) return null;
  if (code === "RAL9016") return "BIANCO RAL9016";
  if (code === "RAL9005") return "NERO RAL9005";
  if (code === "RAL9010") return "BIANCO RAL9010";
  return color!.trim().toUpperCase();
}

/**
 * Descrizione compatta per l'import nei gestionali (Danea, EasyFatt):
 * `ECOCLIMA EDLSB20-FB BOCCHETTA A SCOMPARSA DI MANDATA FER.1 20MM L.2000 BIANCO RAL9016`.
 * Tipo e tipologia vengono dal catalogo, il modello è il codice articolo scelto.
 */
export function compactTerminalDescription(input: {
  familyCode: string;
  familyName?: string | null;
  use: "supply" | "return";
  modelCode?: string | null;
  slotCount?: number | null;
  slotWidthMm?: number | null;
  lengthMm?: number | null;
  widthMm?: number | null;
  heightMm?: number | null;
  diameterMm?: number | null;
  /** Terminale circolare: la misura commerciale è il diametro, non il fronte. */
  circular?: boolean;
  color?: string | null;
  push?: boolean;
}): string {
  const details: string[] = [];
  if (input.slotCount)
    details.push(
      `FER.${input.slotCount}${input.slotWidthMm ? ` ${mm(input.slotWidthMm)}MM` : ""}`,
    );
  if (input.lengthMm) details.push(`L.${mm(input.lengthMm)}`);
  else if (input.circular && input.diameterMm)
    details.push(`Ø${mm(input.diameterMm)}MM`);
  else if (input.widthMm && input.heightMm)
    details.push(`${mm(input.widthMm)}X${mm(input.heightMm)}MM`);
  else if (input.diameterMm) details.push(`Ø${mm(input.diameterMm)}MM`);
  if (input.push) details.push("CHIUSURA PUSH");
  const color = compactColorLabel(input.color);
  if (color) details.push(color);
  const typology = articleTypology(input.familyName, input.circular);
  return [
    "ECOCLIMA",
    input.modelCode ?? input.familyCode,
    `${articleNoun(input.familyCode, input.familyName)}${typology ? ` ${typology}` : ""} DI ${input.use === "supply" ? "MANDATA" : "RIPRESA"}`,
    ...details,
  ].join(" ");
}
