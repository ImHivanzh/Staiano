import type {
  AirTerminalFamily,
  AirTerminalVariant,
} from "../catalogs/air-terminal-schema";
import { airTerminalFamilyAtVersion } from "../catalogs/air-terminals";
import type { Project } from "@/schemas/project";

/** Una famiglia per (versione, codice): il catalogo non cambia a runtime. */
const familyCache = new Map<string, AirTerminalFamily | null>();
function familyOf(code: string, version: string) {
  const key = `${version}\u0000${code}`;
  let family = familyCache.get(key);
  if (family === undefined)
    familyCache.set(key, (family = airTerminalFamilyAtVersion(code, version)));
  return family;
}

export function airTerminalFaceWidthMm(
  terminal: Pick<
    Project["airTerminals"][number],
    "family" | "catalogVersion" | "widthMm"
  >,
) {
  const family = familyOf(terminal.family, terminal.catalogVersion);
  return terminal.widthMm + (family?.linearFaceLengthOffsetMm ?? 0);
}

/**
 * Ingombro del corpo come si vede in 3D, usato anche per la posa. Una
 * bocchetta incassata sopra un plenum (EDSC-C) mostra solo il bordo: il resto è
 * il collo che attraversa il foro della lamiera.
 */
export function airTerminalRenderDepthMm(
  terminal: Pick<
    Project["airTerminals"][number],
    "family" | "catalogVersion" | "productId" | "depthMm" | "plenumId"
  >,
) {
  const family = familyOf(terminal.family, terminal.catalogVersion);
  const variant = family?.variants.find(
    (item) => item.id === terminal.productId,
  );
  const depthMm = terminal.depthMm ?? terminalBodyDepthMm(family, variant) ?? 0;
  return terminal.family === "EDSC-C" && terminal.plenumId
    ? Math.min(depthMm, 50)
    : depthMm;
}

/** EDFL / EDFL-B / EDFLB-FL: profile 52 mm in the official cross-section (Ecoclima, EDFL/EDFLB product page); EDFLB-FL has the same 3F/4F section, only the filter differs. */
export function terminalBodyDepthMm(
  family: AirTerminalFamily | null | undefined,
  variant: AirTerminalVariant | undefined,
) {
  return (
    variant?.bodyDepthMm ??
    variant?.depthMm ??
    (family && /^(EDFL(B)?-\d+|EDFLB-FL)$/.test(family.familyCode) ? 52 : null)
  );
}

/** Prefer the measured face; use only published nominal sizes when it is absent. */
export function terminalFaceDimensions(
  family: AirTerminalFamily,
  variant: AirTerminalVariant,
) {
  return {
    widthMm:
      variant.faceWidthMm ??
      variant.widthMm ??
      variant.nominalDiameterMm ??
      null,
    heightMm:
      variant.faceHeightMm ??
      variant.heightMm ??
      variant.nominalDiameterMm ??
      (family.isLinearPerMeter ? variant.widthMm : null),
    nominal:
      !variant.faceHeightMm ||
      (!family.isLinearPerMeter && !variant.faceWidthMm),
  };
}

export function preferredEdlsProfile(
  slotWidthMm: number | null,
  color: string,
  use: "supply" | "return" = "supply",
) {
  if (
    ![20, 30].includes(slotWidthMm ?? 0) ||
    !["RAL9005", "RAL9016"].includes(color)
  )
    return undefined;
  return `${color === "RAL9016" ? "EDLSB" : "EDLS"}${use === "supply" ? "20" : "10"}-${slotWidthMm === 20 ? "FA" : "FB"}`;
}
