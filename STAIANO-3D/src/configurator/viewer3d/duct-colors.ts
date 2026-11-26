import type { Project } from "@/schemas/project";

/** Isolamento in alluminio (foto di riferimento); il flessibile scelto ETF10 resta nero. */
export const FLEX_DUCT_COLOR = "#bdc3c4";
/** La ripresa si distingue a colpo d'occhio dalla mandata. */
export const RETURN_DUCT_COLOR = "#c29a52";
export const SUPPLY_RIGID_COLOR = "#20a8cd";
export const RETURN_RIGID_COLOR = "#dcad65";
export const SELECTED_DUCT_COLOR = "#50c7df";
export const COLLIDING_DUCT_COLOR = "#dc2626";
export const BLACK_FLEX_PRODUCT = "ecoclima-etf10";
export const BLACK_FLEX_COLOR = "#33373a";

type DuctLike = {
  terminalId?: string | null;
  plenumId?: string | null;
  flexibleProductId?: string | null;
};

/** Mandata o ripresa del canale: dalla bocchetta, o dal plenum per i tubi senza bocchetta. */
export function ductUse(
  project: Project,
  duct: DuctLike,
): "supply" | "return" {
  const terminal = duct.terminalId
    ? project.airTerminals.find((item) => item.id === duct.terminalId)
    : undefined;
  if (terminal) return terminal.use;
  const plenum = duct.plenumId
    ? project.plenums.find((item) => item.id === duct.plenumId)
    : undefined;
  return plenum?.use ?? "supply";
}

/** Colore del canale: collisione, poi selezione, poi mandata/ripresa. */
export function ductColor(
  project: Project,
  duct: DuctLike,
  state: { collisions: boolean; selected: boolean; flexible: boolean },
): string {
  if (state.collisions) return COLLIDING_DUCT_COLOR;
  if (state.selected) return SELECTED_DUCT_COLOR;
  const returned = ductUse(project, duct) === "return";
  if (!state.flexible)
    return returned ? RETURN_RIGID_COLOR : SUPPLY_RIGID_COLOR;
  if (duct.flexibleProductId === BLACK_FLEX_PRODUCT && !returned)
    return BLACK_FLEX_COLOR;
  return returned ? RETURN_DUCT_COLOR : FLEX_DUCT_COLOR;
}
