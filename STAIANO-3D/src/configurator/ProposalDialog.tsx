"use client";
import { useState } from "react";
import { Sparkle } from "@phosphor-icons/react";
import type { Project } from "@/schemas/project";
import {
  applyProposal,
  buildProposal,
  type Proposal,
  type ProposalStrategy,
} from "@/domain/proposal/propose";
import { useProjectStore } from "@/stores/project-store";
import { FullscreenDialog } from "./FullscreenDialog";
import { NotificationToast } from "./NotificationToast";
import styles from "./ProjectSharing.module.css";

const KIND_LABELS: Record<Proposal["items"][number]["kind"], string> = {
  split: "Split",
  radiator: "Radiatore",
  fanCoil: "Ventilconvettore",
};

/**
 * Beta opt-in: nessuna generazione al montaggio o all'apertura. La proposta
 * nasce solo dal click su "Genera proposta" e le bozze solo dal secondo
 * click esplicito "Crea bozze in pianta".
 */
export function ProposalDialog({ project }: { project: Project }) {
  const readOnly = useProjectStore((s) => s.readOnly);
  const [open, setOpen] = useState(false);
  const [strategy, setStrategy] = useState<ProposalStrategy>("automatica");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [applied, setApplied] = useState<string | null>(null);
  const [error, setError] = useState("");

  function close() {
    setOpen(false);
    setProposal(null);
    setApplied(null);
    setError("");
  }

  function generate() {
    setError("");
    setApplied(null);
    try {
      setProposal(buildProposal(project, { strategy }));
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Generazione della proposta non riuscita.",
      );
    }
  }

  function createDrafts() {
    if (!proposal) return;
    setError("");
    try {
      const result = applyProposal(project, proposal);
      useProjectStore.getState().commit(() => result.project);
      const skippedText = result.failures.length
        ? ` Saltate: ${result.failures
            .map((f) => `${f.label} (${f.reason})`)
            .join(", ")}.`
        : "";
      const placedPumps =
        result.heatPumpsPlaced ?? (result.heatPumpPlaced ? 1 : 0);
      const pumpText = placedPumps
        ? ` Pompe di calore posizionate come bozze: ${placedPumps}.${result.heatPumpNote ? ` ${result.heatPumpNote}` : ""}`
        : result.heatPumpNote
          ? ` ${result.heatPumpNote}`
          : "";
      setApplied(
        `Create ${result.created} bozze;${skippedText}${pumpText} Ora configurale dai pannelli bozza esistenti.`,
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Creazione delle bozze non riuscita.",
      );
    }
  }

  return (
    <>
      <button
        type="button"
        className="aggiungi-piano"
        onClick={() => setOpen(true)}
      >
        <Sparkle aria-hidden="true" />
        Proponi impianto (beta)
      </button>
      <FullscreenDialog
        open={open}
        title="Proponi impianto (beta)"
        onClose={close}
        closeLabel="Chiudi"
      >
        <div className={styles.body}>
          <p className={styles.intro}>
            Genera solo una proposta; il progetto non cambia finché non premi
            Crea bozze. Le bozze create in pianta andranno poi configurate dai
            pannelli esistenti.
          </p>
          {error && <NotificationToast message={error} />}
          <section className={styles.card} aria-label="Strategia proposta">
            <label>
              <span>Strategia</span>
              <select
                style={{ color: "var(--testo)" }}
                value={strategy}
                onChange={(e) => {
                  setStrategy(e.target.value as ProposalStrategy);
                  setProposal(null);
                  setApplied(null);
                }}
              >
                <option value="automatica">
                  Automatica (split fino a 4.000 W, oltre ventilconvettori
                  con PdC)
                </option>
                <option value="split">Split</option>
                <option value="radiatori-pdc">Radiatori + PdC</option>
                <option value="fan-coil-pdc">Ventilconvettori + PdC</option>
                <option value="canalizzato" disabled>
                  Canalizzato (in arrivo)
                </option>
              </select>
            </label>
            <div className={styles.actions}>
              <button
                type="button"
                className="bottone pieno"
                onClick={generate}
              >
                Genera proposta
              </button>
            </div>
          </section>

          {proposal && (
            <section className={styles.card} aria-label="Proposta generata">
              <h3>Proposta</h3>
              {proposal.items.length ? (
                <ul className={styles.members}>
                  {proposal.items.map((item) => (
                    <li key={item.roomId}>
                      <span>
                        <strong>{item.label}</strong> ({Math.round(item.loadW)}{" "}
                        W) — {KIND_LABELS[item.kind]}: {item.productLabel} (
                        {Math.round(item.nominalW)} W)
                        <br />
                        {item.note}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.note}>
                  Nessun apparecchio proposto per le stanze eleggibili.
                </p>
              )}
              {(proposal.heatPumps ?? []).map((pump) => {
                const floorLabel =
                  project.floors.find((f) => f.id === pump.floorId)?.name ??
                  pump.floorId;
                return (
                  <p className={styles.status} key={pump.floorId}>
                    Pompa di calore — {floorLabel}:{" "}
                    <strong>{pump.label}</strong> (
                    {Math.round(pump.capacityW)} W) — {pump.note}
                  </p>
                );
              })}
              {(proposal.heatPumps ?? []).length === 0 &&
                proposal.heatPump && (
                  <p className={styles.status}>
                    Pompa di calore proposta:{" "}
                    <strong>{proposal.heatPump.productLabel}</strong> (
                    {Math.round(proposal.heatPump.capacityW)} W) —{" "}
                    {proposal.heatPump.note}
                  </p>
                )}
              {(proposal.uncoveredHeatPumpFloors ?? []).map((floor) => (
                <p className={styles.note} key={floor.floorId}>
                  {floor.label}: nessuna PdC a catalogo copre il carico —
                  salta
                </p>
              ))}
              {proposal.skipped.length > 0 && (
                <p className={styles.note}>
                  Saltate:{" "}
                  {proposal.skipped
                    .map((s) => `${s.roomLabel} (${s.reason})`)
                    .join(", ")}
                </p>
              )}
              {applied ? (
                <p className={styles.status}>{applied}</p>
              ) : (
                <div className={styles.actions}>
                  <button
                    type="button"
                    className="bottone pieno"
                    disabled={readOnly || !proposal.items.length}
                    onClick={createDrafts}
                  >
                    Crea bozze in pianta
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      </FullscreenDialog>
    </>
  );
}
