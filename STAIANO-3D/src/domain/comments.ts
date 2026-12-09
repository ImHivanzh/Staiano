import type { Project } from "@/schemas/project";

export type CommentAnchorKind = "project" | "room" | "installation";
export type ScenarioApprovalStatus = NonNullable<
  Project["scenarios"][number]["approval"]
>["status"];

export const MAX_COMMENTS = 500;
export const MAX_COMMENT_TEXT = 2000;

/**
 * Riporta al progetto le ancore verso stanze/impianti non più esistenti.
 * Chiamata al caricamento (`parseProject`) e nei percorsi di eliminazione
 * (stanza/impianto), così un'ancora orfana non resta salvata.
 */
export function normalizeCommentAnchors(project: Project): Project {
  const rooms = new Set(project.rooms.map((r) => r.id));
  const installations = new Set(project.installations.map((i) => i.id));
  return {
    ...project,
    comments: (project.comments ?? []).map((comment) => {
      if (comment.anchorKind === "project")
        return comment.anchorId == null
          ? comment
          : { ...comment, anchorKind: "project" as const, anchorId: null };
      const exists =
        comment.anchorKind === "room"
          ? rooms.has(comment.anchorId ?? "")
          : installations.has(comment.anchorId ?? "");
      return exists
        ? comment
        : { ...comment, anchorKind: "project" as const, anchorId: null };
    }),
  };
}

export function addComment(
  project: Project,
  input: {
    author: string;
    text: string;
    anchorKind: CommentAnchorKind;
    anchorId?: string | null;
  },
  now?: string,
): Project {
  const author = input.author.trim();
  const text = input.text.trim();
  if (!author) throw new Error("L'autore del commento è obbligatorio.");
  if (!text) throw new Error("Il testo del commento è obbligatorio.");
  if (text.length > MAX_COMMENT_TEXT)
    throw new Error(
      `Il commento supera i ${MAX_COMMENT_TEXT} caratteri.`,
    );
  const comments = project.comments ?? [];
  if (comments.length >= MAX_COMMENTS)
    throw new Error(`Al massimo ${MAX_COMMENTS} commenti per progetto.`);
  let anchorId: string | null = null;
  if (input.anchorKind === "room") {
    if (!input.anchorId || !project.rooms.some((r) => r.id === input.anchorId))
      throw new Error("Stanza di ancoraggio inesistente.");
    anchorId = input.anchorId;
  } else if (input.anchorKind === "installation") {
    if (
      !input.anchorId ||
      !project.installations.some((i) => i.id === input.anchorId)
    )
      throw new Error("Impianto di ancoraggio inesistente.");
    anchorId = input.anchorId;
  } else if (input.anchorId != null) {
    throw new Error("Un commento sul progetto non ha un elemento di ancoraggio.");
  }
  return {
    ...project,
    comments: [
      ...comments,
      {
        id: crypto.randomUUID(),
        author,
        text,
        createdAt: now ?? new Date().toISOString(),
        resolved: false,
        anchorKind: input.anchorKind,
        anchorId,
      },
    ],
  };
}

// Risolvi è libero a chi collabora al progetto (scelta dichiarata).
export function setCommentResolved(
  project: Project,
  id: string,
  resolved: boolean,
): Project {
  const comments = project.comments ?? [];
  if (!comments.some((c) => c.id === id))
    throw new Error("Commento non trovato.");
  return {
    ...project,
    comments: comments.map((c) =>
      c.id === id ? { ...c, resolved } : c,
    ),
  };
}

export type CommentActor = {
  author?: string;
  username?: string;
  role?: string;
  isAdmin?: boolean;
};

/**
 * Elimina un commento. Con attore esplicito, solo l'autore o un admin
 * (role "admin" / isAdmin) può eliminare; senza attore resta il comportamento
 * storico (la UI continua a filtrare il comando per chi non può).
 */
export function removeComment(
  project: Project,
  id: string,
  actor?: CommentActor,
): Project {
  const comments = project.comments ?? [];
  const comment = comments.find((c) => c.id === id);
  if (!comment) throw new Error("Commento non trovato.");
  if (actor) {
    const isAdmin = actor.isAdmin === true || actor.role === "admin";
    const isAuthor =
      (actor.author !== undefined && actor.author === comment.author) ||
      (actor.username !== undefined && actor.username === comment.author);
    if (!isAdmin && !isAuthor)
      throw new Error(
        "Solo l'autore del commento o un amministratore può eliminarlo.",
      );
  }
  return {
    ...project,
    comments: comments.filter((c) => c.id !== id),
  };
}

export function setScenarioApproval(
  project: Project,
  scenarioId: string,
  status: ScenarioApprovalStatus,
  by: string,
  note?: string | null,
  now?: string,
): Project {
  const who = by.trim();
  if (!who) throw new Error("Chi approva è obbligatorio.");
  if (!project.scenarios.some((s) => s.id === scenarioId))
    throw new Error("Scenario inesistente.");
  const trimmedNote = note?.trim();
  return {
    ...project,
    scenarios: project.scenarios.map((s) =>
      s.id === scenarioId
        ? {
            ...s,
            approval: {
              status,
              by: who,
              at: now ?? new Date().toISOString(),
              ...(trimmedNote ? { note: trimmedNote } : {}),
            },
          }
        : s,
    ),
  };
}
