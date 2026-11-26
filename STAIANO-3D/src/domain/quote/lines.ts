import type { Project } from "@/schemas/project";

export type QuoteLine = NonNullable<Project["quoteLines"]>[number];

/** Prezzo e descrizione quotati a mano per la riga di distinta (mappingKey). */
export function quoteLineFor(
  project: Pick<Project, "quoteLines">,
  key: string,
): QuoteLine | undefined {
  return project.quoteLines?.find((line) => line.key === key);
}

/** Imposta (o toglie, con campi vuoti) la quotazione di una riga. */
export function withQuoteLine(
  project: Project,
  key: string,
  patch: Partial<Omit<QuoteLine, "key">>,
): Project {
  const current = quoteLineFor(project, key);
  const next: QuoteLine = { ...current, ...patch, key };
  if (next.description !== undefined && !next.description.trim())
    next.description = undefined;
  const empty =
    next.description === undefined && next.unitPriceCents === undefined;
  const lines = (project.quoteLines ?? []).filter((line) => line.key !== key);
  return {
    ...project,
    quoteLines: empty ? lines : [...lines, next],
  };
}

export function withoutQuoteLine(project: Project, key: string): Project {
  return {
    ...project,
    quoteLines: (project.quoteLines ?? []).filter((line) => line.key !== key),
  };
}
