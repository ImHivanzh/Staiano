import type { ProjectRepository } from "./repository";

/**
 * Un progetto temporaneo vive solo finché è aperto: appena si apre o crea un
 * altro progetto, o l'app viene riaperta, viene cancellato dall'archivio.
 * Solo intestazioni: il corpo dei progetti non serve alla pulizia.
 */
export async function deleteTemporaryProjects(
  repository: Pick<ProjectRepository, "listHeaders" | "delete">,
  keepId?: string | null,
) {
  for (const project of await repository.listHeaders())
    if (project.temporary && project.id !== keepId)
      await repository.delete(project.id);
}
