"use client";
import { useCallback, useMemo, useRef, useState } from "react";
import { PencilSimple } from "@phosphor-icons/react";
import type { Project } from "@/schemas/project";
import { scenarioProject } from "@/domain/scenarios";
import {
  estimateContoTermico,
  type ContoTermicoEstimate,
} from "@/domain/contotermico/estimate";
import { formatNumber } from "@/utils/format";
import { contoTermicoCardState } from "./SeasonalEstimates";

export type HeaderAmountState =
  | { kind: "amount"; euro: number }
  | { kind: "placeholder"; euro: null }
  | { kind: "noComune"; euro: null }
  | { kind: "noGenerators"; euro: null }
  | { kind: "noneEligible"; euro: null };

/**
 * Mappa lo stato della pagina Conto Termico nel chip di testata. Con scenari
 * presenti ma nessuno attivo niente stima sul progetto intero (F4):
 * placeholder anche se `estimate` venisse passato per errore.
 */
export function headerAmountState(
  project: Pick<Project, "scenarios" | "activeScenarioId" | "comune">,
  estimate: Pick<ContoTermicoEstimate, "generators" | "totalEuro"> | null,
): HeaderAmountState {
  if (contoTermicoCardState(project).kind === "placeholder")
    return { kind: "placeholder", euro: null };
  if (!project.comune?.trim()) return { kind: "noComune", euro: null };
  if (!estimate || estimate.generators.length === 0)
    return { kind: "noGenerators", euro: null };
  if (estimate.totalEuro > 0)
    return { kind: "amount", euro: estimate.totalEuro };
  return { kind: "noneEligible", euro: null };
}

export type RenameLabelResult =
  | { ok: true; label: string }
  | { ok: false; error: string };

/**
 * Normalizzazione del rename inline, stesse regole di ProjectSettings/dominio:
 * trim, vuoto → errore col messaggio di `renameScenario`, tetto 100 caratteri
 * (là `maxLength={100}` sull'input; qui anche taglio difensivo). Il dominio
 * resta l'autorità finale: un suo throw viene mostrato inline dal componente.
 */
export function normalizeRenameLabel(raw: string): RenameLabelResult {
  const label = raw.trim().slice(0, 100);
  if (!label)
    return { ok: false, error: "Il nome dello scenario è obbligatorio." };
  return { ok: true, label };
}

export function HeaderScenarioAmount({
  project,
  estimate: estimateProp,
  readOnly,
  onSelectScenario,
  onRenameScenario,
  onOpenContoTermico,
}: {
  project: Project;
  /** Stima calcolata dal chiamante; senza prop, calcolo memoizzato interno. */
  estimate?: ContoTermicoEstimate | null;
  readOnly?: boolean;
  onSelectScenario(id: string): void;
  /** Assente → nessun pulsante di rename (callsite senza wiring invariati). */
  onRenameScenario?(id: string, label: string): void;
  onOpenContoTermico(): void;
}) {
  const fallbackEstimate = useMemo<ContoTermicoEstimate | null>(() => {
    if (estimateProp !== undefined || !project.comune?.trim()) return null;
    const cardState = contoTermicoCardState(project);
    return cardState.kind === "estimate"
      ? estimateContoTermico(scenarioProject(project, cardState.scenarioId))
      : null;
  }, [project, estimateProp]);
  const estimate = estimateProp !== undefined ? estimateProp : fallbackEstimate;

  // Scenario corrente: stessa precedenza già usata dal value della select
  // (attivo → finale → primo), estratta per riusarla come target del rename.
  const currentScenario =
    project.scenarios.find((s) => s.id === project.activeScenarioId) ??
    project.scenarios.find((s) => s.id === project.finalScenarioId) ??
    project.scenarios[0];

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelledRef = useRef(false);
  // Callback stabile: gira solo al mount (focus+selezione una volta sola);
  // col ref inline React lo richiamerebbe a ogni render, riselezionando il
  // testo a ogni tasto premuto.
  const renameInputRef = useCallback((el: HTMLInputElement | null) => {
    inputRef.current = el;
    if (el) {
      el.focus();
      el.select();
    }
  }, []);

  const startRename = () => {
    if (!currentScenario) return;
    cancelledRef.current = false;
    setDraft(currentScenario.label);
    setError(null);
    setEditing(true);
  };

  // Blur conferma come Enter, tranne: Esc annulla (cancelledRef impedisce la
  // conferma al blur che segue) e un blur con campo vuoto annulla ripristinando
  // la label precedente. Enter con campo vuoto resta in input con l'errore.
  const commitRename = (source: "enter" | "blur") => {
    if (!currentScenario || !onRenameScenario) {
      setEditing(false);
      return;
    }
    if (source === "blur" && cancelledRef.current) {
      cancelledRef.current = false;
      setEditing(false);
      setError(null);
      return;
    }
    const result = normalizeRenameLabel(draft);
    if (!result.ok) {
      if (source === "enter") setError(result.error);
      else {
        setEditing(false);
        setError(null);
      }
      return;
    }
    if (result.label === currentScenario.label) {
      setEditing(false);
      setError(null);
      return;
    }
    try {
      onRenameScenario(currentScenario.id, result.label);
      setEditing(false);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Rinomina non riuscita.");
      if (source === "blur") inputRef.current?.focus();
    }
  };

  const state = headerAmountState(project, estimate);
  const amountLabel =
    state.kind === "amount"
      ? `Conto Termico stimato ${formatNumber(state.euro, 0)} €: apri la pagina Conto Termico`
      : "Conto Termico stimato: apri la pagina Conto Termico";
  const buttonText =
    state.kind === "amount"
      ? `${formatNumber(state.euro, 0)} €`
      : "Conto Termico";
  const buttonTitle =
    state.kind === "amount" && estimate
      ? estimate.singlePayment
        ? `Conto Termico 3.0 stimato: totale ${formatNumber(state.euro)} € in rata unica (vedi pagina Conto Termico)`
        : `Conto Termico 3.0 stimato: totale ${formatNumber(state.euro)} € su ${estimate.years} anni (vedi pagina Conto Termico)`
      : state.kind === "placeholder"
        ? "Attiva uno scenario per vedere la stima Conto Termico"
        : state.kind === "noComune"
          ? "Imposta il comune nelle Impostazioni progetto per vedere l'importo del Conto Termico"
          : state.kind === "noGenerators"
            ? "Nessun generatore incentivabile presente nel progetto"
            : "Nessun generatore ammesso al Conto Termico (vedi pagina Conto Termico)";

  return (
    <div className="scenario-testata">
      {currentScenario &&
        (editing ? (
          <>
            <input
              ref={renameInputRef}
              aria-label="Nome alternativa"
              value={draft}
              maxLength={100}
              onChange={(e) => {
                setDraft(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitRename("enter");
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  cancelledRef.current = true;
                  setEditing(false);
                  setError(null);
                }
              }}
              onBlur={() => commitRename("blur")}
            />
            {error && (
              <span className="rename-scenario-errore" role="alert">
                {error}
              </span>
            )}
          </>
        ) : (
          <>
            <select
              aria-label="Scenario Conto Termico"
              value={currentScenario.id}
              disabled={readOnly}
              onChange={(e) =>
                onSelectScenario(
                  e.target.value ||
                    project.scenarios.find(
                      (s) => s.id === project.finalScenarioId,
                    )?.id ||
                    project.scenarios[0].id,
                )
              }
            >
              {project.scenarios.map((scenario) => (
                <option key={scenario.id} value={scenario.id}>
                  {scenario.label}
                  {scenario.id === project.finalScenarioId ? " (finale)" : ""}
                </option>
              ))}
            </select>
            {onRenameScenario && !readOnly && (
              <button
                type="button"
                className="bottone piccolo tenue comando-icona"
                aria-label={`Rinomina alternativa ${currentScenario.label}`}
                title="Rinomina alternativa"
                onClick={startRename}
              >
                <PencilSimple aria-hidden="true" />
              </button>
            )}
          </>
        ))}
      <button
        type="button"
        className="bottone piccolo tenue"
        aria-label={amountLabel}
        title={buttonTitle}
        onClick={onOpenContoTermico}
      >
        {buttonText}
      </button>
    </div>
  );
}
