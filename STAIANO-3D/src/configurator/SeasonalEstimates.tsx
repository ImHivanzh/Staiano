"use client";
import type { Project } from "@/schemas/project";
import { scenarioProject } from "@/domain/scenarios";
import { installationLabels } from "@/domain/installations";
import {
  estimateSeasonal,
  type SeasonalEstimate,
  type SeasonalInstallationEstimate,
} from "@/domain/seasonal/estimate";
import { formatNumber } from "@/utils/format";

/** Come EcoclimaBill: valuta it-IT, mai somme silenziose di valori assenti. */
const money = (euro: number) =>
  euro.toLocaleString("it-IT", { style: "currency", currency: "EUR" });

export type TypeGroup = {
  type: SeasonalInstallationEstimate["type"];
  rows: SeasonalInstallationEstimate[];
  electricKwh: number | null;
  costEuro: number | null;
  /** True solo se una riga CON CARICO (>0 W) ha elettrico/costo null: le righe a carico zero non rendono parziale il gruppo (stessa regola di `electricComplete` in estimate.ts). */
  electricPartial: boolean;
  costPartial: boolean;
};

/** Subtotali per tipologia sulle righe esistenti: elettrico/costo solo se TUTTE le righe con carico del gruppo li hanno. */
export function groupByType(
  installations: SeasonalInstallationEstimate[],
): TypeGroup[] {
  const groups: TypeGroup[] = [];
  for (const row of installations) {
    const group = groups.find((item) => item.type === row.type);
    if (group) group.rows.push(row);
    else
      groups.push({
        type: row.type,
        rows: [row],
        electricKwh: 0,
        costEuro: 0,
        electricPartial: false,
        costPartial: false,
      });
  }
  for (const group of groups) {
    const counted = group.rows.filter((row) => row.designLoadW > 0);
    group.electricPartial =
      counted.length > 0 &&
      counted.some((row) => row.electricTotalKwh === null);
    group.electricKwh = group.electricPartial
      ? null
      : counted.length
        ? counted.reduce((sum, row) => sum + (row.electricTotalKwh ?? 0), 0)
        : null;
    group.costPartial =
      counted.length > 0 && counted.some((row) => row.costEuro === null);
    group.costEuro = group.costPartial
      ? null
      : counted.length
        ? counted.reduce((sum, row) => sum + (row.costEuro ?? 0), 0)
        : null;
  }
  return groups;
}

/**
 * Tabella per tipologia + dettaglio per impianto di UNA stima (scenario o
 * progetto intero). Nessun ricalcolo: solo raggruppamento delle righe di
 * `estimateSeasonal`; i null restano "n/d" nel dettaglio e "—" nel subtotale.
 */
function TypeBreakdown({
  estimate,
  project,
}: {
  estimate: SeasonalEstimate;
  project: Project;
}) {
  const groups = groupByType(estimate.installations);
  if (!groups.length) return null;
  const roomName = (id: string) =>
    project.rooms.find((room) => room.id === id)?.name ?? "Ambiente";
  const nd = "n/d";
  return (
    <>
      <div className="tabella-listino">
        <table>
          <thead>
            <tr>
              <th>Tipologia</th>
              <th>Impianti</th>
              <th>Termico riscaldamento kWh/a</th>
              <th>Termico raffrescamento kWh/a</th>
              <th>Elettrico kWh/a</th>
              <th>Costo €/a</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((group) => (
              <tr key={group.type}>
                <td>{installationLabels[group.type]}</td>
                <td>{group.rows.length}</td>
                <td>
                  {formatNumber(
                    group.rows.reduce(
                      (sum, row) => sum + row.thermalHeatingKwh,
                      0,
                    ),
                  )}
                </td>
                <td>
                  {formatNumber(
                    group.rows.reduce(
                      (sum, row) => sum + row.thermalCoolingKwh,
                      0,
                    ),
                  )}
                </td>
                <td>
                  {group.electricKwh === null ? (
                    <>
                      —{" "}
                      {group.electricPartial && (
                        <small>(parziale, vedi dettaglio)</small>
                      )}
                    </>
                  ) : (
                    formatNumber(group.electricKwh)
                  )}
                </td>
                <td>
                  {group.costEuro === null ? (
                    <>
                      —{" "}
                      {group.costPartial && (
                        <small>(parziale, vedi dettaglio)</small>
                      )}
                    </>
                  ) : (
                    money(group.costEuro)
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {groups.map((group) => (
        <details key={group.type}>
          <summary>
            {installationLabels[group.type]} — dettaglio impianti (
            {group.rows.length})
          </summary>
          {group.rows.map((row) => (
            <p className="nota" key={row.installationId}>
              <strong>{row.name}</strong> · {installationLabels[row.type]}
              {row.roomIds.length
                ? ` · ${row.roomIds.map(roomName).join(", ")}`
                : ""}{" "}
              — termico riscaldamento {formatNumber(row.thermalHeatingKwh)}{" "}
              kWh/a, raffrescamento {formatNumber(row.thermalCoolingKwh)}{" "}
              kWh/a; elettrico riscaldamento{" "}
              {row.electricHeatingKwh === null
                ? nd
                : `${formatNumber(row.electricHeatingKwh)} kWh/a`}
              , raffrescamento{" "}
              {row.electricCoolingKwh === null
                ? nd
                : `${formatNumber(row.electricCoolingKwh)} kWh/a`}
              , totale{" "}
              {row.electricTotalKwh === null
                ? nd
                : `${formatNumber(row.electricTotalKwh)} kWh/a`}
              ; costo{" "}
              {row.costEuro === null ? nd : `${money(row.costEuro)}/a`}; COP{" "}
              {row.cop === null ? nd : formatNumber(row.cop)} / EER{" "}
              {row.eer === null ? nd : formatNumber(row.eer)}.
              {row.efficiencySource && <> Fonte: {row.efficiencySource}.</>}
              {row.efficiencyNote && <> {row.efficiencyNote}</>}
            </p>
          ))}
        </details>
      ))}
    </>
  );
}

/**
 * Card "Consumi e costi per tipologia (stima)" nella pagina Controlli: una
 * riga per scenario (l'attivo è evidenziato) con i totali esistenti e la
 * tabella di dettaglio per tipologia. Con scenari presenti niente riga sul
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
    <section aria-label="Consumi e costi per tipologia (stima)">
      <h3>Consumi e costi per tipologia (stima)</h3>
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
              <TypeBreakdown estimate={row.estimate} project={project} />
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
