import type { Project } from "@/schemas/project";

/** Da alzare quando cambia il router: i file già controllati si rifanno. */
const ROUTER_VERSION = 1;

/**
 * Impronta di tutto ciò da cui dipendono i percorsi. Se coincide con quella
 * salvata nel file, all'apertura non c'è nulla da ricalcolare.
 */
export function routeStamp(project: Project): string {
  const { walls, rooms, pillars, plenums, airTerminals, hvacSystems, ducts } =
    project;
  // Chiavi ordinate: il file riletto può averle in un altro ordine.
  const text = JSON.stringify(
    [ROUTER_VERSION, walls, rooms, pillars, plenums, airTerminals, hvacSystems, ducts],
    (_, value) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
          )
        : value,
  );
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return `${text.length}:${(hash >>> 0).toString(36)}`;
}

export const routesUpToDate = (project: Project) =>
  project.routeStamp === routeStamp(project);
