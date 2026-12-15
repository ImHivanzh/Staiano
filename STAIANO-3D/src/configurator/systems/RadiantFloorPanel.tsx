"use client";
import { useMemo, useState } from "react";
import type { Project, Room } from "@/schemas/project";
import {
  removeFloorHeatingSystem,
  upsertFloorHeatingSystem,
  type FloorHeatingOptions,
} from "@/domain/floor-heating/apply";
import {
  designRadiantFloor,
  type RadiantFloorDesign,
} from "@/domain/thermal/radiant-floor";
import { useProjectStore } from "@/stores/project-store";
import { formatNumber } from "@/utils/format";
import styles from "./SystemConfiguration.module.css";

/** Parsing come numberFromForm (virgola decimale), ma vuoto/testo = NaN, mai 0. */
function parseField(value: string): number {
  const trimmed = value.trim();
  return trimmed === ""
    ? Number.NaN
    : Number(trimmed.replace(",", "."));
}

const stateText = (value: number) => String(value);

export function RadiantFloorPanel({
  project,
  room,
  onClose,
}: {
  project: Project;
  room: Room;
  onClose?: () => void;
}) {
  const commit = useProjectStore((state) => state.commit);
  const existing = (project.floorHeatingSystems ?? []).find(
    (row) => row.roomId === room.id,
  );
  const [indoorTempC, setIndoorTempC] = useState(
    stateText(
      existing?.indoorTempC ??
        project.projectSettings.thermalBeta?.indoorTempC ??
        20,
    ),
  );
  const [supplyTempC, setSupplyTempC] = useState(
    stateText(existing?.supplyTempC ?? 35),
  );
  const [returnTempC, setReturnTempC] = useState(
    stateText(existing?.returnTempC ?? 30),
  );
  const [resistance, setResistance] = useState(
    stateText(existing?.pipeToSurfaceResistanceM2KperW ?? 0.1),
  );
  const [activeAreaPercent, setActiveAreaPercent] = useState(
    stateText(
      existing?.activeAreaFraction !== undefined
        ? Math.round(existing.activeAreaFraction * 100 * 100) / 100
        : 90,
    ),
  );
  const [automaticSpacing, setAutomaticSpacing] = useState(
    existing?.pipeSpacingMm === undefined,
  );
  const [pipeSpacingMm, setPipeSpacingMm] = useState(
    stateText(existing?.pipeSpacingMm ?? 150),
  );
  const [maxCircuitLengthM, setMaxCircuitLengthM] = useState(
    stateText(existing?.maxCircuitLengthM ?? 100),
  );
  const [connectionLength, setConnectionLength] = useState(
    stateText(existing?.connectionLengthPerCircuitM ?? 0),
  );
  const [maxSurfaceTempC, setMaxSurfaceTempC] = useState(
    stateText(existing?.maxSurfaceTempC ?? 29),
  );
  const [confirmRemove, setConfirmRemove] = useState(false);

  const hasLoad = room.netAreaM2 > 0 && room.designLoadW > 0;

  const parsed = useMemo(() => {
    const indoor = parseField(indoorTempC),
      supply = parseField(supplyTempC),
      returnValue = parseField(returnTempC),
      resistanceValue = parseField(resistance),
      activePercent = parseField(activeAreaPercent),
      spacing = parseField(pipeSpacingMm),
      maxCircuit = parseField(maxCircuitLengthM),
      connection = parseField(connectionLength),
      maxSurface = parseField(maxSurfaceTempC);
    const fields = [
      indoor,
      supply,
      returnValue,
      resistanceValue,
      activePercent,
      maxCircuit,
      connection,
      maxSurface,
      ...(automaticSpacing ? [] : [spacing]),
    ];
    let error: string | null = null;
    if (!fields.every(Number.isFinite))
      error = "Compila tutti i campi numerici con valori validi.";
    else if (supply <= returnValue)
      error = "La temperatura di mandata deve essere maggiore del ritorno.";
    else if (indoor >= supply)
      error = "La temperatura interna deve essere minore della mandata.";
    else if (activePercent <= 0 || activePercent > 100)
      error =
        "La superficie attiva deve essere maggiore di 0 e non superiore al 100%.";
    else if (resistanceValue < 0)
      error = "La resistenza tubo-superficie non può essere negativa.";
    else if (!automaticSpacing && spacing <= 0)
      error = "Il passo dei tubi deve essere positivo.";
    else if (maxCircuit <= 0)
      error = "La lunghezza massima del circuito deve essere positiva.";
    else if (connection < 0 || connection >= maxCircuit)
      error = "Il collegamento deve essere non negativo e inferiore alla lunghezza massima del circuito.";
    const options: FloorHeatingOptions = {
      indoorTempC: indoor,
      supplyTempC: supply,
      returnTempC: returnValue,
      pipeToSurfaceResistanceM2KperW: resistanceValue,
      activeAreaFraction: activePercent / 100,
      // Sempre presente: undefined esplicito = torna al passo automatico.
      pipeSpacingMm: automaticSpacing ? undefined : spacing,
      maxCircuitLengthM: maxCircuit,
      connectionLengthPerCircuitM: connection,
      maxSurfaceTempC: maxSurface,
    };
    let design: RadiantFloorDesign | null = null;
    if (!error && hasLoad) {
      try {
        design = designRadiantFloor({
          ...options,
          areaM2: room.netAreaM2,
          requiredPowerW: room.designLoadW,
        });
      } catch (caught) {
        error =
          caught instanceof Error
            ? caught.message
            : "Parametri fuori intervallo supportato.";
      }
    }
    return { options, error, design };
  }, [
    indoorTempC,
    supplyTempC,
    returnTempC,
    resistance,
    activeAreaPercent,
    automaticSpacing,
    pipeSpacingMm,
    maxCircuitLengthM,
    connectionLength,
    maxSurfaceTempC,
    hasLoad,
    room.netAreaM2,
    room.designLoadW,
  ]);

  const { options, error, design } = parsed;
  // Salva resta attivo anche se il design non è fattibile (configurazione
  // salvata volutamente, la validation segnala il problema): si disabilita
  // solo per input invalidi o stanza senza carico di progetto.
  const saveDisabled = !hasLoad || error !== null || design === null;

  const field = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    hint: string,
    disabled = false,
  ) => (
    <label className="campo">
      <span>{label}</span>
      <input
        type="number"
        step="any"
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      <small className="nota">{hint}</small>
    </label>
  );

  return (
    <section className={styles.panel} aria-label="Configurazione pavimento radiante">
      <header className={styles.heading}>
        <h3>Pavimento radiante</h3>
        <p className="nota">
          Dimensionamento preliminare dei circuiti a pavimento della stanza{" "}
          {room.name || "selezionata"}: superficie netta{" "}
          {formatNumber(room.netAreaM2)} m², fabbisogno{" "}
          {formatNumber(room.designLoadW, 0)} W.
        </p>
      </header>
      <div className={styles.layout}>
        <div className={styles.controls}>
          <h4>Temperature e circuito</h4>
          {field(
            "Temperatura interna",
            indoorTempC,
            setIndoorTempC,
            "°C — temperatura ambiente di progetto della stanza.",
          )}
          {field(
            "Temperatura di mandata",
            supplyTempC,
            setSupplyTempC,
            "°C — acqua in ingresso ai circuiti; per il pavimento radiante tipicamente 30–40 °C.",
          )}
          {field(
            "Temperatura di ritorno",
            returnTempC,
            setReturnTempC,
            "°C — acqua in uscita dai circuiti, minore della mandata.",
          )}
          {field(
            "Resistenza tubo-superficie",
            resistance,
            setResistance,
            "m²K/W — caduta di temperatura tra acqua e superficie (sottofondo + rivestimento); tipico 0,10.",
          )}
          {field(
            "Superficie attiva",
            activeAreaPercent,
            setActiveAreaPercent,
            "% della superficie netta percorsa dai tubi (esclusi ingombri e fasce); tipico 90%.",
          )}
          <label className="campo">
            <span>
              <input
                type="checkbox"
                checked={automaticSpacing}
                onChange={(event) =>
                  setAutomaticSpacing(event.currentTarget.checked)
                }
              />{" "}
              Passo automatico
            </span>
            <small className="nota">
              Il passo viene scelto dal flusso termico richiesto (100–250 mm).
              Disattivalo per impostare un interasse preciso.
            </small>
          </label>
          {field(
            "Passo tubi",
            pipeSpacingMm,
            setPipeSpacingMm,
            "mm — interasse dei tubi nel pavimento.",
            automaticSpacing,
          )}
          {field(
            "Lunghezza massima circuito",
            maxCircuitLengthM,
            setMaxCircuitLengthM,
            "m — lunghezza massima ammessa per singolo circuito; oltre si aggiungono circuiti.",
          )}
          {field(
            "Collegamento al collettore per circuito",
            connectionLength,
            setConnectionLength,
            "m — somma di mandata e ritorno fuori dalla superficie attiva; misura il percorso previsto. 0 indica collegamento non stimato.",
          )}
          {field(
            "Temperatura superficiale massima",
            maxSurfaceTempC,
            setMaxSurfaceTempC,
            "°C — limite della temperatura del pavimento (tipico 29 °C negli ambienti di permanenza).",
          )}
        </div>
        <div className={styles.result}>
          <h4>Dimensionamento</h4>
          {!hasLoad ? (
            <p role="status" className="nota">
              Questa stanza non ha un carico termico di progetto: imposta
              prima il calcolo termico.
            </p>
          ) : error ? (
            <p role="alert" className="nota">
              {error}
            </p>
          ) : (
            design && (
              <>
                <div
                  className={styles.recommendation}
                  aria-label="Esito dimensionamento"
                >
                  {design.feasible ? (
                    <>
                      <strong>Preliminarmente compatibile con le temperature impostate</strong>
                      <p>
                        La potenza disponibile ({formatNumber(design.availablePowerW, 0)} W)
                        copre il fabbisogno della stanza con {design.circuits}{" "}
                        {design.circuits === 1 ? "circuito" : "circuiti"}.
                      </p>
                    </>
                  ) : (
                    <>
                      <strong>Non fattibile alle temperature impostate</strong>
                      <ul>
                        {design.warnings.map((warning) => (
                          <li key={warning}>{warning}</li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
                <dl className={styles.facts}>
                  <div>
                    <dt>Superficie attiva</dt>
                    <dd>{formatNumber(design.activeAreaM2)} m²</dd>
                  </div>
                  <div>
                    <dt>Flusso termico richiesto</dt>
                    <dd>{formatNumber(design.requiredHeatFluxWm2, 0)} W/m²</dd>
                  </div>
                  <div>
                    <dt>Temperatura superficiale</dt>
                    <dd>{formatNumber(design.surfaceTempC)} °C</dd>
                  </div>
                  <div>
                    <dt>Temperatura media acqua richiesta</dt>
                    <dd>{formatNumber(design.meanWaterTempRequiredC)} °C</dd>
                  </div>
                  <div>
                    <dt>Temperatura di mandata richiesta</dt>
                    <dd>{formatNumber(design.supplyTempRequiredC)} °C</dd>
                  </div>
                  <div>
                    <dt>Potenza disponibile entro il limite superficiale</dt>
                    <dd>{formatNumber(design.availablePowerW, 0)} W</dd>
                  </div>
                  <div>
                    <dt>Passo tubi</dt>
                    <dd>
                      {formatNumber(design.pipeSpacingMm, 0)} mm
                      {automaticSpacing ? " (automatico)" : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Tubi totali inclusi collegamenti stimati</dt>
                    <dd>{formatNumber(design.totalPipeLengthM)} m</dd>
                  </div>
                  <div>
                    <dt>Circuiti</dt>
                    <dd>
                      {design.circuits} × {formatNumber(design.circuitLengthM)} m
                    </dd>
                  </div>
                  <div>
                    <dt>Superficie per circuito</dt>
                    <dd>{formatNumber(design.circuitAreaM2)} m²</dd>
                  </div>
                  <div>
                    <dt>Portata per circuito</dt>
                    <dd>{formatNumber(design.flowPerCircuitLmin)} L/min</dd>
                  </div>
                  <div>
                    <dt>Portata totale</dt>
                    <dd>{formatNumber(design.totalFlowLmin)} L/min</dd>
                  </div>
                </dl>
              </>
            )
          )}
          <div className={styles.actions}>
            <button
              type="button"
              className="bottone chiara"
              disabled={saveDisabled}
              onClick={() => {
                commit((p) =>
                  upsertFloorHeatingSystem(p, { roomId: room.id, options }),
                );
                onClose?.();
              }}
            >
              {existing ? "Aggiorna pavimento radiante" : "Salva pavimento radiante"}
            </button>
            {existing &&
              (confirmRemove ? (
                <>
                  <span className="nota">
                    Rimuovere il pavimento radiante della stanza?
                  </span>
                  <button
                    type="button"
                    className="bottone piccolo pericolo"
                    onClick={() => {
                      commit((p) => removeFloorHeatingSystem(p, room.id));
                      onClose?.();
                    }}
                  >
                    Sì, rimuovi
                  </button>
                  <button
                    type="button"
                    className="bottone piccolo"
                    onClick={() => setConfirmRemove(false)}
                  >
                    Annulla
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="bottone piccolo pericolo"
                  onClick={() => setConfirmRemove(true)}
                >
                  Rimuovi pavimento radiante
                </button>
              ))}
          </div>
          <p className="nota">
            Stima semplificata: il passo automatico è indicativo e non modifica
            la resa calcolata. La lunghezza include i collegamenti inseriti,
            ma non eventuali curve o sfridi. Verificare tracciato, curve di resa del produttore,
            perdite di carico, portate e bilanciamento prima dell’esecuzione.
          </p>
        </div>
      </div>
    </section>
  );
}
