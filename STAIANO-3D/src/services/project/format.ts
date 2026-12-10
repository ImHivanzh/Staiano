import { projectSchema, type Project } from "@/schemas/project";
import { recomputeProject } from "@/domain/project";
import { refreshDuctedBindings } from "@/domain/ducted/refresh";
import { healManualRoutes } from "@/domain/ducted/heal-routes";
import { healProposedPlenums } from "@/domain/ducted/attached-plenums";
import { refreshSplitBindings } from "@/domain/air-conditioning/refresh";
import { refreshVrvBindings } from "@/domain/air-conditioning/vrv-refresh";
import { loadProjectCatalogs } from "./catalogs";
import {
  MAX_PROJECT_BYTES,
  parseProject as parseProjectData,
  decodeProject as decodeProjectData,
  decodeProjectBuffer as decodeProjectBufferData,
} from "./parse";
export { MAX_PROJECT_BYTES, migrateProject } from "./parse";
function refreshProject(project: Project): Project {
  return healProposedPlenums(
    refreshVrvBindings(
      refreshSplitBindings(refreshDuctedBindings(recomputeProject(project))),
    ),
  );
}
/** Riapertura: via i cappi manuali rimasti da una posa precedente, prima di tracciare. */
function openProject(project: Project): Project {
  // Niente heal qui: `parseProject`/`decodeProject` sono anche roundtrip
  // interni (test, salvataggi), dove un manuale salvato deve restare com'è.
  // Lo scarto dei cappi avviene solo all'apertura reale del file, sotto.
  return refreshProject(project);
}
export type ProjectOpenPhase = "muri" | "macchine" | "tubi" | "bocchette";
/** Stessa catena di `refreshProject`, con la fase pubblicata un attimo prima del passo. */
export async function openProjectStaged(
  project: Project,
  onPhase?: (phase: ProjectOpenPhase) => void,
): Promise<Project> {
  onPhase?.("muri");
  const recomputed = recomputeProject(project);
  onPhase?.("macchine");
  const ducted = refreshDuctedBindings(recomputed);
  const split = refreshSplitBindings(ducted);
  onPhase?.("tubi");
  const vrv = refreshVrvBindings(split);
  onPhase?.("bocchette");
  // Stesso esito di `openProject`: i cappi manuali si scartano qui, una volta.
  return healManualRoutes(healProposedPlenums(vrv));
}
export function parseProject(data: unknown): Project {
  return openProject(parseProjectData(data));
}
export async function prepareProject(data: unknown): Promise<Project> {
  const project = parseProjectData(data);
  await loadProjectCatalogs(project);
  return openProject(project);
}
export function decodeProject(text: string): Project {
  return openProject(decodeProjectData(text));
}
export function decodeProjectBuffer(buffer: ArrayBuffer): Project {
  return openProject(decodeProjectBufferData(buffer));
}
export function encodeProject(p: Project): string {
  // Compatto: l'import usa JSON.parse, che accetta qualsiasi spaziatura.
  const text = JSON.stringify(projectSchema.parse(refreshProject(p)));
  // blob.size è in byte UTF-8 senza la copia di TextEncoder.
  if (new Blob([text]).size > MAX_PROJECT_BYTES)
    throw new Error(
      "Progetto troppo grande. Limite 128 MB incluso il file originale.",
    );
  return text;
}
export function downloadFile(name: string, data: Blob) {
  const url = URL.createObjectURL(data),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function exportProject(p: Project) {
  const name =
    p.name.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 100) || "progetto";
  downloadFile(
    `${name}.hvacproj`,
    new Blob([encodeProject(p)], { type: "application/json" }),
  );
}
