import type { ProjectRepository } from "./repository";

/**
 * Un progetto temporaneo vive solo finché è aperto: appena si apre o crea un
 * altro progetto, o l'app viene riaperta, viene cancellato dall'archivio.
 */
export async function deleteTemporaryProjects(
  repository: Pick<ProjectRepository, "list" | "delete">,
  keepId?: string | null,
) {
  for (const project of await repository.list())
    if (project.temporary && project.id !== keepId)
      await repository.delete(project.id);
}
