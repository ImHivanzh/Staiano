import type { Project } from "@/schemas/project";
import { renderDossierPdf } from "./render";
import type { PanoramaOptions } from "@/services/render3d/export";
import { DOSSIER_SUN } from "@/services/render3d/sun-presets";
import { downloadFile } from "@/services/project/format";
import {
  resolveDossierScenarioId,
  scenarioProject,
} from "@/domain/scenarios";

export type DossierDownloadOptions = PanoramaOptions & {
  variant?: "complete" | "summary";
  monochrome?: boolean;
  includePrices?: boolean;
  scenarioId?: string | null;
};

export async function generateDossier(
  project: Project,
  options: DossierDownloadOptions = {},
): Promise<{ blob: Blob; name: string }> {
  const chosen = resolveDossierScenarioId(project, options.scenarioId);
  const filtered = scenarioProject(structuredClone(project), chosen);
  const snapshot = { ...filtered, activeScenarioId: chosen };
  options.signal?.throwIfAborted();
  const response = await fetch("/logo.svg");
  if (!response.ok)
    throw new Error(
      "Logo Staiano HVAC non disponibile: riprovare l'esportazione.",
    );
  const logoSvg = await response.text();
  const renderImages = await (
    await import("@/services/render3d/export")
  ).renderProjectPanoramas(snapshot, {
    ...options,
    floorId: undefined,
    roomId: undefined,
    includeRooms: true,
    // Nel dossier la casa è ambientata in strada, non sul prato della vista 3D.
    ground: "paved",
    // Luce d'autore per il cliente; l'opzione esplicita (anche null) vince.
    sun: options.sun === undefined ? DOSSIER_SUN : options.sun,
  });
  if (!renderImages.length)
    throw new Error(
      "Il dossier richiede un render 3D. Inserisci la geometria del progetto prima di esportare.",
    );
  options.signal?.throwIfAborted();
  options.onProgress?.("Composizione dossier PDF");
  const bytes = await renderDossierPdf(snapshot, {
    logoSvg,
    renderImages,
    variant: options.variant,
    monochrome: options.monochrome,
    includePrices: options.includePrices,
    scenarioId: chosen,
  });
  options.signal?.throwIfAborted();
  // renderDossierPdf restituisce già Uint8Array: niente ricopia.
  const blob = new Blob([bytes], { type: "application/pdf" });
  const scenarioLabel = chosen
    ? project.scenarios.find((s) => s.id === chosen)?.label
    : undefined;
  const scenarioSlug = scenarioLabel
    ? scenarioLabel
        .replace(/[^a-zA-Z0-9àèéìòù _-]/g, "")
        .trim()
        .replace(/\s+/g, "-")
        .slice(0, 40)
    : "";
  const scenarioSuffix = scenarioSlug
    ? `-scenario-${scenarioSlug}`
    : chosen
      ? `-scenario-${chosen.slice(0, 8)}`
      : "";
  return {
    blob,
    name: `${snapshot.name.replace(/[^a-zA-Z0-9àèéìòù _-]/g, "").slice(0, 100) || "progetto"}-dossier-${options.variant === "summary" ? "sintetico" : "completo"}${options.monochrome ? "-bianco-nero" : ""}${options.includePrices ? "-con-prezzi" : ""}${scenarioSuffix}.pdf`,
  };
}

export async function downloadDossier(
  project: Project,
  options: DossierDownloadOptions = {},
): Promise<void> {
  const document = await generateDossier(project, options);
  downloadFile(document.name, document.blob);
}

export async function downloadPlenums(project: Project): Promise<void> {
  const snapshot = structuredClone(project);
  const response = await fetch("/logo.svg");
  const logoSvg = response.ok ? await response.text() : undefined;
  const bytes = await renderDossierPdf(snapshot, {
    variant: "plenums",
    logoSvg,
  });
  const name = `${snapshot.name.replace(/[^a-zA-Z0-9àèéìòù _-]/g, "").slice(0, 100) || "progetto"}-plenum-mandata-ripresa.pdf`;
  downloadFile(name, new Blob([bytes], { type: "application/pdf" }));
}

export async function downloadMaterials(
  project: Project,
  options: { monochrome?: boolean; scenarioId?: string | null } = {},
): Promise<void> {
  const chosen = resolveDossierScenarioId(project, options.scenarioId);
  const filtered = scenarioProject(structuredClone(project), chosen);
  const snapshot = { ...filtered, activeScenarioId: chosen };
  const bytes = await (
    await import("./materials")
  ).renderMaterialsPdf(snapshot, {
    monochrome: options.monochrome,
    scenarioId: chosen,
  });
  const scenarioLabel = chosen
    ? project.scenarios.find((s) => s.id === chosen)?.label
    : undefined;
  const scenarioSlug = scenarioLabel
    ? scenarioLabel
        .replace(/[^a-zA-Z0-9àèéìòù _-]/g, "")
        .trim()
        .replace(/\s+/g, "-")
        .slice(0, 40)
    : "";
  const scenarioSuffix = scenarioSlug
    ? `-scenario-${scenarioSlug}`
    : chosen
      ? `-scenario-${chosen.slice(0, 8)}`
      : "";
  const name = `${snapshot.name.replace(/[^a-zA-Z0-9àèéìòù _-]/g, "").slice(0, 100) || "progetto"}-distinta-materiali${options.monochrome ? "-bianco-nero" : ""}${scenarioSuffix}.pdf`;
  downloadFile(name, new Blob([bytes], { type: "application/pdf" }));
}
