import type { Project } from "@/schemas/project";

/** Mandata blu, ripresa ambra: il lato si legge a colpo d'occhio. */
export const SUPPLY_DUCT_COLOR = "#3b7fd4";
export const SUPPLY_RIGID_COLOR = "#2568cf";
export const RETURN_DUCT_COLOR = "#c29a52";
export const RETURN_RIGID_COLOR = "#dcad65";
export const SELECTED_DUCT_COLOR = "#50c7df";
export const COLLIDING_DUCT_COLOR = "#dc2626";
/** Segnaposto mentre il percorso si ricalcola. */
export const SKELETON_DUCT_COLOR = "#c7d0d4";
/**
 * Render fotografico: alluminio della spirale flessibile, con una punta di
 * colore per lato così mandata e ripresa restano riconoscibili senza sembrare
 * un giocattolo blu/ambra. Il colore di modifica resta quello di sopra.
 */
export const RENDER_SUPPLY_DUCT_COLOR = "#ccd5dd";
export const RENDER_RETURN_DUCT_COLOR = "#d7d0c4";

type DuctLike = {
  terminalId?: string | null;
  plenumId?: string | null;
  /** Solo descrittivo: il colore lo decide il lato, non il prodotto. */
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

/** Colore del flessibile nel render: alluminio neutro, appena tinto per lato. */
export function renderDuctColor(project: Project, duct: DuctLike): string {
  return ductUse(project, duct) === "return"
    ? RENDER_RETURN_DUCT_COLOR
    : RENDER_SUPPLY_DUCT_COLOR;
}

/** Colore del canale: ricalcolo, collisione, selezione, mandata/ripresa. */
export function ductColor(
  project: Project,
  duct: DuctLike,
  state: {
    collisions: boolean;
    selected: boolean;
    flexible: boolean;
    loading?: boolean;
  },
): string {
  if (state.loading) return SKELETON_DUCT_COLOR;
  if (state.collisions) return COLLIDING_DUCT_COLOR;
  if (state.selected) return SELECTED_DUCT_COLOR;
  const returned = ductUse(project, duct) === "return";
  if (!state.flexible)
    return returned ? RETURN_RIGID_COLOR : SUPPLY_RIGID_COLOR;
  return returned ? RETURN_DUCT_COLOR : SUPPLY_DUCT_COLOR;
}
