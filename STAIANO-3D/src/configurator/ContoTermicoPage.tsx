"use client";
import { useMemo } from "react";
import {
  ArrowLeft,
  CalendarCheck,
  Certificate,
  CircleDashed,
  ClipboardText,
  Coins,
  FileText,
  GearSix,
  MapPin,
  Stack,
  WarningCircle,
} from "@phosphor-icons/react";
import {
  DEFAULT_CONTOTERMINO,
  type ContotermicoSettings,
  type Project,
} from "@/schemas/project";
import { scenarioProject } from "@/domain/scenarios";
import {
  CONTOTERMINO_INTENSITY,
  QUF_HOURS_PER_CLIMATE_ZONE,
  estimateContoTermico,
  type ContoTermicoEstimate,
  type ContoTermicoMachineEstimate,
} from "@/domain/contotermico/estimate";
import { formatNumber } from "@/utils/format";
import { contoTermicoCardState } from "./SeasonalEstimates";
import { headerAmountState } from "./HeaderScenarioAmount";
import styles from "./ContoTermicoPage.module.css";

/**
 * Motivo principale di esclusione: salta le note di derivazione in testa alla lista.
 * (Spostato qui dalla vecchia card in Controlli, stesso comportamento.)
 */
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

const SUBJECT_LABELS: Record<ContotermicoSettings["subjectType"], string> = {
  privato: "Privato",
  pa: "PA",
  paSpecial: "PA casi 100%",
  impresaPiccola: "Impresa piccola",
  impresaMedia: "Impresa media",
  impresaGrande: "Impresa grande",
  etsNonEconomico: "ETS non economico",
};

/**
 * Pagina dedicata "Conto Termico": stima preliminare (DM 7/8/2025, III.A)
 * sullo scenario attivo. Formula e stati riusano estimate.ts e
 * headerAmountState; nessun importo entra in distinta né nel dossier.
 */
export function ContoTermicoPage({
  project,
  estimate: estimateProp,
  onOpenSettings,
  onBack,
}: {
  project: Project;
  /** Stima calcolata dal chiamante; senza prop, calcolo memoizzato interno. */
  estimate?: ContoTermicoEstimate | null;
  onOpenSettings(): void;
  /** Ritorno all'editor (testa e fondo pagina). */
  onBack(): void;
}) {
  const settings: ContotermicoSettings = {
    ...DEFAULT_CONTOTERMINO,
    ...(project.projectSettings.contotermico ?? {}),
  };
  const activeScenario = project.scenarios.find(
    (scenario) => scenario.id === project.activeScenarioId,
  );
  const fallbackEstimate = useMemo<ContoTermicoEstimate | null>(() => {
    if (estimateProp !== undefined || !project.comune?.trim()) return null;
    const cardState = contoTermicoCardState(project);
    return cardState.kind === "estimate"
      ? estimateContoTermico(scenarioProject(project, cardState.scenarioId))
      : null;
  }, [project, estimateProp]);
  const estimate =
    estimateProp !== undefined ? estimateProp : fallbackEstimate;
  const state = headerAmountState(project, estimate);
  const extraWarnings = estimate
    ? estimate.structuralWarnings.filter(
        (warning) =>
          !warning.startsWith("Sostituzione di un generatore esistente") &&
          !warning.startsWith("Nessun altro incentivo"),
      )
    : [];
  const zonaText = project.comune
    ? `${project.comune}${project.provincia ? ` (${project.provincia})` : ""} · Zona ${settings.climateZone}`
    : `Zona ${settings.climateZone}`;
  const capText = estimate
    ? estimate.capEuro === null
      ? "nessun massimale (spesa non indicata)"
      : `massimale ${formatNumber(estimate.capEuro)} € (${Math.round(
          CONTOTERMINO_INTENSITY[settings.subjectType] * 100,
        )}% di ${formatNumber(settings.eligibleSpendEuro ?? 0)} €)`
    : "";

  const emptyStates = {
    placeholder: {
      Icon: Stack,
      title: "Nessuno scenario attivo",
      text: "Attiva uno scenario per vedere la stima Conto Termico (evita di sommare alternative).",
    },
    noComune: {
      Icon: MapPin,
      title: "Comune non impostato",
      text: "Imposta il comune nelle Impostazioni progetto per vedere l'importo del Conto Termico stimato per la zona climatica del comune.",
    },
    noGenerators: {
      Icon: CircleDashed,
      title: "Nessun generatore incentivabile",
      text: "Nessun generatore incentivabile presente (PdC/split/VRV/canalizzati assenti o senza dati stagionali).",
    },
    noneEligible: {
      Icon: WarningCircle,
      title: "Nessun generatore ammesso",
      text: "Nessun generatore ammesso al Conto Termico: i motivi di esclusione sono indicati nel dettaglio per macchina qui sotto.",
    },
  } as const;
  const emptyState =
    state.kind === "amount"
      ? emptyStates.noneEligible
      : emptyStates[state.kind];
  const EmptyIcon = emptyState.Icon;

  return (
    <main className={`pagina ${styles.root}`}>
      <button
        type="button"
        className="bottone tenue indietro-pagina"
        onClick={onBack}
        aria-label="Torna al progetto"
      >
        <ArrowLeft size={18} aria-hidden="true" />
        Indietro
      </button>
      <div>
        <h1 className={styles.titolo}>Conto Termico 3.0</h1>
        <p className="nota">
          DM 7 agosto 2025 · intervento III.A, sostituzione con pompe di calore
        </p>
      </div>
      <header className={styles.contesto}>
        <p className={styles.contestoNome}>
          {activeScenario
            ? `${activeScenario.label} · scenario attivo`
            : "Progetto"}
        </p>
        <div className={styles.badgeRow}>
          <span className="etichetta tinta">{zonaText}</span>
          <span className="etichetta">{SUBJECT_LABELS[settings.subjectType]}</span>
        </div>
      </header>

      <div className={styles.avvisi}>
        {!settings.replacesExistingGenerator && (
          <div role="alert" className={styles.alertConto}>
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
      </div>

      {state.kind === "amount" && estimate ? (
        <section className={styles.importo} aria-label="Totale stimato spettante">
          <p className={styles.importoEtichetta}>Totale stimato spettante</p>
          <p className={styles.importoValore}>
            {formatNumber(estimate.totalEuro, 0)} €
          </p>
          <p className={styles.importoDettaglio}>
            {estimate.singlePayment ? (
              <Coins weight="bold" aria-hidden="true" />
            ) : (
              <CalendarCheck weight="bold" aria-hidden="true" />
            )}
            <span>
              {estimate.singlePayment
                ? `${formatNumber(estimate.totalEuro, 0)} € in rata unica · ${capText}`
                : `${formatNumber(estimate.totalEuro / estimate.years)} €/anno · ${estimate.years} rate annuali · ${capText}`}
            </span>
          </p>
        </section>
      ) : (
        <section className={styles.pannelloVuoto} aria-label={emptyState.title}>
          <span className={styles.iconaVuoto} aria-hidden="true">
            <EmptyIcon weight="bold" />
          </span>
          <h2>{emptyState.title}</h2>
          <p>{emptyState.text}</p>
          {state.kind === "placeholder" ? (
            <p className={styles.vuotoAzione}>
              Seleziona uno scenario in testata o nella barra laterale.
            </p>
          ) : (
            <button type="button" className="bottone pieno" onClick={onOpenSettings}>
              <GearSix aria-hidden="true" /> Apri impostazioni
            </button>
          )}
        </section>
      )}

      {estimate && estimate.generators.length > 0 && (
        <>
          <section className={styles.sezione} aria-label="Dettaglio per macchina">
            <h2 className={styles.titoloSezione}>Dettaglio per macchina</h2>
            <div className={styles.tabellaWrap}>
              <table className="tabella">
                <thead>
                  <tr>
                    <th>Macchina</th>
                    <th>Tecnologia / classe</th>
                    <th className="numero">Prated</th>
                    <th className="numero">SCOP usato</th>
                    <th className="numero">kp</th>
                    <th className="numero">Ci €/kWht</th>
                    <th className="numero">€/anno</th>
                  </tr>
                </thead>
                <tbody>
                  {estimate.generators.map((generator) => (
                    <tr key={generator.systemId}>
                      <td>{generator.label}</td>
                      <td>{generator.category}</td>
                      <td className="numero">
                        {generator.pratedKw === null
                          ? "—"
                          : `${formatNumber(generator.pratedKw)} kW`}
                      </td>
                      <td className="numero">
                        {generator.scopUsed === null
                          ? "—"
                          : formatNumber(generator.scopUsed)}
                        {generator.preciseCtData && (
                          <span className={styles.scopNota}>dati dichiarati</span>
                        )}
                        {generator.derivedScop && (
                          <span className={styles.scopNota}>SCOP derivato da ηs</span>
                        )}
                        {generator.derivedEta && (
                          <span className={styles.scopNota}>ηs derivata da SCOP</span>
                        )}
                        {generator.reasons.some((reason) =>
                          reason.includes("catalogo corrente"),
                        ) && (
                          <span className={styles.scopNota}>
                            SCOP da catalogo corrente
                          </span>
                        )}
                      </td>
                      <td className="numero">
                        {generator.kp > 0 ? formatNumber(generator.kp) : "—"}
                      </td>
                      <td className="numero">{generator.ci.toFixed(3).replace(".", ",")}</td>
                      <td className="numero">
                        {generator.eligible
                          ? `${formatNumber(generator.iaEuroYear)} €`
                          : `Non ammesso — ${blockingReason(generator)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="nota">
              Incentivo annuo = Prated × Quf × (1 − 1/SCOP) × kp × Ci, con kp =
              ηs / ηs minima Ecodesign. Annualità: 2 fino a 35 kW, 5 oltre.
              Rata unica fino a 15.000 €.
            </p>
            <p className="nota">
              Canalizzati valutati come split/VRF per potenza; la categoria
              fixed-double-duct (Ci 0,200) non è applicata in v1.
            </p>
            <p className="nota">
              Prated da punto operativo di catalogo, non da Scheda Prodotto ErP:
              importi indicativi.
            </p>
          </section>

          <section className={styles.formula} aria-label="Formula di stima">
            <div className={styles.tuile}>
              <span className={styles.tuileLabel}>Σ Prated</span>
              <span className={styles.tuileValore}>
                {formatNumber(estimate.totalPratedKw)} kW
              </span>
            </div>
            <div className={styles.tuile}>
              <span className={styles.tuileLabel}>Ore zona Quf</span>
              <span className={styles.tuileValore}>
                {formatNumber(QUF_HOURS_PER_CLIMATE_ZONE[settings.climateZone])} h
              </span>
            </div>
            <div className={styles.tuile}>
              <span className={styles.tuileLabel}>Totale formula</span>
              <span className={styles.tuileValore}>
                {formatNumber(estimate.formulaTotalEuro)} €
              </span>
            </div>
            <div className={styles.tuile}>
              <span className={styles.tuileLabel}>Massimale</span>
              <span className={styles.tuileValore}>
                {estimate.capEuro === null
                  ? "nessuno"
                  : `${formatNumber(estimate.capEuro)} €`}
              </span>
            </div>
          </section>
        </>
      )}

      <section className={styles.sezione} aria-label="Condizioni di accesso">
        <h2 className={styles.titoloSezione}>Condizioni di accesso</h2>
        <ul className={styles.checklist}>
          <li>
            <CircleDashed weight="bold" aria-hidden="true" />
            <span>
              <strong>Solo sostituzione</strong> — generatore esistente e funzionante, stesse stanze servite, edificio non in categoria F. Niente nuove installazioni
            </span>
          </li>
          <li>
            <Stack weight="bold" aria-hidden="true" />
            <span>
              <strong>Potenza</strong> — oltre +10% rispetto a prima serve dimostrare il generatore insufficiente; asseverazione non richiesta fino a 10 kW. Tetto 2.000 kW
            </span>
          </li>
          <li>
            <GearSix weight="bold" aria-hidden="true" />
            <span>
              <strong>Impianto</strong> — equilibratura e valvole termostatiche o regolazione modulante (con le eccezioni delle Regole, §9.9.1)
            </span>
          </li>
          <li>
            <CalendarCheck weight="bold" aria-hidden="true" />
            <span>
              <strong>Scadenza</strong> — richiesta sul Portaltermico entro 90 giorni dalla fine lavori
            </span>
          </li>
        </ul>
        {settings.subjectType.startsWith("impresa") && (
          <p className={styles.alertConto} role="note">
            Imprese: richiesta preliminare al GSE <strong>prima</strong> di
            avviare i lavori o di fare il primo ordine, pena esclusione.
          </p>
        )}
      </section>

      <section className={styles.sezione} aria-label="Checklist documentale">
        <h2 className={styles.titoloSezione}>Checklist documentale</h2>
        <ul className={styles.checklist}>
          <li>
            <Certificate weight="bold" aria-hidden="true" />
            <span>
              <strong>Fino a 35 kW</strong> — certificazione del produttore se incentivo &gt; 3.500 € e macchina non a Catalogo GSE
            </span>
          </li>
          <li>
            <ClipboardText weight="bold" aria-hidden="true" />
            <span>
              <strong>Oltre 35 kW</strong> — asseverazione di un tecnico, più certificazione del produttore se incentivo &gt; 3.500 €
            </span>
          </li>
          <li>
            <FileText weight="bold" aria-hidden="true" />
            <span>
              <strong>Relazione tecnica</strong> — da allegare da 100 kWt o se la macchina fa anche ACS; da conservare da 35 kWt
            </span>
          </li>
          <li>
            <FileText weight="bold" aria-hidden="true" />
            <span>
              <strong>Foto</strong> — targhe, vecchio e nuovo generatore, locale prima e dopo, valvole o regolazione
            </span>
          </li>
          <li>
            <ClipboardText weight="bold" aria-hidden="true" />
            <span>
              <strong>Da conservare</strong> — certificato di smaltimento del vecchio generatore, conformità DM 37/08, libretto d’impianto
            </span>
          </li>
          <li>
            <WarningCircle weight="bold" aria-hidden="true" />
            <span>
              <strong>Edificio intero da 200 kWt</strong> — diagnosi energetica prima e APE dopo
            </span>
          </li>
        </ul>
      </section>

      <section className={styles.cta}>
        <p>Zona climatica, soggetto e spesa ammissibile si impostano qui</p>
        <button type="button" className="bottone pieno" onClick={onOpenSettings}>
          <GearSix aria-hidden="true" /> Apri impostazioni
        </button>
      </section>
      <p className="nota">
        Stima di preventivazione: importi non inseriti in distinta né nel
        dossier. Fonte: Regole Applicative GSE del Conto Termico 3.0.
      </p>
      <button
        type="button"
        className="bottone tenue indietro-pagina"
        onClick={onBack}
        aria-label="Torna al progetto"
      >
        <ArrowLeft size={18} aria-hidden="true" />
        Indietro
      </button>
    </main>
  );
}
