"use client";
import { useMemo } from "react";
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

export function HeaderScenarioAmount({
  project,
  estimate: estimateProp,
  readOnly,
  onSelectScenario,
  onOpenContoTermico,
}: {
  project: Project;
  /** Stima calcolata dal chiamante; senza prop, calcolo memoizzato interno. */
  estimate?: ContoTermicoEstimate | null;
  readOnly?: boolean;
  onSelectScenario(id: string): void;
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
      ? `Conto Termico 3.0 stimato: totale ${formatNumber(state.euro)} € su ${estimate.years} anni (vedi pagina Conto Termico)`
      : state.kind === "placeholder"
        ? "Attiva uno scenario per vedere la stima Conto Termico"
        : state.kind === "noComune"
          ? "Imposta il comune nelle Impostazioni progetto per vedere l'importo del Conto Termico"
          : state.kind === "noGenerators"
            ? "Nessun generatore incentivabile presente nel progetto"
            : "Nessun generatore ammesso al Conto Termico (vedi pagina Conto Termico)";

  return (
    <div className="scenario-testata">
      {project.scenarios.length > 0 && (
        <select
          aria-label="Scenario Conto Termico"
          value={
            project.activeScenarioId &&
            project.scenarios.some((s) => s.id === project.activeScenarioId)
              ? project.activeScenarioId
              : project.scenarios.some(
                    (s) => s.id === project.finalScenarioId,
                  )
                ? (project.finalScenarioId as string)
                : project.scenarios[0].id
          }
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
      )}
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
