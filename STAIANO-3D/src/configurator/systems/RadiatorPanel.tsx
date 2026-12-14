"use client";
import { useEffect, useRef, useState, type Ref } from "react";
import Image from "next/image";
import type { Project, Room } from "@/schemas/project";
import {
  radiatorCatalogs,
  radiatorProducts,
  radiatorProductPhoto,
} from "@/domain/catalogs/radiators";
import {
  radiatorHeightUpperBoundMm,
  type RadiatorSolution,
  type RadiatorProgress,
} from "@/domain/radiators/size";
import { sizeRadiatorsInWorker } from "@/domain/radiators/size-client";
import { applyRadiatorSolution } from "@/domain/radiators/apply";
import { radiatorPointCount } from "@/domain/radiators/point-count";
import { scenarioProject } from "@/domain/scenarios";
import { useProjectStore } from "@/stores/project-store";
import { formatNumber, numberFromForm } from "@/utils/format";
import { BrandLogo } from "./BrandLogo";
import styles from "./SystemConfiguration.module.css";
import radiatorStyles from "./RadiatorPanel.module.css";
import {
  radiatorFamilyGroup,
  radiatorSizeChoices,
} from "@/domain/radiators/catalog-selection";
import {
  getRadiatorFinishOptions,
  radiatorFinishCatalogVersion,
  radiatorFinishPreviewDisclaimer,
} from "@/domain/catalogs/radiator-finishes";
import { hasOriginalModel } from "@/domain/catalogs/radiator-model-tier";
export function RadiatorPanel({
  room,
  project,
  installationId,
  onPlace,
  saveButtonRef,
  existingDeviceId,
  existingDraftId,
}: {
  room: Room;
  project: Project;
  installationId?: string;
  onPlace?: (change: (project: Project) => Project) => void;
  saveButtonRef?: Ref<HTMLButtonElement>;
  existingDeviceId?: string;
  existingDraftId?: string;
}) {
  const installed = project.radiators.filter(
    (radiator) =>
      radiator.roomId === room.id &&
      (!installationId || radiator.installationId === installationId),
  );
  const [selectedSolution, setSelectedSolution] = useState(0);
  // Più punti nella stanza: ognuno copre 1/N del fabbisogno (N include
  // salvati, draft radiatore aperti e il punto in corso). Conteggio solo
  // sullo scenario attivo: i punti dell'altra alternativa non dimezzano
  // il default (room lookup e dati restano sul progetto completo).
  const pointCount = radiatorPointCount(
    scenarioProject(project, project.activeScenarioId),
    room.id,
    existingDeviceId,
    existingDraftId,
  );
  const existingDevice = project.radiators.find(
    (item) => item.id === existingDeviceId,
  );
  const savedManufacturer =
    existingDevice?.manufacturer ??
    (new Set(installed.map((radiator) => radiator.manufacturer)).size === 1
      ? (installed[0]?.manufacturer ?? "")
      : "");
  const savedFamily =
    existingDevice?.family ??
    (new Set(installed.map((radiator) => radiator.family)).size === 1
      ? (installed[0]?.family ?? "")
      : "");
  const savedProduct = radiatorProducts.find(
    (item) => item.id === existingDevice?.productId,
  );
  const [family, setFamily] = useState(radiatorFamilyGroup(savedFamily));
  const [columns, setColumns] = useState<number | null>(
    savedProduct?.columns ?? null,
  );
  const [size, setSize] = useState(
    savedProduct ? `${savedProduct.heightMm}|${savedProduct.interaxisMm}` : "",
  );
  const [bodyColorId, setBodyColorId] = useState(
    existingDevice?.finishes?.bodyColorId ?? "",
  );
  const [familyQuery, setFamilyQuery] = useState("");
  const [showAllFamilies, setShowAllFamilies] = useState(false);
  const [showAllFinishes, setShowAllFinishes] = useState(false);
  const initialDeltaT =
    existingDevice?.deltaTK ??
    project.installations.find((item) => item.id === installationId)
      ?.radiatorDeltaTK ??
    project.projectSettings.radiatorDeltaTK;
  const [displayDeltaT, setDisplayDeltaT] = useState(String(initialDeltaT));
  const [manufacturer, setManufacturer] = useState(
      savedManufacturer || project.radiators.at(-1)?.manufacturer || "",
    ),
    [solutions, setSolutions] = useState<RadiatorSolution[] | null>(null),
    [solutionSignature, setSolutionSignature] = useState<string | null>(null),
    [wallId, setWallId] = useState<string | null>(null),
    [searching, setSearching] = useState(false),
    [progress, setProgress] = useState<RadiatorProgress | null>(null);
  const searchController = useRef<AbortController | null>(null);
  const requestId = useRef(0);
  const formRef = useRef<HTMLFormElement | null>(null);
  const [formVersion, setFormVersion] = useState(0);
  // Risincronizza il ΔT mostrato quando cambia il contesto (stanza,
  // apparecchio esistente o impianto), non a ogni modifica di progetto.
  const deltaContext = `${room.id}|${existingDeviceId ?? ""}|${installationId ?? ""}`;
  const deltaContextRef = useRef(deltaContext);
  useEffect(() => {
    if (deltaContextRef.current === deltaContext) return;
    deltaContextRef.current = deltaContext;
    setDisplayDeltaT(String(initialDeltaT));
    const input = formRef.current?.elements.namedItem("deltaT");
    if (input instanceof HTMLInputElement)
      input.value = String(initialDeltaT);
  }, [deltaContext, initialDeltaT]);
  useEffect(
    () => () => {
      searchController.current?.abort();
    },
    [
      room.id,
      room.designLoadW,
      room.heightM,
      room.geometryStatus,
      room.ceilingHeightM,
      room.roof?.ridgeHeightM,
      pointCount,
      existingDeviceId,
      existingDraftId,
    ],
  );
  const roomSignature = `${room.id}|${room.designLoadW}|${room.heightM}|${room.geometryStatus}|${room.ceilingHeightM}|${room.roof?.ridgeHeightM}|${pointCount}|${existingDeviceId ?? ""}|${existingDraftId ?? ""}`;
  // Un fabbisogno non calcolato non equivale a 1 W: usare 1 come ripiego
  // produce margini enormi e soluzioni apparentemente dimensionate.
  const automaticPointLoad = room.designLoadW > 0
    ? String(Math.ceil(room.designLoadW / pointCount))
    : "";
  const pointLoadState = useRef({ roomId: room.id, dirty: false });
  useEffect(() => {
    const input = formRef.current?.elements.namedItem("pointLoad");
    if (pointLoadState.current.roomId !== room.id) {
      pointLoadState.current = { roomId: room.id, dirty: false };
    }
    if (input instanceof HTMLInputElement && !pointLoadState.current.dirty) {
      input.value = automaticPointLoad;
    }
  }, [room.id, automaticPointLoad]);
  const visibleSolutions =
    solutionSignature === roomSignature ? solutions : null;
  const commit = useProjectStore((state) => state.commit),
    setError = useProjectStore((state) => state.setError);
  const brandProducts = radiatorProducts.filter(
    (product) => !manufacturer || product.manufacturer === manufacturer,
  );
  const families = [
    ...new Set(
      brandProducts.map((product) => radiatorFamilyGroup(product.family)),
    ),
  ];
  const matchingFamilies = families.filter((name) =>
    name
      .toLocaleLowerCase("it")
      .includes(familyQuery.trim().toLocaleLowerCase("it")),
  );
  const visibleFamilies = showAllFamilies
    ? matchingFamilies
    : matchingFamilies.filter((name, index) => index < 8 || name === family);
  const familyProducts = brandProducts.filter(
    (product) => !family || radiatorFamilyGroup(product.family) === family,
  );
  const columnChoices = [
    ...new Set(
      familyProducts
        .map((product) => product.columns)
        .filter((value): value is number => value !== null),
    ),
  ].sort((a, b) => a - b);
  const columnProducts = familyProducts.filter(
    (product) => columns === null || product.columns === columns,
  );
  const sizeChoices = radiatorSizeChoices(columnProducts);
  const selectedProducts = columnProducts.filter(
    (product) => !size || `${product.heightMm}|${product.interaxisMm}` === size,
  );
  const exactFamily =
    family && !columnChoices.length
      ? family
      : family && columns !== null
        ? `${family} ${columns} colonne`
        : "";
  const finishOptions = getRadiatorFinishOptions(
    manufacturer,
    exactFamily,
    "body",
  );
  function resetSearch() {
    searchController.current?.abort();
    requestId.current++;
    setSearching(false);
    setSolutions(null);
    setProgress(null);
  }
  function choose(change: () => void) {
    change();
    resetSearch();
    // Anche un clic sulla scelta già attiva deve riavviare il calcolo.
    setFormVersion((value) => value + 1);
  }
  function applySolution(
    solution: RadiatorSolution,
    targetWallId: string | null,
  ) {
    (onPlace ?? commit)((p) => {
      const result = applyRadiatorSolution(
        p,
        room.id,
        solution,
        targetWallId,
        installationId,
        !!onPlace,
      );
      const oldIds = new Set(p.radiators.map((radiator) => radiator.id));
      return {
        ...result,
        radiators: result.radiators.map((radiator) =>
          oldIds.has(radiator.id)
            ? radiator
            : {
                ...radiator,
                finishes: {
                  ...(existingDevice?.manufacturer === radiator.manufacturer &&
                  existingDevice.family === radiator.family
                    ? existingDevice.finishes
                    : {}),
                  bodyColorId:
                    bodyColorId &&
                    getRadiatorFinishOptions(
                      radiator.manufacturer,
                      radiator.family,
                      "body",
                    ).some((finish) => finish.id === bodyColorId)
                      ? bodyColorId
                      : undefined,
                  catalogVersion: radiatorFinishCatalogVersion,
                },
              },
        ),
      };
    });
    if (!useProjectStore.getState().error) setSolutions(null);
  }
  async function runSearch(form: HTMLFormElement) {
    if (!onPlace && !(room.designLoadW > 0)) {
      setError("Fabbisogno della stanza non disponibile: completa i dati della stanza prima del dimensionamento.");
      return;
    }
    // La ricerca automatica non passa per la validazione nativa del submit.
    // Non calcolare né consentire l'applicazione con criteri non validi.
    if (!form.checkValidity()) {
      setError("Valori non validi: controlla ΔT (1–100 K) e gli altri campi.");
      return;
    }
    setError(null);
    const data = new FormData(form),
      optional = (name: string) =>
        data.get(name) ? numberFromForm(data.get(name)) : undefined;
    const selectedWall = String(data.get("wallId"));
    setWallId(selectedWall || null);
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;
    const currentRequest = ++requestId.current;
    setSearching(true);
    setSolutions(null);
    setProgress(null);
    try {
      const found = await sizeRadiatorsInWorker(
        onPlace ? numberFromForm(data.get("pointLoad")) : room.designLoadW,
        selectedProducts,
        numberFromForm(data.get("deltaT")),
        {
          manufacturer,
          family: exactFamily,
          numberOfRadiators: data.get("number")
            ? numberFromForm(data.get("number"))
            : 1,
          maxWidthMm: optional("maxWidth"),
          maxHeightMm: Math.min(
            optional("maxHeight") ?? Infinity,
            radiatorHeightUpperBoundMm(room),
          ),
          maxDepthMm: optional("maxDepth"),
          minElements: optional("minElements"),
          maxElements: optional("maxElements"),
        },
        controller.signal,
        (value) => {
          if (currentRequest === requestId.current) setProgress(value);
        },
      );
      if (currentRequest !== requestId.current) return;
      setSolutions(found);
      setSelectedSolution(0);
      setSolutionSignature(roomSignature);
      setError(null);
    } catch (e) {
      if (
        currentRequest !== requestId.current ||
        (e instanceof DOMException && e.name === "AbortError")
      )
        return;
      setError(
        e instanceof Error ? e.message : "Dimensionamento radiatori fallito.",
      );
    } finally {
      if (currentRequest === requestId.current) setSearching(false);
    }
  }
  // Criteri che ammettono un solo radiatore: nulla da confrontare, il calcolo
  // parte da solo e l'applicazione resta al comando Salva dell'utente.
  const singleCandidate = !!family && selectedProducts.length === 1;
  useEffect(() => {
    if (!singleCandidate) return;
    const form = formRef.current;
    if (!form) return;
    const timer = setTimeout(() => {
      if (form.checkValidity() && (onPlace || room.designLoadW > 0)) void runSearch(form);
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    singleCandidate,
    manufacturer,
    exactFamily,
    columns,
    size,
    formVersion,
    roomSignature,
  ]);
  if (room.geometryStatus === "unresolved")
    return (
      <section className="pannello-radiatori">
        <h3>Dimensiona radiatori</h3>
        <p className="avviso attenzione">
          Chiudi il contorno della stanza: superficie e fabbisogno devono essere
          ricalcolati.
        </p>
      </section>
    );
  if (!project.floors.find((f) => f.id === room.floorId)?.scaleVerified)
    return (
      <section className="pannello-radiatori">
        <h3>Dimensiona radiatori</h3>
        <p className="avviso attenzione">
          Verifica la scala della planimetria prima del dimensionamento.
        </p>
      </section>
    );
  return (
    <section
      className={`${styles.panel} ${radiatorStyles.panel}`}
      aria-label="Configurazione radiatori"
    >
      <header className={styles.heading}>
        <h3>Dimensiona radiatori</h3>
        <p className="nota">
          Scegli il modello e i criteri di posa, confronta le soluzioni e
          conferma quella adatta alla stanza.
        </p>
      </header>
      <div
        role="region"
        className={radiatorStyles.context}
        aria-label="Dati dell’ambiente"
      >
        <p>
          Ambiente <strong>{room.name}</strong>
        </p>
        <p>
          Fabbisogno <strong>{formatNumber(room.designLoadW, 0)} W</strong>
        </p>
        <p>
          ΔT impianto{" "}
          <strong>
            {Number(displayDeltaT) >= 1 && Number(displayDeltaT) <= 100
              ? displayDeltaT
              : "—"}{" "}
            K
          </strong>
        </p>
      </div>
      <div className={`${styles.layout} ${radiatorStyles.layout}`}>
        <form
          ref={formRef}
          className={`${styles.controls} ${radiatorStyles.controls}`}
          onSubmit={(event) => {
            event.preventDefault();
            void runSearch(event.currentTarget);
          }}
          onChange={() => {
            resetSearch();
            setFormVersion((value) => value + 1);
          }}
        >
          <h4>Modello e dimensionamento</h4>
          <fieldset>
            <legend>Marca radiatori</legend>
            <div className={radiatorStyles.choices}>
              {[
                "",
                ...new Set(
                  radiatorCatalogs.map((catalog) => catalog.manufacturer),
                ),
              ].map((brand) => (
                <button
                  type="button"
                  className={radiatorStyles.choice}
                  key={brand}
                  aria-pressed={manufacturer === brand}
                  onClick={() =>
                    choose(() => {
                      setManufacturer(brand);
                      setFamily("");
                      setColumns(null);
                      setSize("");
                      setBodyColorId("");
                      setFamilyQuery("");
                      setShowAllFamilies(false);
                    })
                  }
                >
                  {brand ? <BrandLogo brand={brand} /> : "Tutte le marche"}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Famiglia radiatori</legend>
            <label className={radiatorStyles.familySearch}>
              <span>Cerca una famiglia</span>
              <input
                type="search"
                value={familyQuery}
                placeholder="Nome del modello"
                onChange={(event) => {
                  event.stopPropagation();
                  setFamilyQuery(event.currentTarget.value);
                  setShowAllFamilies(false);
                }}
              />
            </label>
            <div
              className={`${radiatorStyles.choices} ${radiatorStyles.catalogChoices}`}
            >
              <button
                type="button"
                className={radiatorStyles.choice}
                aria-pressed={!family}
                onClick={() =>
                  choose(() => {
                    setFamily("");
                    setColumns(null);
                    setSize("");
                    setBodyColorId("");
                  })
                }
              >
                Tutte le famiglie
              </button>
              {visibleFamilies.map((name) => {
                const sample = brandProducts.find(
                  (product) => radiatorFamilyGroup(product.family) === name,
                )!;
                const photo = radiatorProductPhoto(sample);
                return (
                  <button
                    type="button"
                    className={radiatorStyles.choice}
                    key={name}
                    aria-pressed={family === name}
                    onClick={() =>
                      choose(() => {
                        setFamily(name);
                        setColumns(null);
                        setSize("");
                        setBodyColorId("");
                      })
                    }
                  >
                    {photo && (
                      <Image
                        unoptimized
                        src={photo.localPath}
                        alt=""
                        width={160}
                        height={90}
                      />
                    )}
                    <strong>{name}</strong>
                  </button>
                );
              })}
            </div>
            {matchingFamilies.length > 8 && (
              <button
                type="button"
                className={`bottone ${radiatorStyles.moreFamilies}`}
                aria-expanded={showAllFamilies}
                onClick={() => setShowAllFamilies((value) => !value)}
              >
                {showAllFamilies
                  ? "Mostra meno famiglie"
                  : `Mostra tutte le ${matchingFamilies.length} famiglie`}
              </button>
            )}
            {matchingFamilies.length === 0 && (
              <p className="nota">Nessuna famiglia corrisponde alla ricerca.</p>
            )}
          </fieldset>
          {family && columnChoices.length > 0 && (
            <fieldset>
              <legend>Colonne</legend>
              <div className={radiatorStyles.choices}>
                <button
                  type="button"
                  className={radiatorStyles.choice}
                  aria-pressed={columns === null}
                  onClick={() =>
                    choose(() => {
                      setColumns(null);
                      setSize("");
                      setBodyColorId("");
                    })
                  }
                >
                  Tutte le colonne
                </button>
                {columnChoices.map((value) => (
                  <button
                    type="button"
                    key={value}
                    className={radiatorStyles.choice}
                    aria-pressed={columns === value}
                    onClick={() =>
                      choose(() => {
                        setColumns(value);
                        setSize("");
                        setBodyColorId("");
                      })
                    }
                  >
                    <strong>{value} colonne</strong>
                  </button>
                ))}
              </div>
            </fieldset>
          )}
          {family && (
            <fieldset>
              <legend>Altezza e interasse verificati · mm</legend>
              <div
                className={`${radiatorStyles.choices} ${radiatorStyles.sizeChoices}`}
              >
                <button
                  type="button"
                  className={radiatorStyles.choice}
                  aria-pressed={!size}
                  onClick={() => choose(() => setSize(""))}
                >
                  Tutte le altezze
                </button>
                {sizeChoices.map((choice) => {
                  const value = `${choice.heightMm}|${choice.interaxisMm}`;
                  return (
                    <button
                      type="button"
                      key={value}
                      className={radiatorStyles.choice}
                      aria-pressed={size === value}
                      onClick={() => choose(() => setSize(value))}
                    >
                      <strong>ALTEZZA {choice.heightMm}</strong>
                      <small>INTERASSE {choice.interaxisMm}</small>
                    </button>
                  );
                })}
              </div>
              <a
                className="nota"
                href={columnProducts[0]?.sourceMetadata.sourceUrl}
                target="_blank"
                rel="noreferrer"
              >
                Scheda produttore · quote verificate
                {columnProducts[0]?.construction === "fixed"
                  ? " (interasse orizzontale)"
                  : ""}
              </a>
            </fieldset>
          )}
          {family && (
            <fieldset>
              <legend>Colore radiatore</legend>
              {finishOptions.length ? (
                <>
                  <div
                    className={`${radiatorStyles.choices} ${radiatorStyles.palette}`}
                  >
                    <button
                      type="button"
                      className={radiatorStyles.choice}
                      aria-pressed={!bodyColorId}
                      onClick={() => setBodyColorId("")}
                    >
                      Standard produttore
                    </button>
                    {finishOptions
                      .filter(
                        (finish, index) =>
                          showAllFinishes ||
                          index < 8 ||
                          finish.id === bodyColorId,
                      )
                      .map((finish) => (
                        <button
                          type="button"
                          key={finish.id}
                          className={radiatorStyles.choice}
                          aria-pressed={bodyColorId === finish.id}
                          onClick={() => setBodyColorId(finish.id)}
                        >
                          <span
                            className={radiatorStyles.swatch}
                            style={{ backgroundColor: finish.colorHex }}
                            aria-hidden="true"
                          />
                          <strong>{finish.code}</strong>
                          <small>{finish.label}</small>
                        </button>
                      ))}
                  </div>
                  {finishOptions.length > 8 && (
                    <button
                      type="button"
                      className={`bottone ${radiatorStyles.moreFamilies}`}
                      aria-expanded={showAllFinishes}
                      onClick={() => setShowAllFinishes((value) => !value)}
                    >
                      {showAllFinishes
                        ? "Mostra meno finiture"
                        : `Mostra tutte le ${finishOptions.length} finiture`}
                    </button>
                  )}
                  <p className="nota">{radiatorFinishPreviewDisclaimer}</p>
                </>
              ) : (
                <p className="nota">
                  {columnChoices.length && columns === null
                    ? "Scegli le colonne per vedere la palette disponibile."
                    : "Finiture documentate disponibili nelle proprietà del modello; nessuna palette verificata per questa famiglia."}
                </p>
              )}
            </fieldset>
          )}
          <div className={radiatorStyles.section}>
            <h4>Dimensionamento e posa</h4>
            <div className={radiatorStyles.measures}>
              {onPlace ? (
                <label className="campo">
                  <span>Potenza da coprire con questo punto (W)</span>
                  <input
                    name="pointLoad"
                    aria-label="Potenza da coprire con questo punto (W)"
                    type="number"
                    min="1"
                    step="1"
                    onChange={(event) => {
                      pointLoadState.current.dirty =
                        event.currentTarget.value !==
                        automaticPointLoad;
                    }}
                    defaultValue={automaticPointLoad}
                    required
                  />
                  <small className="nota">
                    {!automaticPointLoad
                      ? "Fabbisogno della stanza non disponibile: inserisci la potenza da coprire."
                      : pointCount > 1
                      ? `Quota iniziale modificabile: 1/${pointCount} del fabbisogno della stanza.`
                      : "Quota iniziale modificabile del fabbisogno della stanza."}
                  </small>
                </label>
              ) : (
                <label className="campo">
                  <span>Numero radiatori</span>
                  <input
                    name="number"
                    aria-label="Numero radiatori"
                    type="number"
                    min="1"
                    max="10"
                    defaultValue={installed.length || 1}
                  />
                  <small className="nota">
                    Quanti radiatori distribuire nella stanza. Se vuoto: 1.
                  </small>
                </label>
              )}
              <label className="campo">
                <span>ΔT di progetto dell’impianto (K)</span>
                <input
                  name="deltaT"
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  defaultValue={initialDeltaT}
                  onChange={(event) =>
                    setDisplayDeltaT(event.currentTarget.value)
                  }
                  required
                />
                <small className="nota">
                  Sovratemperatura acqua/ambiente prevista in esercizio. La resa
                  nominale di catalogo viene corretta per questo ΔT. Esempio
                  75/65/20 °C: (75 + 65) / 2 − 20 = 50 K. Cambiandolo si
                  aggiornano anche ΔT e resa degli altri radiatori dello stesso
                  impianto.
                </small>
              </label>
            </div>
            {onPlace && (
              <p className={`nota ${radiatorStyles.fieldNote}`}>
                Un radiatore per ogni punto: per aggiungerne altri, crea altri
                punti sulla pianta. Il totale della stanza resta nella vista
                impianto.
              </p>
            )}
            <label className="campo">
              <span>Parete</span>
              <select name="wallId">
                <option value="">Distribuzione automatica sulle pareti</option>
                {project.walls
                  .filter((w) => room.wallIds.includes(w.id))
                  .map((w, i) => (
                    <option key={w.id} value={w.id}>
                      Parete {i + 1}
                    </option>
                  ))}
              </select>
            </label>
            <details>
              <summary>Vincoli dimensionali opzionali</summary>
              <label className="campo">
                <span>Larghezza max ciascuno (mm)</span>
                <input type="number" name="maxWidth" min="1" />
              </label>
              <label className="campo">
                <span>Altezza max (mm)</span>
                <input type="number" name="maxHeight" min="1" />
              </label>
              <label className="campo">
                <span>Profondità max (mm)</span>
                <input type="number" name="maxDepth" min="1" />
              </label>
              <div className="griglia-misure">
                <label className="campo">
                  <span>Min elementi</span>
                  <input type="number" name="minElements" min="1" max="500" />
                </label>
                <label className="campo">
                  <span>Max elementi</span>
                  <input type="number" name="maxElements" min="1" max="500" />
                </label>
              </div>
            </details>
            <p className="nota">
              Base iniziale a 0,10 m dal pavimento. Verificare le distanze nel
              manuale del modello.
            </p>
            {singleCandidate ? (
              <p className={`nota ${radiatorStyles.fieldNote}`}>
                {saveButtonRef
                  ? "Un solo modello corrisponde ai criteri: il calcolo è automatico. Se premi Salva prima che finisca, attendi il risultato e premi di nuovo Salva per confermare."
                  : "Un solo modello corrisponde ai criteri: il calcolo è automatico. Controlla la soluzione prima di applicarla."}
              </p>
            ) : (
              <button
                className={`bottone pieno ${radiatorStyles.submit}`}
                type="submit"
                disabled={searching}
              >
                {searching
                  ? "Ricerca radiatori…"
                  : "Trova radiatori compatibili"}
              </button>
            )}
            {/* Salva del popup prima che il calcolo automatico sia concluso:
                invia i criteri invece di rifiutare un modello già scelto. */}
            {saveButtonRef && !visibleSolutions?.length && (
              <button
                ref={saveButtonRef}
                type="submit"
                hidden
                disabled={searching}
                style={{ display: "none" }}
              />
            )}
            {searching && (
              <button
                className={`bottone ${radiatorStyles.submit}`}
                type="button"
                onClick={() => {
                  searchController.current?.abort();
                  requestId.current++;
                  setSearching(false);
                  setProgress(null);
                }}
              >
                Annulla ricerca
              </button>
            )}
          </div>
        </form>
        <div
          className={`${styles.result} ${radiatorStyles.solutions}`}
          aria-label="Soluzioni radiatori"
        >
          <h4>Soluzioni compatibili</h4>
          {!onPlace && !(room.designLoadW > 0) && (
            <p className="avviso attenzione">
              Fabbisogno della stanza non disponibile: completa i dati della stanza prima del dimensionamento.
            </p>
          )}
          {saveButtonRef && !!visibleSolutions?.length && (
            <p className="nota">Salva applicherà la soluzione selezionata.</p>
          )}
          {visibleSolutions === null && !searching && (
            <div className={styles.empty}>
              <h4>
                {singleCandidate
                  ? "Un solo modello corrispondente"
                  : "Trova la soluzione per questa stanza"}
              </h4>
              <p>
                {singleCandidate
                  ? saveButtonRef
                    ? "Il dimensionamento parte da solo. Controlla la soluzione e conferma con Salva."
                    : "Il dimensionamento parte da solo. Controlla la soluzione prima di applicarla."
                  : "Completa i criteri e premi “Trova radiatori compatibili”. Potrai confrontare potenza, ingombri e numero di elementi."}
              </p>
            </div>
          )}
          {searching && (
            <p className="nota" role="status">
              Ricerca completa in corso.
              {progress
                ? ` ${progress.phase} · ${formatNumber(progress.states, 0)} stati verificati.${progress.bestPowerW !== null ? ` Potenza provvisoria ${formatNumber(progress.bestPowerW)} W.` : ""}`
                : " Preparazione calcolo…"}{" "}
              Le soluzioni saranno applicabili al termine della verifica.
            </p>
          )}
          {visibleSolutions?.length === 0 && (
            <div className="avviso attenzione">
              Nessuna configurazione commerciale soddisfa fabbisogno e vincoli.{" "}
              {onPlace
                ? "Riduci la potenza da coprire su questo punto e distribuisci il resto su altri punti, oppure scegli un altro modello."
                : "Aumenta numero radiatori o modifica i vincoli."}
            </div>
          )}
          {visibleSolutions?.slice(0, 3).map((solution, index) => (
            <div
              className={`soluzione-radiatore ${index === 0 ? `${styles.recommendation} ${radiatorStyles.recommendation}` : ""} ${saveButtonRef && index === selectedSolution ? radiatorStyles.selectedSolution : ""}`}
              aria-current={
                saveButtonRef && index === selectedSolution
                  ? "true"
                  : undefined
              }
              key={solution.units
                .map((u) => `${u.variant.id}:${u.elements}`)
                .join("|")}
            >
              <span className="etichetta tinta">
                {index === 0 ? "Consigliata" : `Alternativa ${index}`}
              </span>
              <h3>
                {[
                  ...new Set(solution.units.map((u) => u.variant.manufacturer)),
                ].join(" + ")}{" "}
                ·{" "}
                {new Set(solution.units.map((u) => u.variant.id)).size > 1
                  ? `${[...new Set(solution.units.map((u) => u.variant.family))].join(" + ")} · combinazione mista`
                  : solution.variant.model}
              </h3>
              <p>
                {solution.elements.length}{" "}
                {solution.elements.length === 1 ? "radiatore" : "radiatori"} ·{" "}
                {solution.units
                  .map((unit) =>
                    unit.variant.construction === "fixed"
                      ? "corpo unico"
                      : `${unit.elements} elementi`,
                  )
                  .join(" + ")}
              </p>
              <p className="nota">
                Larghezza:{" "}
                {solution.units.map((unit) => `${unit.widthMm} mm`).join(" + ")}
              </p>
              <strong>
                {formatNumber(solution.totalPowerW / 1000)} kW · +
                {formatNumber(solution.marginPercent, 1)}%
              </strong>
              <p className="nota">
                Ingombri L × H × P:{" "}
                {solution.units
                  .map(
                    (unit) =>
                      `${unit.widthMm} × ${unit.variant.heightMm} × ${unit.variant.depthMm} mm`,
                  )
                  .join(" · ")}
              </p>
              <p className="nota">
                {solution.units.every((unit) => hasOriginalModel(unit.variant))
                  ? "Modello 3D originale disponibile"
                  : solution.units.every(
                        (unit) => !hasOriginalModel(unit.variant),
                      )
                    ? "Modello 3D originale non disponibile"
                    : "Disponibilità modello 3D: vedi dettagli dei singoli radiatori"}
              </p>
              <details>
                <summary>Misure e dati dei radiatori</summary>
                {solution.units.map((unit, unitIndex) => (
                  <p className="nota" key={unitIndex}>
                    {unitIndex + 1}. {unit.variant.manufacturer}{" "}
                    {unit.variant.model} ·{" "}
                    {unit.variant.construction === "fixed"
                      ? "corpo unico"
                      : `${unit.elements} elementi`}
                    {unit.variant.columns
                      ? ` · ${unit.variant.columns} colonne`
                      : ""}
                    <br />
                    Ingombro L × H × P: {unit.widthMm} × {unit.variant.heightMm}{" "}
                    × {unit.variant.depthMm} mm
                    {unit.variant.geometryAccuracy === "schematic" && (
                      <>
                        <br />
                        Ingombro 3D schematico:{" "}
                        {unit.variant.geometryNote ??
                          "verificare profondità e posa sul disegno originale."}
                      </>
                    )}
                    <br />
                    {hasOriginalModel(unit.variant)
                      ? "Modello 3D originale disponibile"
                      : "Modello 3D originale non disponibile"}
                    <br />
                    Interasse: {unit.variant.interaxisMm} mm ·{" "}
                    {formatNumber(unit.powerW)} W a ΔT {solution.deltaTK} K
                    <br />
                    Peso:{" "}
                    {unit.variant.weightKg === null
                      ? "Dato non disponibile"
                      : `${formatNumber(unit.variant.weightKg * unit.elements)} kg`}{" "}
                    · Acqua:{" "}
                    {unit.variant.waterContentL === null
                      ? "Dato non disponibile"
                      : `${formatNumber(unit.variant.waterContentL * unit.elements)} l`}
                  </p>
                ))}
              </details>
              {!solution.searchComplete && (
                <p className="avviso attenzione">
                  Risultato non definitivo. Attendere il completamento della
                  ricerca prima di applicare la soluzione.
                </p>
              )}
              <details>
                <summary>Calcolo e fonte</summary>
                {solution.log.map((line, i) => (
                  <p key={i} className="nota">
                    {line}
                  </p>
                ))}
                {[
                  ...new Map(
                    solution.units.map((u) => [u.variant.id, u.variant]),
                  ).values(),
                ].map((variant) => (
                  <div key={variant.id}>
                    <p className="nota">
                      {variant.model}: {variant.widthNote}
                    </p>
                    <a
                      className="fonte-catalogo"
                      href={variant.sourceMetadata.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Scheda originale produttore · {variant.model}
                    </a>
                  </div>
                ))}
              </details>
              <button
                className="bottone pieno"
                disabled={!solution.searchComplete}
                ref={index === selectedSolution ? saveButtonRef : undefined}
                hidden={!!saveButtonRef}
                style={saveButtonRef ? { display: "none" } : undefined}
                onClick={() => applySolution(solution, wallId)}
              >
                Applica e posiziona
              </button>
              {saveButtonRef && (
                <button
                  className="bottone"
                  aria-pressed={index === selectedSolution}
                  disabled={!solution.searchComplete}
                  onClick={() => setSelectedSolution(index)}
                >
                  {index === selectedSolution
                    ? "Selezionata"
                    : "Scegli soluzione"}
                </button>
              )}
            </div>
          ))}
          {!!installed.length && (
            <div className={styles.installed}>
              {installed.length}{" "}
              {installed.length === 1
                ? "radiatore posizionato"
                : "radiatori posizionati"}{" "}
              ·{" "}
              {formatNumber(
                installed.reduce((sum, r) => sum + r.outputW, 0) / 1000,
              )}{" "}
              kW{" "}
              <button
                className="bottone piccolo pericolo"
                onClick={() => {
                  if (window.confirm("Rimuovere i radiatori della stanza?"))
                    commit((p) => ({
                      ...p,
                      radiators: p.radiators.filter(
                        (r) =>
                          r.roomId !== room.id ||
                          (!!installationId &&
                            r.installationId !== installationId),
                      ),
                      rooms: p.rooms.map((r) =>
                        r.id === room.id ? { ...r, systemType: "none" } : r,
                      ),
                    }));
                }}
              >
                Rimuovi radiatori
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
