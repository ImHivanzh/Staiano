"use client";
import { useEffect, useMemo, useState } from "react";
import { ChatCircleText } from "@phosphor-icons/react";
import type { Project, Selection } from "@/schemas/project";
import {
  addComment,
  removeComment,
  setCommentResolved,
  setScenarioApproval,
  type ScenarioApprovalStatus,
} from "@/domain/comments";
import { scenarioProject } from "@/domain/scenarios";
import { compareProjects } from "@/domain/project-diff";
import { repository } from "@/services/project/session";
import { useProjectStore } from "@/stores/project-store";
import { FullscreenDialog } from "./FullscreenDialog";
import { NotificationToast } from "./NotificationToast";
import styles from "./ProjectSharing.module.css";

const STATUS_LABELS: Record<ScenarioApprovalStatus, string> = {
  draft: "Bozza",
  proposed: "Proposta",
  approved: "Approvata",
  rejected: "Rifiutata",
};

type Filter = "all" | "open" | "resolved";

function anchorLabel(project: Project, kind: string, anchorId?: string | null) {
  if (kind === "room")
    return (
      project.rooms.find((r) => r.id === anchorId)?.name ??
      "elemento rimosso"
    );
  if (kind === "installation")
    return (
      project.installations.find((i) => i.id === anchorId)?.name ??
      "elemento rimosso"
    );
  return "Progetto";
}

export function ProjectComments({
  project,
  author,
  username,
  isAdmin,
  selection,
}: {
  project: Project;
  author: string;
  username: string;
  isAdmin: boolean;
  selection: Selection[];
}) {
  const readOnly = useProjectStore((s) => s.readOnly);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [text, setText] = useState("");
  const [anchor, setAnchor] = useState("project");
  const [error, setError] = useState("");
  const [statusByScenario, setStatusByScenario] = useState<
    Record<string, ScenarioApprovalStatus>
  >({});
  const [noteByScenario, setNoteByScenario] = useState<Record<string, string>>(
    {},
  );

  const comments = project.comments ?? [];
  const openCount = comments.filter((c) => !c.resolved).length;
  const view = useMemo(
    () => scenarioProject(project, project.activeScenarioId),
    [project],
  );

  useEffect(() => {
    if (!open) return;
    setError("");
    const room = selection.find(
      (item) =>
        item.kind === "room" &&
        project.rooms.some((r) => r.id === item.id),
    );
    const installation = selection.find(
      (item) =>
        item.kind === "device" &&
        project.installations.some((i) => i.id === item.id),
    );
    setAnchor(
      room
        ? `room:${room.id}`
        : installation
          ? `installation:${installation.id}`
          : "project",
    );
    // Solo all'apertura: l'ancora di default segue la selezione corrente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const changes = useMemo(() => {
    if (!open) return [];
    const previous = repository.details(project.id)?.previous;
    return previous ? compareProjects(previous, project) : [];
  }, [open, project]);
  const hasPrevious = Boolean(repository.details(project.id)?.previous);

  const visible = comments.filter((c) =>
    filter === "all" ? true : filter === "open" ? !c.resolved : c.resolved,
  );

  function commit(fn: (p: Project) => Project) {
    setError("");
    try {
      useProjectStore.getState().commit(fn);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Operazione non riuscita.",
      );
    }
  }

  function submitComment() {
    const [kind, anchorId] = anchor.split(":");
    commit((p) =>
      addComment(
        p,
        {
          author,
          text,
          anchorKind: (kind ?? "project") as
            | "project"
            | "room"
            | "installation",
          anchorId: anchorId ?? null,
        },
      ),
    );
    setText("");
  }

  return (
    <>
      <button
        type="button"
        className="bottone piccolo tenue comando-commenti"
        aria-label={`Commenti e approvazioni${openCount > 0 ? ` (${openCount} aperti)` : ""}`}
        title="Commenti e approvazioni"
        onClick={() => setOpen(true)}
      >
        <ChatCircleText aria-hidden="true" />
        <span className="etichetta-comando">Commenti</span>
        {openCount > 0 && (
          <span className="conteggio-comandi">{openCount}</span>
        )}
      </button>
      <FullscreenDialog
        open={open}
        title="Commenti e approvazioni"
        onClose={() => setOpen(false)}
        closeLabel="Chiudi"
      >
        <div className={styles.body}>
          <p className={styles.intro}>
            I commenti restano nel progetto, come le altre modifiche: su un
            progetto condiviso serve tenere la modifica riservata a questa
            scheda.
          </p>
          {error && <NotificationToast message={error} />}

          <section className={styles.card} aria-label="Nuovo commento">
            <h3>Nuovo commento</h3>
            <label>
              <span>Ancora</span>
              <select
                style={{ color: "var(--testo)" }}
                value={anchor}
                onChange={(e) => setAnchor(e.target.value)}
                disabled={readOnly}
              >
                <option value="project">Progetto</option>
                {view.rooms.map((r) => (
                  <option key={r.id} value={`room:${r.id}`}>
                    Stanza: {r.name}
                  </option>
                ))}
                {view.installations.map((i) => (
                  <option key={i.id} value={`installation:${i.id}`}>
                    Impianto: {i.name}
                  </option>
                ))}
              </select>
            </label>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="Scrivi un commento…"
              disabled={readOnly}
              style={{ width: "100%" }}
            />
            <div className={styles.actions}>
              <button
                type="button"
                className="bottone pieno"
                disabled={readOnly || !text.trim()}
                onClick={submitComment}
              >
                Aggiungi commento
              </button>
            </div>
          </section>

          <section className={styles.card} aria-label="Commenti del progetto">
            <div className={styles.head}>
              <h3>Commenti</h3>
              <div role="group" aria-label="Filtro commenti">
                {(
                  [
                    ["all", "Tutti"],
                    ["open", "Aperti"],
                    ["resolved", "Risolti"],
                  ] as [Filter, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`bottone piccolo ${filter === value ? "pieno" : "tenue"}`}
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {visible.length ? (
              <ul className={styles.members} aria-label="Elenco commenti">
                {visible.map((comment) => (
                  <li key={comment.id}>
                    <span>
                      <strong>{comment.author}</strong> ·{" "}
                      {new Date(comment.createdAt).toLocaleString("it-IT")} ·{" "}
                      {anchorLabel(project, comment.anchorKind, comment.anchorId)}
                      {comment.resolved ? " · Risolto" : ""}
                      <br />
                      {comment.text}
                    </span>
                    <span className={styles.actions}>
                      <button
                        type="button"
                        className="bottone piccolo tenue"
                        disabled={readOnly}
                        onClick={() =>
                          commit((p) =>
                            setCommentResolved(p, comment.id, !comment.resolved),
                          )
                        }
                      >
                        {comment.resolved ? "Riapri" : "Risolvi"}
                      </button>
                      {(isAdmin ||
                        comment.author === author ||
                        comment.author === username) && (
                        <button
                          type="button"
                          className="bottone piccolo tenue"
                          disabled={readOnly}
                          onClick={() =>
                            commit((p) =>
                              removeComment(p, comment.id, {
                                author,
                                username,
                                role: isAdmin ? "admin" : undefined,
                                isAdmin,
                              }),
                            )
                          }
                        >
                          Elimina
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={styles.note}>Nessun commento in questo filtro.</p>
            )}
          </section>

          <section className={styles.card} aria-label="Approvazioni scenari">
            <h3>Approvazioni scenari</h3>
            {project.scenarios.length ? (
              <ul className={styles.members}>
                {project.scenarios.map((scenario) => {
                  const approval = scenario.approval;
                  return (
                    <li key={scenario.id}>
                      <span>
                        <strong>{scenario.label}</strong> —{" "}
                        {approval
                          ? `${STATUS_LABELS[approval.status]}${approval.by ? ` da ${approval.by}` : ""}${approval.at ? ` il ${new Date(approval.at).toLocaleString("it-IT")}` : ""}${approval.note ? ` · ${approval.note}` : ""}`
                          : "Bozza (nessuna approvazione)"}
                      </span>
                      <span className={styles.actions}>
                        <select
                          style={{ color: "var(--testo)" }}
                          aria-label={`Stato di ${scenario.label}`}
                          value={
                            statusByScenario[scenario.id] ??
                            approval?.status ??
                            "draft"
                          }
                          disabled={readOnly}
                          onChange={(e) =>
                            setStatusByScenario((prev) => ({
                              ...prev,
                              [scenario.id]: e.target
                                .value as ScenarioApprovalStatus,
                            }))
                          }
                        >
                          {(
                            Object.keys(STATUS_LABELS) as ScenarioApprovalStatus[]
                          ).map((status) => (
                            <option key={status} value={status}>
                              {STATUS_LABELS[status]}
                            </option>
                          ))}
                        </select>
                        <input
                          aria-label={`Nota per ${scenario.label}`}
                          placeholder="Nota (facoltativa)"
                          value={noteByScenario[scenario.id] ?? ""}
                          disabled={readOnly}
                          onChange={(e) =>
                            setNoteByScenario((prev) => ({
                              ...prev,
                              [scenario.id]: e.target.value,
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="bottone piccolo"
                          disabled={readOnly}
                          onClick={() =>
                            commit((p) =>
                              setScenarioApproval(
                                p,
                                scenario.id,
                                statusByScenario[scenario.id] ??
                                  approval?.status ??
                                  "draft",
                                author,
                                noteByScenario[scenario.id],
                              ),
                            )
                          }
                        >
                          Imposta
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={styles.note}>Nessuno scenario da approvare.</p>
            )}
          </section>

          <section className={styles.card} aria-label="Ultima revisione">
            <h3>Ultima revisione</h3>
            {hasPrevious ? (
              changes.length ? (
                <ul className={styles.changes}>
                  {changes.map((change) => (
                    <li key={change.key}>
                      {change.label}:{" "}
                      {[
                        change.added && `${change.added} aggiunti`,
                        change.removed && `${change.removed} tolti`,
                        change.changed && `${change.changed} modificati`,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.note}>
                  Nessuna differenza dalla versione precedente.
                </p>
              )
            ) : (
              <p className={styles.note}>
                Nessuna versione precedente salvata sul server; il registro
                completo resta nel dialogo di condivisione.
              </p>
            )}
          </section>
        </div>
      </FullscreenDialog>
    </>
  );
}
