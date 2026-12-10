"use client";
import type { Project } from "@/schemas/project";
import { scenarioProject } from "@/domain/scenarios";
import { estimateSeasonal } from "@/domain/seasonal/estimate";
import { formatNumber } from "@/utils/format";

/**
 * Card "Consumi stagionali (stima)" nella pagina Controlli: una riga per
 * scenario (l'attivo è evidenziato). Con scenari presenti niente riga sul
 * progetto intero: mescolerebbe gli impianti delle alternative A/B. Senza
 * scenari, una sola riga "Progetto".
 */
export function SeasonalEstimates({ project }: { project: Project }) {
  const assumptions = project.projectSettings.seasonalAssumptions;
  const rows = project.scenarios.length
    ? project.scenarios.map((scenario) => ({
        key: scenario.id,
        label: scenario.label,
        active: project.activeScenarioId === scenario.id,
        estimate: estimateSeasonal(
          scenarioProject(project, scenario.id),
          assumptions,
        ),
      }))
    : [
        {
          key: "progetto",
          label: "Progetto",
          active: false,
          estimate: estimateSeasonal(project, assumptions),
        },
      ];
  return (
    <section aria-label="Consumi stagionali (stima)">
      <h3>Consumi stagionali (stima)</h3>
      <p className="nota">
        Stima preliminare, non una certificazione energetica. Il carico di
        raffrescamento è approssimato con il carico termico di progetto; le
        efficienze vengono dai valori stagionali SCOP/SEER di catalogo (e,
        dove non pubblicati, da COP/EER nominali o al punto operativo
        selezionato), con riserva delle assunzioni dove mancano. Impostazioni
        in Impostazioni progetto → Metodo termico.
      </p>
      <div className="elenco">
        {rows.map((row) => (
          <div className="voce" key={row.key}>
            <div>
              <strong>
                {row.label}
                {row.active ? " (scenario attivo)" : ""}
              </strong>
              <p className="nota">
                {formatNumber(row.estimate.totals.designLoadKw)} kW termici
                assegnati ·{" "}
                {formatNumber(
                  row.estimate.totals.thermalHeatingKwh +
                    row.estimate.totals.thermalCoolingKwh,
                )}{" "}
                kWh termici/anno · elettrici{" "}
                {row.estimate.totals.electricKwh === null
                  ? "— (non determinabile)"
                  : `${formatNumber(row.estimate.totals.electricKwh)} kWh/anno`}{" "}
                ·{" "}
                {row.estimate.totals.costEuro === null
                  ? "—"
                  : `${formatNumber(row.estimate.totals.costEuro)} €/anno`}
                {!row.estimate.totals.electricComplete &&
                  row.estimate.totals.electricKwh !== null &&
                  " (parziale: qualche impianto senza generatore elettrico)"}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export type ContoTermicoCardState =
  | { kind: "placeholder" }
  | { kind: "estimate"; scenarioId: string | null };

/**
 * F4: con scenari presenti ma nessuno attivo/risolvibile niente stima sul
 * progetto intero (scenarioProject con null sommerrebbe le alternative A/B):
 * la pagina Conto Termico mostra un segnaposto e nessun totale.
 */
export function contoTermicoCardState(
  project: Pick<Project, "scenarios" | "activeScenarioId">,
): ContoTermicoCardState {
  if (project.scenarios.length > 0) {
    const active = project.scenarios.find(
      (scenario) => scenario.id === project.activeScenarioId,
    );
    return active
      ? { kind: "estimate", scenarioId: active.id }
      : { kind: "placeholder" };
  }
  return { kind: "estimate", scenarioId: null };
}
