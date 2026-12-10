"use client";
import {
  DEFAULT_CONTOTERMINO,
  type ContotermicoSettings,
  type Project,
} from "@/schemas/project";
import { scenarioProject } from "@/domain/scenarios";
import { estimateSeasonal } from "@/domain/seasonal/estimate";
import {
  CONTOTERMINO_INTENSITY,
  estimateContoTermico,
  type ContoTermicoMachineEstimate,
} from "@/domain/contotermico/estimate";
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
    <>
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
    <ContoTermicoCard project={project} />
    </>
  );
}

/** Motivo principale di esclusione: salta le note di derivazione in testa alla lista. */
function blockingReason(generator: ContoTermicoMachineEstimate): string {
  return (
    generator.reasons.find((reason) =>
      /sotto la soglia|assenti|non ammissibil|oltre 2\.000|non trovata|non disponibile|non valutabil/i.test(
        reason,
      ),
    ) ??
    generator.reasons[0] ??
    ""
  );
}

export type ContoTermicoCardState =
  | { kind: "placeholder" }
  | { kind: "estimate"; scenarioId: string | null };

/**
 * F4: con scenari presenti ma nessuno attivo/risolvibile niente stima sul
 * progetto intero (scenarioProject con null sommerrebbe le alternative A/B):
 * la card mostra un segnaposto e nessun totale.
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

/**
 * Card "Conto Termico 3.0 (stima)" nella pagina Controlli: stima per macchina
 * (DM 7/8/2025, III.A) sullo scenario attivo. Non entra in distinta né nel dossier.
 */
export function ContoTermicoCard({ project }: { project: Project }) {
  const settings: ContotermicoSettings = {
    ...DEFAULT_CONTOTERMINO,
    ...(project.projectSettings.contotermico ?? {}),
  };
  const activeScenario = project.scenarios.find(
    (scenario) => scenario.id === project.activeScenarioId,
  );
  const cardState = contoTermicoCardState(project);
  const estimate =
    cardState.kind === "estimate"
      ? estimateContoTermico(scenarioProject(project, cardState.scenarioId))
      : null;
  const annualEligibleEuro = estimate
    ? estimate.generators
        .filter((g) => g.eligible)
        .reduce((sum, g) => sum + g.iaEuroYear, 0)
    : 0;
  const extraWarnings = estimate
    ? estimate.structuralWarnings.filter(
        (warning) =>
          !warning.startsWith("Sostituzione di un generatore esistente") &&
          !warning.startsWith("Nessun altro incentivo"),
      )
    : [];
  return (
    <section aria-label="Conto Termico 3.0 (stima)">
      <h3>
        Conto Termico 3.0 (stima)
        {activeScenario
          ? ` — scenario: ${activeScenario.label} (attivo)`
          : " — progetto"}
      </h3>
      {!settings.replacesExistingGenerator && (
        <div role="alert" className="warning">
          Stima ipotetica: il Conto Termico richiede la sostituzione di un
          generatore esistente — dichiaralo in Impostazioni → Metodo termico
        </div>
      )}
      {!settings.noOtherIncentives && (
        <p className="nota">
          Avviso cumulo: senza la dichiarazione di nessun altro incentivo, la
          stima presuppone di non cumulare il Conto Termico con Ecobonus o
          altri incentivi statali sulle stesse spese ammissibili.
        </p>
      )}
      {extraWarnings.map((warning) => (
        <p className="nota" key={warning}>
          {warning}
        </p>
      ))}
      {!estimate ? (
        <p className="nota">
          Attiva uno scenario per vedere la stima Conto Termico (evita di
          sommare alternative)
        </p>
      ) : estimate.generators.length === 0 ? (
        <p className="nota">
          Nessun generatore incentivabile presente (PdC/split/VRV/canalizzati
          assenti o senza dati stagionali)
        </p>
      ) : (
        <>
          <table className="tabella">
            <thead>
              <tr>
                <th>Macchina</th>
                <th>Tecnologia / classe</th>
                <th>Prated</th>
                <th>SCOP usato</th>
                <th>€/anno</th>
              </tr>
            </thead>
            <tbody>
              {estimate.generators.map((generator) => (
                <tr key={generator.systemId}>
                  <td>{generator.label}</td>
                  <td>{generator.category}</td>
                  <td>
                    {generator.pratedKw === null
                      ? "—"
                      : `${formatNumber(generator.pratedKw)} kW`}
                  </td>
                  <td>
                    {generator.scopUsed === null
                      ? "—"
                      : formatNumber(generator.scopUsed)}
                    {generator.preciseCtData && (
                      <span className="nota"> (dati dichiarati)</span>
                    )}
                    {generator.derivedScop && (
                      <span className="nota"> (SCOP derivato da ηs)</span>
                    )}
                    {generator.derivedEta && (
                      <span className="nota"> (ηs derivata da SCOP)</span>
                    )}
                    {generator.reasons.some((reason) =>
                      reason.includes("catalogo corrente"),
                    ) && (
                      <span className="nota"> (SCOP da catalogo corrente)</span>
                    )}
                  </td>
                  <td>
                    {generator.eligible
                      ? `${formatNumber(generator.iaEuroYear)} €`
                      : `Non ammesso — ${blockingReason(generator)}`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="nota">
            ΣPrated {formatNumber(estimate.totalPratedKw)} kW ·{" "}
            {formatNumber(annualEligibleEuro)} €/anno · {estimate.years} anni
            · totale formula {formatNumber(estimate.formulaTotalEuro)} € ·{" "}
            {estimate.capEuro === null
              ? "nessun massimale (spesa non indicata)"
              : `massimale ${formatNumber(estimate.capEuro)} € (${Math.round(
                  CONTOTERMINO_INTENSITY[settings.subjectType] * 100,
                )}% di ${formatNumber(settings.eligibleSpendEuro ?? 0)} €)`}
            {" · "}
            <strong>
              totale spettante stimato {formatNumber(estimate.totalEuro)} €
            </strong>
            {estimate.singlePayment && " · rata unica"}
          </p>
        </>
      )}
      <p className="nota">
        Canalizzati valutati come split/VRF per potenza; la categoria
        fixed-double-duct (Ci 0,200) non è applicata in v1.
      </p>
      <p className="nota">
        Prated da punto operativo di catalogo, non da Scheda Prodotto ErP:
        importi indicativi.
      </p>
      <p className="nota">
        Checklist documentale: ≤35 kW: certificazione produttore se incentivo
        &gt;3.500 €; &gt;35 kW: asseverazione tecnico; ≥200 kWt ante-operam:
        diagnosi + APE.
      </p>
      <p className="nota">
        Stima di preventivazione: importi non inseriti in distinta né nel
        dossier.
      </p>
    </section>
  );
}
