"use client";
import { NotificationToast } from "./NotificationToast";
import { useEffect, useMemo, useState } from "react";
import { compareProjects } from "@/domain/project-diff";
import { ArrowClockwise, ShareNetwork, UserMinus } from "@phosphor-icons/react";
import type { Project } from "@/schemas/project";
import {
  flushSave,
  repository,
  settlePendingSaves,
} from "@/services/project/session";
import {
  sharedRequest,
  type SharedDetails,
} from "@/services/project/shared-repository";
import { FullscreenDialog } from "./FullscreenDialog";
import styles from "./ProjectSharing.module.css";
import { useProjectStore } from "@/stores/project-store";

export function ProjectSharing({
  project,
  username,
}: {
  project: Project;
  username: string;
}) {
  const [details, setDetails] = useState<SharedDetails | undefined>(() =>
    repository.details(project.id),
  );
  const [users, setUsers] = useState<
    { username: string; displayName: string }[]
  >([]);
  const [target, setTarget] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const previous = details?.previous;
  const changes = useMemo(
    () => (open && previous ? compareProjects(previous, project) : []),
    [open, previous, project],
  );
  useEffect(() => {
    let active = true;
    void sharedRequest()
      .then((result) => {
        if (active) setUsers(result.users);
      })
      .catch((failure) => {
        if (active) setError(failure.message);
      });
    const timer = window.setInterval(() => {
      if (!repository.isShared(project.id)) return;
      if (repository.isReadOnly(project.id)) {
        void repository
          .resume(project.id)
          .then(() => repository.refresh(project.id))
          .then((latest) => {
            if (active) setDetails(latest);
          })
          .catch((failure) => {
            if (active) setError(failure.message);
          });
        return;
      }
      void repository
        .action(project.id, "renew")
        .then(() => {
          if (active) setDetails(repository.details(project.id));
        })
        .catch((failure) => {
          if (active) setError(failure.message);
        });
    }, 25_000);
    const destination = repository;
    const release = () => {
      if (!destination.isShared(project.id)) return;
      void fetch("/api/projects", {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "release",
          id: project.id,
          token: destination.token,
        }),
      });
    };
    const pagehide = () => {
      void flushSave()
        .then(release)
        .catch(() => {});
    };
    window.addEventListener("pagehide", pagehide);
    const access = () => {
      if (active) setDetails(repository.details(project.id));
    };
    window.addEventListener("shared-project-access", access);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("pagehide", pagehide);
      window.removeEventListener("shared-project-access", access);
      void settlePendingSaves().then(() => {
        if (useProjectStore.getState().project?.id !== project.id) release();
      });
    };
  }, [project.id, username]);
  async function act(action: string, user?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await flushSave();
      if (!repository.isShared(project.id)) await repository.publish(project);
      if (action !== "publish")
        await repository.action(project.id, action, user);
      setDetails(repository.details(project.id));
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Condivisione fallita.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className="bottone piccolo tenue comando-condivisione"
        aria-label="Condividi progetto"
        title="Condividi progetto"
        onClick={() => setOpen(true)}
      >
        <ShareNetwork aria-hidden="true" />
        <span>Condividi progetto</span>
      </button>
      <FullscreenDialog
        open={open}
        title="Condivisione progetto"
        onClose={() => setOpen(false)}
        closeLabel="Chiudi"
      >
        <div className={styles.body}>
          <p className={styles.intro}>
            Un solo utente modifica alla volta. Le modifiche sono registrate sul
            server.
          </p>
          {error && <NotificationToast message={error} />}
          {details && (
            <section className={styles.card} aria-label="Stato della condivisione">
              <h3>Chi sta modificando</h3>
              <p className={styles.status}>
                Proprietario: <strong>{details.owner}</strong>
                {repository.isReadOnly(project.id)
                  ? " · Sola lettura: progetto occupato"
                  : " · Modifica riservata a questa scheda"}
              </p>
              {repository.isReadOnly(project.id) && (
                <div className={styles.actions}>
                  <button
                    type="button"
                    className="bottone"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setError("");
                      try {
                        const latest = await repository.get(project.id);
                        if (latest && !repository.isReadOnly(project.id))
                          useProjectStore.getState().load(latest);
                        else
                          setError(
                            "Progetto ancora occupato. Riprova dopo il rilascio.",
                          );
                        setDetails(repository.details(project.id));
                      } catch (failure) {
                        setError((failure as Error).message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Ricarica e acquisisci modifica
                  </button>
                </div>
              )}
            </section>
          )}
          {(!details || details.owner === username) && (
            <section className={styles.card} aria-label="Persone abilitate">
              <h3>Condividi con un altro utente</h3>
              <div className={styles.invite}>
                <label>
                  <span>Utente registrato</span>
                  <select
                    value={target}
                    onChange={(e) => setTarget(e.target.value)}
                  >
                    <option value="">Scegli utente</option>
                    {users
                      .filter((u) => u.username !== username)
                      .map((u) => (
                        <option key={u.username} value={u.username}>
                          {u.displayName} ({u.username})
                        </option>
                      ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="bottone pieno"
                  disabled={
                    busy || !target || repository.isReadOnly(project.id)
                  }
                  onClick={() => void act("share", target)}
                >
                  <ShareNetwork aria-hidden="true" />
                  Condividi
                </button>
              </div>
              {details?.members.length ? (
                <ul className={styles.members} aria-label="Utenti abilitati">
                  {details.members.map((member) => (
                    <li key={member}>
                      <span>{member}</span>
                      <button
                        type="button"
                        className="bottone piccolo tenue"
                        disabled={busy || repository.isReadOnly(project.id)}
                        onClick={() => void act("revoke", member)}
                      >
                        <UserMinus aria-hidden="true" />
                        Revoca
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.note}>Nessun altro utente abilitato.</p>
              )}
            </section>
          )}
          {details && (
            <section className={styles.card} aria-label="Cosa è cambiato">
              <h3>Cosa è cambiato dalla versione precedente</h3>
              {details.previous ? (
                changes.length ? (
                  <ul className={styles.changes} data-testid="confronto-versioni">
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
                    Nessuna differenza negli elementi del progetto.
                  </p>
                )
              ) : (
                <p className={styles.note}>
                  Nessuna versione precedente salvata sul server.
                </p>
              )}
            </section>
          )}
          {details && (
            <section className={styles.card} aria-label="Registro delle modifiche">
              <div className={styles.head}>
                <h3>Registro delle modifiche</h3>
                <button
                  type="button"
                  className="bottone tenue piccolo"
                  disabled={busy}
                  onClick={async () => {
                    try {
                      setDetails(await repository.refresh(project.id));
                    } catch (failure) {
                      setError((failure as Error).message);
                    }
                  }}
                >
                  <ArrowClockwise aria-hidden="true" />
                  Aggiorna registro
                </button>
              </div>
              <ol className={styles.audit}>
                {details.audit.toReversed().map((entry, i) => (
                  <li key={`${entry.at}-${i}`}>
                    {new Date(entry.at).toLocaleString("it-IT")} ·{" "}
                    {entry.username} · {entry.action} · v{entry.revision}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </FullscreenDialog>
    </>
  );
}
