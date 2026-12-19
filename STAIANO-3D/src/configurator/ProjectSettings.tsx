"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "@phosphor-icons/react";
import {
  CONTOTERMINO_CLIMATE_ZONES,
  CONTOTERMINO_SUBJECT_TYPES,
  type ContotermicoSettings,
  type Project,
} from "@/schemas/project";
import {
  newId,
  normalizeProjectCode,
  PROJECT_CODE_PATTERN,
  projectCodeConflict,
} from "@/domain/project";
import {
  applyWallThicknessPreservingInterior,
  growWallThickness,
  WALL_THICKNESS_STEP_M,
} from "@/domain/geometry/wall-thickness";
import { ArrowLeft } from "@phosphor-icons/react";
import { useProjectStore } from "@/stores/project-store";
import { numberFromForm } from "@/utils/format";
import {
  assignInstallationScenario,
  createScenario,
  deleteScenario,
  renameScenario,
  setFinalScenario,
} from "@/domain/scenarios";
import { installationLabels } from "@/domain/installations";
import { LengthInput } from "./LengthInput";
import { ComuneField } from "./ComuneField";
import { SiteContextPanel } from "./SiteContextPanel";
import {
  cercaComuni,
  loadComuni,
  type ComuneInfo,
} from "@/domain/comuni";
import styles from "./ProjectSettings.module.css";

/** Pianta di un angolo: la faccia interna resta ferma, lo spessore si aggiunge fuori. */
function WallGrowthSketch() {
  return (
    <figure className="schema-muri">
      <svg
        viewBox="0 0 260 130"
        role="img"
        aria-label="Lo spessore dei muri esterni cresce verso l’esterno, la faccia interna e la stanza restano ferme"
      >
        <rect x="70" y="30" width="170" height="90" className="schema-stanza" />
        <path d="M58 120V18H240V30H70V120Z" className="schema-muro-nuovo" />
        <path d="M70 120V30H240" className="schema-faccia" />
        <path d="M70 75H30M30 75l7-4M30 75l7 4" className="schema-freccia" />
        <path d="M155 30V6M155 6l-4 7M155 6l4 7" className="schema-freccia" />
        <text x="155" y="80" textAnchor="middle" className="schema-testo">
          stanza invariata
        </text>
        <text x="30" y="92" textAnchor="middle" className="schema-testo">
          esterno
        </text>
      </svg>
      <figcaption>
        <strong>Come crescono i muri esterni</strong>
        <span>
          La linea scura è la faccia interna: resta dov’è. Il muro in più si
          aggiunge solo verso l’esterno, quindi le misure interne non cambiano.
        </span>
      </figcaption>
    </figure>
  );
}

export function ProjectSettings({
  project,
  takenCodes = [],
  onBack,
}: {
  project: Project;
  takenCodes?: string[];
  /** Ritorno all'editor; senza, la testata non mostra il comando indietro. */
  onBack?: () => void;
}) {
  const commit = useProjectStore((state) => state.commit),
    setFloor = useProjectStore((state) => state.setFloor),
    [code, setCode] = useState(project.code),
    [codeError, setCodeError] = useState(""),
    [ctZone, setCtZone] = useState<ContotermicoSettings["climateZone"]>(
      project.projectSettings.contotermico.climateZone,
    ),
    [thermalMethod, setThermalMethod] = useState(
      project.projectSettings.thermalMethod,
    ),
    [comuneSelezionato, setComuneSelezionato] = useState<ComuneInfo | null>(
      () =>
        project.comune
          ? {
              nome: project.comune,
              provincia: project.provincia ?? "",
              zona: project.projectSettings.contotermico.climateZone,
            }
          : null,
    );
  // Stato corrente letto dall'effetto asincrono qui sotto (le closure
  // dell'effetto restano al primo render): se nel frattempo l'utente ha
  // già cambiato zona o comune, il dataset non deve sovrascrivere nulla.
  const ctZoneCorrente = useRef(ctZone);
  const comuneCorrente = useRef(comuneSelezionato);
  useEffect(() => {
    ctZoneCorrente.current = ctZone;
    comuneCorrente.current = comuneSelezionato;
  });
  // Comune già salvato: la zona «Dal comune» deve essere quella reale del
  // dataset, non quella salvata (un legacy divergente resterebbe congelato).
  // Dataset non caricato o comune assente: stato salvato invariato.
  useEffect(() => {
    if (!project.comune) return;
    let vivo = true;
    const comuneSalvato = project.comune;
    const provinciaSalvata = project.provincia;
    const zonaSalvata = project.projectSettings.contotermico.climateZone;
    loadComuni()
      .then((lista) => {
        if (!vivo) return;
        const normalizza = (value: string) => value.trim().toLowerCase();
        const trovato =
          lista.find(
            (comune) =>
              normalizza(comune.nome) === normalizza(comuneSalvato) &&
              (!provinciaSalvata ||
                normalizza(comune.provincia) ===
                  normalizza(provinciaSalvata)),
          ) ??
          cercaComuni(
            lista,
            provinciaSalvata
              ? `${comuneSalvato} ${provinciaSalvata}`
              : comuneSalvato,
          ).find(
            (comune) => normalizza(comune.nome) === normalizza(comuneSalvato),
          );
        if (
          !trovato?.zona ||
          !(CONTOTERMINO_CLIMATE_ZONES as readonly string[]).includes(
            trovato.zona,
          )
        )
          return;
        // Solo se zona e comune sono ancora quelli salvati all'apertura:
        // una scelta manuale nel frattempo (altro comune, comune tolto o
        // zona cambiata a mano) non va sovrascritta.
        const comune = comuneCorrente.current;
        if (
          ctZoneCorrente.current !== zonaSalvata ||
          !comune ||
          comune.nome !== comuneSalvato ||
          comune.provincia !== (provinciaSalvata ?? "")
        )
          return;
        setCtZone(trovato.zona as ContotermicoSettings["climateZone"]);
        setComuneSelezionato((precedente) =>
          precedente
            ? {
                ...precedente,
                nome: trovato.nome,
                provincia: trovato.provincia || precedente.provincia,
                zona: trovato.zona,
              }
            : precedente,
        );
      })
      .catch(() => {
        // Dataset non disponibile: resta la zona salvata.
      });
    return () => {
      vivo = false;
    };
  }, [
    project.comune,
    project.provincia,
    project.projectSettings.contotermico.climateZone,
  ]);
  return (
    <main className={`pagina archivio impostazioni-progetto ${styles.root}`}>
      {onBack && (
        <button
          type="button"
          className="bottone tenue indietro-pagina"
          onClick={onBack}
          aria-label="Torna al progetto"
        >
          <ArrowLeft size={18} aria-hidden="true" />
          Indietro
        </button>
      )}
      <h2>Impostazioni progetto</h2>
      <p className="nota">
        Valori per i nuovi elementi, aggiornamento dei muri esistenti e piani
        del progetto.
      </p>
      <div className="foglio-impostazioni">
        <SiteContextPanel key={project.id} project={project} />
        <form
          key={JSON.stringify(project.projectSettings)}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const submitter = (event.nativeEvent as SubmitEvent).submitter;
            // Select zona disabilitato col comune: il valore non è nel FormData.
            const submittedZone = String(
              data.get("ct_climateZone") ?? ctZone,
            );
            const ctSubject = String(data.get("ct_subjectType"));
            const settings = {
              ...project.projectSettings,
              defaultHeightM: numberFromForm(data.get("height")),
              externalWallThicknessM: numberFromForm(data.get("external")),
              internalWallThicknessM: numberFromForm(data.get("internal")),
              coefficientWm3: numberFromForm(data.get("coefficientWm3")),
              thermalMethod:
                data.get("thermalMethod") === "uni12831-beta"
                  ? ("uni12831-beta" as const)
                  : ("conventional" as const),
              // Parametri beta assenti dal form col metodo convenzionale:
              // conserva quelli salvati invece di leggerli dal FormData.
              thermalBeta:
                data.get("thermalMethod") === "uni12831-beta"
                  ? {
                      uExternalWallWm2k: numberFromForm(
                        data.get("tb_uExternalWallWm2k"),
                      ),
                      uWindowWm2k: numberFromForm(data.get("tb_uWindowWm2k")),
                      uDoorWm2k: numberFromForm(data.get("tb_uDoorWm2k")),
                      uRoofWm2k: numberFromForm(data.get("tb_uRoofWm2k")),
                      uFloorWm2k: numberFromForm(data.get("tb_uFloorWm2k")),
                      uInternalExcludedWm2k: numberFromForm(
                        data.get("tb_uInternalExcludedWm2k"),
                      ),
                      indoorTempC: numberFromForm(data.get("tb_indoorTempC")),
                      outdoorDesignTempC: numberFromForm(
                        data.get("tb_outdoorDesignTempC"),
                      ),
                      airChangesPerHour: numberFromForm(
                        data.get("tb_airChangesPerHour"),
                      ),
                    }
                  : project.projectSettings.thermalBeta,
              seasonalAssumptions: {
                energyPriceEuroPerKwh: numberFromForm(
                  data.get("sa_energyPriceEuroPerKwh"),
                ),
                heatingEquivalentHours: numberFromForm(
                  data.get("sa_heatingEquivalentHours"),
                ),
                coolingEquivalentHours: numberFromForm(
                  data.get("sa_coolingEquivalentHours"),
                ),
                heatingLoadFactor: numberFromForm(
                  data.get("sa_heatingLoadFactor"),
                ),
                coolingLoadFactor: numberFromForm(
                  data.get("sa_coolingLoadFactor"),
                ),
                fallbackCop: numberFromForm(data.get("sa_fallbackCop")),
                fallbackEer: numberFromForm(data.get("sa_fallbackEer")),
              },
              contotermico: {
                climateZone: CONTOTERMINO_CLIMATE_ZONES.includes(
                  submittedZone as ContotermicoSettings["climateZone"],
                )
                  ? (submittedZone as ContotermicoSettings["climateZone"])
                  : project.projectSettings.contotermico.climateZone,
                subjectType: CONTOTERMINO_SUBJECT_TYPES.includes(
                  ctSubject as ContotermicoSettings["subjectType"],
                )
                  ? (ctSubject as ContotermicoSettings["subjectType"])
                  : project.projectSettings.contotermico.subjectType,
                eligibleSpendEuro:
                  String(data.get("ct_eligibleSpendEuro") ?? "").trim() === ""
                    ? null
                    : Math.max(
                        0,
                        numberFromForm(data.get("ct_eligibleSpendEuro")),
                      ),
                replacesExistingGenerator:
                  data.get("ct_replaces") === "on",
                noOtherIncentives: data.get("ct_noOther") === "on",
              } satisfies ContotermicoSettings,
            };
            const address = String(data.get("address") ?? "")
              .trim()
              .slice(0, 200);
            const withTopLevel = (p: Project): Project => {
              const next: Project = { ...p, projectSettings: settings };
              if (address) next.address = address;
              else delete next.address;
              const comune = comuneSelezionato?.nome.trim().slice(0, 80);
              if (comune) {
                next.comune = comune;
                const provincia = comuneSelezionato?.provincia
                  .trim()
                  .slice(0, 4);
                if (provincia) next.provincia = provincia;
                else delete next.provincia;
              } else {
                delete next.comune;
                delete next.provincia;
              }
              return next;
            };
            if (
              submitter instanceof HTMLButtonElement &&
              ["walls", "external-walls"].includes(submitter.value)
            ) {
              commit((p) =>
                applyWallThicknessPreservingInterior(
                  withTopLevel(p),
                  settings,
                  submitter.value === "external-walls" ? "ESTERNO" : undefined,
                ),
              );
              return;
            }
            commit(withTopLevel);
          }}
        >
          <section className="scheda-impostazioni">
            <header>
              <h3>Valori predefiniti</h3>
              <p className="nota">Usati per i nuovi ambienti e i nuovi muri.</p>
            </header>
            <div className="griglia-impostazioni">
              <label className="campo">
                <span id="settings-coefficient-label">
                  Coefficiente termico (W/m³)
                </span>
                <input
                  name="coefficientWm3"
                  type="number"
                  min="0"
                  step="any"
                  required
                  defaultValue={project.projectSettings.coefficientWm3}
                  aria-labelledby="settings-coefficient-label"
                  aria-describedby="settings-coefficient-help"
                />
              </label>
              <LengthInput
                label="Altezza predefinita"
                name="height"
                defaultValue={project.projectSettings.defaultHeightM}
                min={0.1}
                max={30}
                required
              />
              <LengthInput
                label="Spessore muri esterni"
                name="external"
                baseUnit="m"
                defaultValue={project.projectSettings.externalWallThicknessM}
                min={0.01}
                max={2}
                required
              />
              <LengthInput
                label="Spessore muri interni"
                name="internal"
                baseUnit="m"
                defaultValue={project.projectSettings.internalWallThicknessM}
                min={0.01}
                max={2}
                required
              />
            </div>
            <footer>
              <small id="settings-coefficient-help" className="nota">
                {thermalMethod === "uni12831-beta"
                  ? "Con il metodo UNI 12831 semplificato, il coefficiente viene conservato ma non è usato per calcolare il fabbisogno."
                  : "Con il metodo convenzionale, il coefficiente determina il fabbisogno degli ambienti."}{" "}
                Gli apparecchi già scelti restano nel progetto.
              </small>
              {/* Primo pulsante del modulo: Invio applica solo le impostazioni, mai i muri. */}
              <button className="bottone pieno">Applica impostazioni</button>
            </footer>
          </section>
          <section className="scheda-impostazioni">
            <header>
              <h3>
                Metodo termico{" "}
                {project.projectSettings.thermalMethod === "uni12831-beta" && (
                  <strong>(beta)</strong>
                )}
              </h3>
              <p className="nota">
                Il metodo convenzionale (default) resta volume × coefficiente.
                UNI 12831 semplificato è una stima di dimensionamento
                preliminare: niente ponti termici, apporti solari o apporti
                interni; i divisori fra ambienti climatizzati non
                contribuiscono e sulle quote verso un ambiente escluso
                (parete, tetto o pavimento) vale la U dei divisori verso
                esclusi.
              </p>
            </header>
            <label className="campo campo-spunta">
              <input
                type="radio"
                name="thermalMethod"
                value="conventional"
                checked={thermalMethod === "conventional"}
                onChange={() => setThermalMethod("conventional")}
              />
              <span>Convenzionale (volume × coefficiente)</span>
            </label>
            <label className="campo campo-spunta">
              <input
                type="radio"
                name="thermalMethod"
                value="uni12831-beta"
                checked={thermalMethod === "uni12831-beta"}
                onChange={() => setThermalMethod("uni12831-beta")}
              />
              <span>
                UNI 12831 semplificato <strong>(beta)</strong>
              </span>
            </label>
            {thermalMethod === "uni12831-beta" && (
              <>
                <h4>Parametri beta</h4>
                <div className="griglia-impostazioni">
                  {(
                    [
                      ["uExternalWallWm2k", "U parete esterna (W/m²K)", 0, 10],
                      ["uWindowWm2k", "U finestra (W/m²K)", 0, 10],
                      ["uDoorWm2k", "U porta esterna (W/m²K)", 0, 10],
                      ["uRoofWm2k", "U tetto (W/m²K)", 0, 10],
                      ["uFloorWm2k", "U pavimento (W/m²K)", 0, 10],
                      [
                        "uInternalExcludedWm2k",
                        "U divisorio verso escluso (W/m²K)",
                        0,
                        10,
                      ],
                      ["indoorTempC", "Temperatura interna (°C)", -10, 40],
                      [
                        "outdoorDesignTempC",
                        "Temperatura esterna di progetto (°C)",
                        -30,
                        20,
                      ],
                      ["airChangesPerHour", "Ricambi aria (1/h)", 0, 10],
                    ] as const
                  ).map(([key, label, min, max]) => (
                    <label className="campo" key={key}>
                      <span>{label}</span>
                      <input
                        name={`tb_${key}`}
                        type="number"
                        step="any"
                        min={min}
                        max={max}
                        required
                        defaultValue={project.projectSettings.thermalBeta[key]}
                      />
                    </label>
                  ))}
                </div>
              </>
            )}
            <h4>Assunzioni consumi stagionali (stima)</h4>
            <p className="nota">
              Usate nella pagina Controlli per la stima preliminare dei
              consumi: non è una certificazione energetica. Il carico estivo
              è approssimato con il carico termico di progetto.
            </p>
            <div className="griglia-impostazioni">
              {(
                [
                  ["energyPriceEuroPerKwh", "Prezzo energia (€/kWh)", 0, 100],
                  [
                    "heatingEquivalentHours",
                    "Ore equivalenti riscaldamento (h)",
                    0,
                    8760,
                  ],
                  [
                    "coolingEquivalentHours",
                    "Ore equivalenti raffrescamento (h)",
                    0,
                    8760,
                  ],
                  ["heatingLoadFactor", "Fattore di carico riscaldamento", 0, 1],
                  ["coolingLoadFactor", "Fattore di carico raffrescamento", 0, 1],
                  // Schema: finite.positive().max(20) — 0 escluso, minimo pratico 0,01.
                  ["fallbackCop", "COP di riserva", 0.01, 20],
                  ["fallbackEer", "EER di riserva", 0.01, 20],
                ] as const
              ).map(([key, label, min, max]) => (
                <label className="campo" key={key}>
                  <span>{label}</span>
                  <input
                    name={`sa_${key}`}
                    type="number"
                    step="any"
                    min={min}
                    max={max}
                    required
                    defaultValue={
                      project.projectSettings.seasonalAssumptions[key]
                    }
                  />
                </label>
              ))}
            </div>
            <h4>Conto Termico 3.0 (stima)</h4>
            <p className="nota">
              Dichiarazioni per la stima dell’incentivo pompe di calore
              (DM 7/8/2025, III.A) nella pagina Controlli: con un comune
              selezionato la zona climatica è quella del comune e non è
              modificabile (per cambiarla, togli il comune); senza comune è
              modificabile a mano. Soggetto e spesa ammissibile seguono.
              Vuoto sulla spesa = nessun
              massimale percentuale applicato. La stima non entra in distinta
              né nel dossier.
            </p>
            <div className="griglia-impostazioni">
              <label className="campo">
                <span>Indirizzo</span>
                <input
                  name="address"
                  maxLength={200}
                  autoComplete="street-address"
                  defaultValue={project.address ?? ""}
                  placeholder="Via e numero civico (facoltativo)"
                />
              </label>
              <ComuneField
                initial={{
                  comune: project.comune,
                  provincia: project.provincia,
                }}
                onSelect={(info) => {
                  setComuneSelezionato(info);
                  if (
                    info?.zona &&
                    (CONTOTERMINO_CLIMATE_ZONES as readonly string[]).includes(
                      info.zona,
                    )
                  )
                    setCtZone(
                      info.zona as ContotermicoSettings["climateZone"],
                    );
                }}
              />
              <label className="campo">
                <span>Zona climatica</span>
                <select
                  name="ct_climateZone"
                  value={ctZone}
                  disabled={comuneSelezionato !== null}
                  title={
                    comuneSelezionato
                      ? `Zona di ${comuneSelezionato.nome}: togli il comune per cambiarla a mano`
                      : undefined
                  }
                  onChange={(event) =>
                    setCtZone(
                      event.target.value as ContotermicoSettings["climateZone"],
                    )
                  }
                >
                  {CONTOTERMINO_CLIMATE_ZONES.map((zone) => (
                    <option key={zone} value={zone}>
                      Zona {zone}
                    </option>
                  ))}
                </select>
                {comuneSelezionato && (
                  <small className="nota">
                    Dal comune ({comuneSelezionato.nome}): non modificabile.
                  </small>
                )}
              </label>
              <label className="campo">
                <span>Soggetto</span>
                <select
                  name="ct_subjectType"
                  defaultValue={
                    project.projectSettings.contotermico.subjectType
                  }
                >
                  <option value="privato">Privato</option>
                  <option value="pa">PA</option>
                  <option value="paSpecial">
                    PA casi 100% (Comuni ≤15.000 ab. / scuole / ospedali SSN)
                  </option>
                  <option value="impresaPiccola">Impresa piccola</option>
                  <option value="impresaMedia">Impresa media</option>
                  <option value="impresaGrande">Impresa grande</option>
                  <option value="etsNonEconomico">ETS non economico</option>
                </select>
              </label>
              <label className="campo">
                <span>Spesa ammissibile (€)</span>
                <input
                  name="ct_eligibleSpendEuro"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="vuoto = nessun massimale"
                  defaultValue={
                    project.projectSettings.contotermico.eligibleSpendEuro ??
                    ""
                  }
                />
              </label>
            </div>
            <label className="campo campo-spunta">
              <input
                type="checkbox"
                name="ct_replaces"
                defaultChecked={
                  project.projectSettings.contotermico
                    .replacesExistingGenerator
                }
              />
              <span>
                Sostituzione di generatore esistente (edificio esistente)
              </span>
            </label>
            <label className="campo campo-spunta">
              <input
                type="checkbox"
                name="ct_noOther"
                defaultChecked={
                  project.projectSettings.contotermico.noOtherIncentives
                }
              />
              <span>
                Nessun altro incentivo statale sulle stesse spese
              </span>
            </label>
          </section>
          <section className="scheda-impostazioni">
            <header>
              <h3>Muri già disegnati</h3>
              <p className="nota">
                Portano i muri esistenti agli spessori qui sopra.
              </p>
            </header>
            <div className="muri-esistenti">
              <WallGrowthSketch />
              <div className="azioni-muri">
                <div className="azione-muri">
                  <div>
                    <strong>Solo muri esterni</strong>
                    <small>
                      Muri perimetrali allo spessore «muri esterni». Crescono
                      verso l’esterno: stanze e misure interne non cambiano.
                    </small>
                  </div>
                  <button
                    className="bottone chiara"
                    value="external-walls"
                    disabled={
                      !project.walls.some((wall) => wall.type === "ESTERNO")
                    }
                  >
                    Ingrandisci tutti i muri esterni
                  </button>
                  <div className="passo-spessore">
                    <button
                      type="button"
                      className="bottone chiara"
                      title={`Riduci i muri esterni di ${WALL_THICKNESS_STEP_M * 100} cm (Numpad −)`}
                      disabled={
                        !project.walls.some((wall) => wall.type === "ESTERNO")
                      }
                      onClick={() =>
                        commit((p) =>
                          growWallThickness(p, -WALL_THICKNESS_STEP_M),
                        )
                      }
                    >
                      − {WALL_THICKNESS_STEP_M * 100} cm
                    </button>
                    <button
                      type="button"
                      className="bottone chiara"
                      title={`Ingrandisci i muri esterni di ${WALL_THICKNESS_STEP_M * 100} cm verso l’esterno (Numpad +)`}
                      disabled={
                        !project.walls.some((wall) => wall.type === "ESTERNO")
                      }
                      onClick={() =>
                        commit((p) =>
                          growWallThickness(p, WALL_THICKNESS_STEP_M),
                        )
                      }
                    >
                      + {WALL_THICKNESS_STEP_M * 100} cm
                    </button>
                  </div>
                </div>
                <div className="azione-muri">
                  <div>
                    <strong>Esterni e interni</strong>
                    <small>
                      Anche i muri interni prendono il loro spessore; gli
                      ambienti si spostano per conservare le misure nette.
                    </small>
                  </div>
                  <button
                    className="bottone chiara"
                    value="walls"
                    disabled={!project.walls.length}
                  >
                    Applica spessori a tutti i muri
                  </button>
                </div>
              </div>
            </div>
          </section>
          {/* Stesso submit del primo pulsante del modulo, sempre a vista in
              fondo alla scheda: modificare un campo giù non costringe a
              risalire in cima per applicare. */}
          <div className="barra-applica-impostazioni">
            <button
              className="bottone pieno"
              aria-label="Applica le impostazioni dalla barra in basso"
            >
              Applica impostazioni
            </button>
          </div>
        </form>
        <section className="scheda-impostazioni">
          <header>
            <h3>Codice progetto</h3>
            <p className="nota">
              Etichetta umana stabile e unica nell’archivio, usata anche nel
              dossier. L’identificatore interno del progetto resta la chiave.
            </p>
          </header>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const next = normalizeProjectCode(code);
              if (!PROJECT_CODE_PATTERN.test(next)) {
                setCodeError(
                  "Il codice deve avere 4–40 caratteri: lettere maiuscole, numeri e trattini.",
                );
                return;
              }
              if (projectCodeConflict(next, takenCodes, project.code)) {
                setCodeError(
                  "Codice già usato da un altro progetto. Scegline un altro.",
                );
                return;
              }
              setCodeError("");
              setCode(next);
              commit((current) => ({ ...current, code: next }));
            }}
          >
            <div className="griglia-impostazioni">
              <label className="campo">
                <span>Codice progetto</span>
                <input
                  name="code"
                  value={code}
                  maxLength={40}
                  required
                  onChange={(event) => setCode(event.target.value)}
                />
              </label>
            </div>
            <footer>
              <small className="nota">
                Formato consigliato: ST-anno-XXXXXX, ad esempio ST-2026-7KQ4M9.
              </small>
              <button className="bottone">Salva codice</button>
            </footer>
            {codeError && <p role="alert">{codeError}</p>}
          </form>
        </section>
        <section className="scheda-impostazioni">
          <header>
            <h3>Scenari</h3>
            <p className="nota">
              Alternative nello stesso progetto: quella attiva si vede in sola
              lettura (planimetria, controlli e dossier mostrano solo i suoi
              impianti), i commit lavorano sempre sul progetto completo. Con
              scenari presenti ce n'è sempre uno attivo: alla creazione del
              primo scenario gli impianti già presenti sono assegnati ad
              «Alternativa 1» e il nuovo scenario parte vuoto rispetto a loro;
              al caricamento gli impianti ancora senza scenario sono assegnati
              alla prima alternativa. Gli impianti preesistenti esclusi da
              un'alternativa si includono assegnandogliela dal selettore
              «Impianto → scenario» qui sotto.
            </p>
            <p className="nota">
              Lo scenario finale è quello preimpostato nel dossier.
            </p>
          </header>
          {project.scenarios.length === 0 ? (
            <p className="nota">
              Nessuno scenario. Creane uno per confrontare impianti
              alternativi senza duplicare il progetto.
            </p>
          ) : (
            <>
              {project.scenarios.map((scenario) => (
                <div className="gestione-piano" key={scenario.id}>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      const label = String(
                        new FormData(event.currentTarget).get("label"),
                      ).trim();
                      if (label)
                        commit((p) => renameScenario(p, scenario.id, label));
                    }}
                  >
                    <label className="campo">
                      <span>Nome scenario</span>
                      <input
                        name="label"
                        aria-label={`Nome scenario ${scenario.label}`}
                        defaultValue={scenario.label}
                        maxLength={100}
                      />
                    </label>
                    <button className="bottone piccolo">Rinomina</button>
                  </form>
                  <div className="azioni-scenario">
                    <button
                      type="button"
                      className="bottone piccolo"
                      aria-pressed={project.activeScenarioId === scenario.id}
                      disabled={project.activeScenarioId === scenario.id}
                      onClick={() =>
                        commit((p) => ({
                          ...p,
                          activeScenarioId: scenario.id,
                        }))
                      }
                    >
                      {project.activeScenarioId === scenario.id
                        ? "Attivo"
                        : "Attiva"}
                    </button>
                    {project.finalScenarioId === scenario.id ? (
                      <>
                        <span className="nota">Finale</span>
                        <button
                          type="button"
                          className="bottone piccolo"
                          aria-label={`Rimuovi finale da ${scenario.label}`}
                          onClick={() =>
                            commit((p) => setFinalScenario(p, null))
                          }
                        >
                          Rimuovi finale
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="bottone piccolo"
                        aria-label={`Imposta ${scenario.label} come finale`}
                        onClick={() =>
                          commit((p) => setFinalScenario(p, scenario.id))
                        }
                      >
                        Imposta come finale
                      </button>
                    )}
                    <button
                      type="button"
                      className="bottone piccolo"
                      aria-label={`Elimina scenario ${scenario.label}`}
                      onClick={() => {
                        if (
                          !window.confirm(
                            `Eliminare lo scenario "${scenario.label}"? Gli impianti associati tornano senza scenario e restano nel progetto.`,
                          )
                        )
                          return;
                        commit((p) => deleteScenario(p, scenario.id));
                      }}
                    >
                      Elimina
                    </button>
                  </div>
                </div>
              ))}
              {project.installations.length > 0 && (
                <div>
                  <h4>Impianto → scenario</h4>
                  {project.installations.map((installation) => (
                    <label className="campo" key={installation.id}>
                      <span>
                        {installation.name} (
                        {installationLabels[installation.type]})
                      </span>
                      <select
                        aria-label={`Scenario di ${installation.name}`}
                        value={installation.scenarioId ?? ""}
                        onChange={(event) =>
                          commit((p) =>
                            assignInstallationScenario(
                              p,
                              installation.id,
                              event.target.value || null,
                            ),
                          )
                        }
                      >
                        <option value="">Nessuno (sempre visibile)</option>
                        {project.scenarios.map((scenario) => (
                          <option key={scenario.id} value={scenario.id}>
                            {scenario.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              )}
            </>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const label = String(
                new FormData(form).get("label"),
              ).trim();
              if (!label) return;
              commit((p) => createScenario(p, label));
              form.reset();
            }}
          >
            <label className="campo">
              <span>Nuovo scenario</span>
              <input
                name="label"
                aria-label="Nome del nuovo scenario"
                placeholder="es. Scenario B — radiatori"
                maxLength={100}
                required
              />
            </label>
            <button className="bottone piccolo">
              <Plus aria-hidden="true" /> Aggiungi scenario
            </button>
          </form>
        </section>
        <section className="scheda-impostazioni">
          <header>
            <h3>Gestione piani</h3>
            <p className="nota">
              L’ordine vale per navigazione e dossier. Le frecce portano un
              piano più in basso o più in alto: in 3D gli altri piani compaiono
              sopra o sotto quello attivo (si nascondono dal menu Vista 3D).
            </p>
          </header>
          <div className="elenco-piani">
            {project.floors.map((floor, index) => (
              <form
                className="gestione-piano"
                key={`${floor.id}-${floor.name}`}
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = String(
                    new FormData(event.currentTarget).get("name"),
                  ).trim();
                  commit((p) => ({
                    ...p,
                    floors: p.floors.map((item) =>
                      item.id === floor.id ? { ...item, name } : item,
                    ),
                  }));
                }}
              >
                <label className="campo">
                  <span>Nome piano</span>
                  <input
                    name="name"
                    aria-label={`Nome piano ${index + 1}`}
                    defaultValue={floor.name}
                    maxLength={100}
                    required
                  />
                </label>
                <button className="bottone piccolo">Rinomina piano</button>
                <span className="quota-piano">Quota {floor.elevationM} m</span>
                {[-1, 1].map((direction) => (
                  <button
                    key={direction}
                    type="button"
                    className="bottone piccolo"
                    disabled={
                      index + direction < 0 ||
                      index + direction >= project.floors.length
                    }
                    aria-label={`${direction < 0 ? "Sposta prima" : "Sposta dopo"} ${floor.name}`}
                    title={
                      direction < 0 ? "Porta più in basso" : "Porta più in alto"
                    }
                    onClick={() =>
                      commit((p) => {
                        const floors = [...p.floors];
                        const current = floors.findIndex(
                          (item) => item.id === floor.id,
                        );
                        const next = current + direction;
                        if (current < 0 || next < 0 || next >= floors.length)
                          return p;
                        // Spostare un piano ne scambia anche la quota: in 3D sale o scende.
                        const [a, b] = [floors[current], floors[next]];
                        floors[current] = { ...b, elevationM: a.elevationM };
                        floors[next] = { ...a, elevationM: b.elevationM };
                        return {
                          ...p,
                          floors,
                          rooms: [...p.rooms].toSorted(
                            (a, b) =>
                              floors.findIndex(
                                (item) => item.id === a.floorId,
                              ) -
                              floors.findIndex((item) => item.id === b.floorId),
                          ),
                        };
                      })
                    }
                  >
                    {direction < 0 ? (
                      <ArrowDown aria-hidden="true" />
                    ) : (
                      <ArrowUp aria-hidden="true" />
                    )}
                  </button>
                ))}
              </form>
            ))}
          </div>
          <form
            className="gestione-piano nuovo-piano"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const name = String(new FormData(form).get("name")).trim();
              if (!name) return;
              const id = newId();
              commit((p) => ({
                ...p,
                floors: [
                  ...p.floors,
                  {
                    id,
                    name,
                    elevationM: p.floors.length * 3,
                    scaleVerified: true,
                    background: null,
                    importAnalysis: null,
                  },
                ],
              }));
              setFloor(id);
              form.reset();
            }}
          >
            <label className="campo">
              <span>Nuovo piano</span>
              <input
                name="name"
                aria-label="Nome del nuovo piano"
                placeholder={`es. Piano ${project.floors.length}`}
                maxLength={100}
                required
              />
            </label>
            <button className="bottone piccolo">
              <Plus aria-hidden="true" /> Aggiungi piano
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
