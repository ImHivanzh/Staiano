"use client";
import { useEffect, useRef, useState, type Ref } from "react";
import type { Point, Project, Room } from "@/schemas/project";
import { ductedRoomAllocation } from "@/domain/ducted/apply";
import {
  airTerminalCatalog,
  airTerminalMountings,
} from "@/domain/catalogs/air-terminals";
import {
  sizeAirTerminal,
  acousticUpperBound,
} from "@/domain/air-terminals/size";
import {
  terminalAirflowBalance,
  terminalSizingFlow,
} from "@/domain/air-terminals/airflow-balance";
import { ductedMaximumAirflow } from "@/domain/ducted/machine";
import { OperatorTerminalControls } from "./OperatorTerminalControls";
import { formatNumber } from "@/utils/format";
import styles from "./RoomAirTerminals.module.css";
import { TerminalFamilyPicker } from "./TerminalFamilyPicker";
import { installationRoom } from "@/domain/installations";
import { terminalPointStacchi } from "@/domain/air-terminals/commercial-bom";
import {
  SizeButtons,
  TerminalSolutionChoices,
  defaultTerminalNoise,
  preferredTerminalSolution,
  terminalNoiseLevels,
} from "./TerminalSizeChoices";

export function RoomAirTerminals({
  project,
  room: initialRoom,
  installationId,
  point,
  existingTerminalId,
  initialUse = "supply",
  onPlaced,
  systemId: requestedSystemId,
  draftId,
  saveButtonRef,
}: {
  project: Project;
  room: Room;
  installationId?: string;
  point: Point;
  existingTerminalId?: string;
  initialUse?: "supply" | "return";
  onPlaced: () => void;
  systemId?: string | null;
  draftId?: string;
  saveButtonRef?: Ref<HTMLButtonElement>;
}) {
  const room = installationRoom(project, initialRoom, installationId);
  const allocation =
    requestedSystemId === null
      ? null
      : ductedRoomAllocation(
          project,
          room.id,
          installationId,
          requestedSystemId ?? undefined,
        );
  const existing = project.airTerminals.find(
    (item) => item.id === existingTerminalId,
  );
  const existingVariant = airTerminalCatalog.families
    .find((family) => family.familyCode === existing?.family)
    ?.variants.find((variant) => variant.id === existing?.productId);
  const [use, setUse] = useState<"supply" | "return">(
    existing?.use ?? initialUse,
  );
  const [familyCode, setFamilyCode] = useState<string | null>(
    existing?.family ?? null,
  );
  const [slotCount, setSlotCount] = useState<number | null>(
    existingVariant?.slotCount ?? null,
  );
  const [slotWidth, setSlotWidth] = useState<number | null>(
    existingVariant?.slotWidthMm ?? null,
  );
  const [choice, setChoice] = useState<number | null>(null);
  const [noise, setNoise] = useState<number | null>(null);
  const [mounting, setMounting] = useState<"wall" | "ceiling">(
    existing?.mounting === "wall" ? "wall" : "ceiling",
  );
  const stepHeading = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (familyCode) {
      stepHeading.current?.focus({ preventScroll: true });
    }
  }, [familyCode]);
  const systemId = allocation?.system.id ?? null;
  const sizingSystems = project.hvacSystems.filter(
    (system) =>
      system.type === "ducted" &&
      (system.indoorUnits.some((unit) => unit.floorId === room.floorId) ||
        (!system.indoorUnits.length && system.roomIds.includes(room.id))) &&
      (!installationId || system.installationId === installationId),
  );
  const [sizingChoice, setSizingChoice] = useState("");
  const sizingSystem =
    allocation?.system ??
    sizingSystems.find((system) => system.id === sizingChoice) ??
    sizingSystems.find(
      (system) =>
        system.id === (existing?.pendingSystemId ?? requestedSystemId),
    ) ??
    (sizingSystems.length === 1 ? sizingSystems[0] : undefined);
  const sizingAllocation = sizingSystem
    ? ductedRoomAllocation(
        {
          ...project,
          hvacSystems: project.hvacSystems.map((system) =>
            system.id === sizingSystem.id
              ? {
                  ...system,
                  roomIds: [...new Set([...system.roomIds, room.id])],
                }
              : system,
          ),
        },
        room.id,
        sizingSystem.installationId,
        sizingSystem.id,
      )
    : null;
  const targetSystemId = systemId ?? sizingSystem?.id;
  const targetSystem = targetSystemId
    ? (project.hvacSystems.find((system) => system.id === targetSystemId) ??
      sizingSystem)
    : undefined;
  const baseAirflowM3h =
    use === "supply"
      ? (sizingAllocation?.airflowM3h ?? allocation?.airflowM3h ?? null)
      : targetSystem
        ? ductedMaximumAirflow(targetSystem)
        : null;
  // La ripresa si dimensiona sul residuo macchina diviso tra i punti di ripresa
  // ancora da piazzare, inclusi quelli delle altre stanze della macchina.
  const sizingCtx =
    targetSystem && baseAirflowM3h != null
      ? terminalSizingFlow({
          project,
          systemId: targetSystem.id,
          use,
          roomId: room.id,
          totalAirflowM3h: baseAirflowM3h,
          currentTerminalId: existingTerminalId,
        })
      : null;
  const returnBalance =
    systemId && use === "return"
      ? terminalAirflowBalance(project, systemId, "return")
      : null;
  const requiredForSizing = sizingCtx
    ? sizingCtx.remainingAirflowM3h > 0
      ? sizingCtx.remainingAirflowM3h
      : null
    : use === "return"
      ? null
      : (sizingAllocation?.airflowM3h ?? allocation?.airflowM3h ?? null);
  const balance = systemId
    ? use === "return" && returnBalance
      ? returnBalance
      : terminalAirflowBalance(project, systemId, use, room.id)
    : { required: 0, installed: 0, remaining: 0, excess: 0 };
  const total = systemId
    ? use === "return" && returnBalance
      ? returnBalance
      : terminalAirflowBalance(project, systemId, use)
    : balance;
  const declaredPoints =
    use === "supply" ? room.supplyPoints : room.returnPoints;
  const points = sizingCtx ? sizingCtx.totalPoints : declaredPoints;
  // La ripresa conta i punti della macchina: il carico resta sulla stanza.
  const loadPoints = Math.max(1, use === "supply" ? points : declaredPoints);
  // sizeAirTerminal lancia oltre 100 punti: il dimensionamento return è
  // machine-wide e può superarli, quindi il divisore va clampato qui.
  const sizingPoints = Math.min(
    100,
    sizingCtx ? sizingCtx.sizingPoints : declaredPoints,
  );
  // Il clamp a 100 vale solo per sizeAirTerminal; i metri lineari sotto
  // dividono per i punti reali (machine-wide possono superare 100).
  const metersDivisor = sizingCtx ? sizingCtx.sizingPoints : declaredPoints;
  const options = airTerminalCatalog.families
    .filter((family) => family.use.includes(use))
    .map((family) => ({
      family,
      compatible:
        sizeAirTerminal(requiredForSizing, sizingPoints, family, use).length >
        0,
    }));
  const family = options.find(
    (item) => item.family.familyCode === familyCode,
  )?.family;
  const allSolutions = family
    ? sizeAirTerminal(requiredForSizing, sizingPoints, family, use)
    : [];
  const slots = [
    ...new Set(
      allSolutions
        .map((item) => item.variant.slotCount)
        .filter((count) => count !== null),
    ),
  ].sort((a, b) => a - b);
  const countSolutions = allSolutions.filter(
    (item) => slotCount === null || item.variant.slotCount === slotCount,
  );
  const slotWidths = [
    ...new Set(
      countSolutions
        .map((item) => item.variant.slotWidthMm)
        .filter((width) => width !== null),
    ),
  ].sort((a, b) => a - b);
  const selectedWidth =
    slotWidth ??
    countSolutions[0]?.variant.slotWidthMm ??
    (slotWidths.includes(30) ? 30 : (slotWidths[0] ?? null));
  const solutions = countSolutions.filter(
    (item) =>
      selectedWidth === null || item.variant.slotWidthMm === selectedWidth,
  );
  // Il consiglio segue il rumore massimo scelto (default: il minimo fra 32 e
  // 39 dB). Senza questo filtro vinceva sempre la taglia più grande.
  const noiseLevels = terminalNoiseLevels(solutions);
  // In modifica si riparte dal dB della bocchetta salvata: così la taglia
  // selezionata resta nella lista e non compare un secondo livello.
  const existingSolution =
    choice === null && existing
      ? solutions.find(
          (item) =>
            item.variant.id === existing.productId &&
            item.variant.operatingPoints.indexOf(item.operatingPoint) ===
              existing.operatingPointIndex,
        )
      : undefined;
  const activeNoise =
    noise !== null && noiseLevels.includes(noise)
      ? noise
      : ((existingSolution
          ? acousticUpperBound(existingSolution.operatingPoint)
          : null) ?? defaultTerminalNoise(noiseLevels, family?.familyCode));
  const preferred = (list: typeof allSolutions) =>
    preferredTerminalSolution(list, activeNoise) ?? list[0];
  const overallRecommendation = requiredForSizing
    ? preferred(allSolutions)
    : undefined;
  const recommendedSolution = requiredForSizing
    ? preferred(solutions)
    : undefined;
  const recommendedModules = recommendedSolution?.moduleLengthsMm;
  const recommendedCompositionLabel = recommendedModules?.length
    ? `${recommendedModules.length} ${recommendedModules.length === 1 ? "modulo" : "moduli"} · ${recommendedModules.join(" + ")} mm per punto`
    : null;
  const recommendedStacchi =
    family && recommendedSolution
      ? terminalPointStacchi(family.familyCode, recommendedSolution)
      : null;
  const solution =
    existingSolution ??
    (choice !== null ? solutions[choice] : undefined) ??
    preferred(solutions) ??
    solutions[0];
  function reset() {
    setFamilyCode(null);
    setSlotCount(null);
    setSlotWidth(null);
    setChoice(null);
    setNoise(null);
  }
  return (
    <section className={styles.panel} aria-label="Bocchette della stanza">
      <h3>Bocchette · {room.name}</h3>
      {family?.isLinearPerMeter &&
      solution &&
      requiredForSizing &&
      solution.operatingPoint.airflowPerMeterM3h ? (
        <div className={styles.linearTotal} role="status">
          Facendo tutte le bocchette come questa (stessa larghezza feritoia e
          stesso modello){" "}
          {use === "supply"
            ? "in questa stanza"
            : "per la ripresa della macchina"}{" "}
          servirebbero{" "}
          <strong>
            {formatNumber(
              (requiredForSizing / metersDivisor) *
                points /
                solution.operatingPoint.airflowPerMeterM3h,
              3,
            )}{" "}
            m
          </strong>
          .
          <small>
            {points > 1
              ? `${formatNumber(requiredForSizing / metersDivisor / solution.operatingPoint.airflowPerMeterM3h, 3)} m per punto · `
              : ""}
            Lunghezza teorica, senza sfrido e prima dei moduli commerciali.
          </small>
        </div>
      ) : null}
      {!systemId && (
        <p className="nota">
          Bocchetta indipendente. Configura modello e dimensioni; usa Collega
          per associarla a una macchina.
        </p>
      )}
      {!systemId && sizingSystems.length > 1 && (
        <label className="campo">
          <span>Macchina per dimensionamento</span>
          <select
            value={sizingSystem?.id ?? ""}
            onChange={(event) => {
              setSizingChoice(event.target.value);
              setChoice(null);
            }}
          >
            <option value="">Scegli la macchina per calcolare la taglia</option>
            {sizingSystems.map((system) => (
              <option key={system.id} value={system.id}>
                {system.name ??
                  system.genericMachine?.model ??
                  system.productId}
              </option>
            ))}
          </select>
        </label>
      )}
      {systemId && (
        <p className={styles.balance} role="status" aria-live="polite">
          Restano <strong>{formatNumber(balance.remaining, 0)} m³/h</strong>{" "}
          {use === "supply"
            ? "da distribuire nell’ambiente"
            : "di ripresa per la macchina"}
          .
          <span>
            Installati {formatNumber(balance.installed, 0)} /{" "}
            {formatNumber(balance.required, 0)} m³/h
          </span>
          {balance.excess > 0 && (
            <span>
              Capacità oltre il fabbisogno: {formatNumber(balance.excess, 0)}{" "}
              m³/h.
            </span>
          )}
          {use === "supply" && allocation!.system.roomIds.length > 1 && (
            <span>
              Restano {formatNumber(total.remaining, 0)} m³/h nell’intero
              impianto. Ogni ambiente richiede la propria mandata.
            </span>
          )}
          {use === "return" && allocation!.system.roomIds.length > 1 && (
            <span>
              La ripresa si dimensiona sul totale macchina. Se la distribuisci
              in più ambienti, la somma resta questa.
            </span>
          )}
        </p>
      )}
      <div
        className={styles.switch}
        role="group"
        aria-label="Funzione delle bocchette"
      >
        {(["supply", "return"] as const).map((value) => (
          <button
            key={value}
            className={`bottone piccolo ${use === value ? "chiara" : ""}`}
            aria-pressed={use === value}
            onClick={() => {
              setUse(value);
              reset();
            }}
          >
            {value === "supply" ? "Mandata" : "Ripresa"}
          </button>
        ))}
      </div>
      {!family ? (
        <TerminalFamilyPicker
          key={use}
          use={use}
          options={options}
          onSelect={(selected) => {
            setFamilyCode(selected.familyCode);
            setSlotWidth(null);
            setNoise(null);
            const selectedSolutions = sizeAirTerminal(
              requiredForSizing,
              sizingPoints,
              selected,
              use,
            );
            setSlotCount(
              requiredForSizing
                ? (selectedSolutions[0]?.variant.slotCount ?? null)
                : (selectedSolutions
                    .map((item) => item.variant.slotCount)
                    .filter((count) => count !== null)
                    .sort((a, b) => a - b)[0] ?? null),
            );
            setSlotWidth(
              requiredForSizing
                ? (selectedSolutions[0]?.variant.slotWidthMm ?? null)
                : null,
            );
            setChoice(null);
            setMounting(airTerminalMountings(selected)?.[0] ?? "wall");
          }}
        />
      ) : (
        solution && (
          <>
            <div
              className={styles.modelHeading}
              ref={stepHeading}
              tabIndex={-1}
            >
              <h4 className={styles.choiceHeading}>
                Modello · {family.familyCode}
              </h4>
              <button className="bottone piccolo" onClick={reset}>
                Cambia modello bocchetta
              </button>
            </div>
            <div>
              <div>
                {systemId &&
                  family.isLinearPerMeter &&
                  solution.operatingPoint.airflowPerMeterM3h && (
                    <p
                      className="nota"
                      aria-label="Metri ancora necessari"
                      aria-live="polite"
                    >
                      Servono ancora{" "}
                      <strong>
                        {formatNumber(
                          Math.ceil(
                            balance.remaining /
                              solution.operatingPoint.airflowPerMeterM3h,
                          ),
                          0,
                        )}{" "}
                        m
                      </strong>{" "}
                      di questa bocchetta{" "}
                      {use === "supply"
                        ? `in ${room.name}`
                        : "per la ripresa della macchina"}{" "}
                      ·{" "}
                      {formatNumber(solution.operatingPoint.airflowPerMeterM3h)}{" "}
                      m³/h per metro. Totale equivalente:{" "}
                      {formatNumber(
                        Math.ceil(
                          balance.required /
                            solution.operatingPoint.airflowPerMeterM3h,
                        ),
                        0,
                      )}{" "}
                      m.
                    </p>
                  )}
                {recommendedSolution ? (
                  <div
                    className={styles.recommendedSize}
                    aria-label="Misura consigliata"
                  >
                    <div className={styles.recommendedHead}>
                      <strong>Misura consigliata per {room.name}</strong>
                      <span>
                        {family.isLinearPerMeter
                          ? (recommendedCompositionLabel ??
                            `${recommendedSolution.quantityPerPoint} ${recommendedSolution.quantityPerPoint === 1 ? "modulo" : "moduli"} da ${formatNumber((recommendedSolution.commercialLengthM ?? 0) * 1000, 0)} mm per punto`)
                          : `${recommendedSolution.quantityPerPoint} ${recommendedSolution.quantityPerPoint === 1 ? "bocchetta" : "bocchette"}${recommendedSolution.variant.widthMm && recommendedSolution.variant.heightMm ? ` ${recommendedSolution.variant.widthMm} × ${recommendedSolution.variant.heightMm} mm` : ""} per punto`}
                      </span>
                    </div>
                    <dl className={styles.recommendedFacts}>
                      <div>
                        <dt>Portata / punto</dt>
                        <dd>
                          {formatNumber(
                            recommendedSolution.requiredAirflowPerPointM3h,
                            0,
                          )}{" "}
                          <small>m³/h</small>
                        </dd>
                      </div>
                      <div>
                        <dt>Carico / punto</dt>
                        <dd>
                          {formatNumber(
                            room.designLoadW / 1000 / loadPoints,
                            2,
                          )}{" "}
                          <small>kW</small>
                        </dd>
                      </div>
                      <div>
                        <dt>Capacità consigliata</dt>
                        <dd>
                          {formatNumber(
                            recommendedSolution.availableAirflowPerPointM3h,
                            0,
                          )}{" "}
                          <small>m³/h</small>
                        </dd>
                      </div>
                      {recommendedStacchi && (
                        <div>
                          <dt>Stacchi / punto</dt>
                          <dd>{recommendedStacchi.label}</dd>
                        </div>
                      )}
                      <div>
                        <dt>Rumore</dt>
                        <dd>
                          {recommendedSolution.operatingPoint.noiseLabel}{" "}
                          <small>dB(A)</small>
                        </dd>
                      </div>
                    </dl>
                    <p className={styles.recommendedNote}>
                      Stanza {formatNumber(room.netAreaM2)} m² ·{" "}
                      {formatNumber(room.volumeM3, 1)} m³ · fabbisogno{" "}
                      {formatNumber(room.designLoadW / 1000, 2)} kW su{" "}
                      {loadPoints}{" "}
                      {loadPoints === 1 ? "punto" : "punti"}. Il carico per punto è
                      il fabbisogno della stanza diviso per i punti: segue il
                      volume, non un valore fisso.
                    </p>
                    {use === "return" && systemId && (
                      <p className={styles.recommendedNote}>
                        Questa misura è per uno dei punti di ripresa della
                        macchina. Ripresa macchina:{" "}
                        {formatNumber(total.installed, 0)} /{" "}
                        {formatNumber(total.required, 0)} m³/h installati
                        {total.remaining > 0
                          ? `, restano ${formatNumber(total.remaining, 0)} m³/h.`
                          : "."}
                      </p>
                    )}
                  </div>
                ) : use === "return" && systemId && total.remaining === 0 ? (
                  <p className="nota" role="status">
                    Ripresa della macchina coperta.
                  </p>
                ) : use === "supply" &&
                  systemId &&
                  sizingCtx?.remainingAirflowM3h === 0 ? (
                  <p className="nota" role="status">
                    Mandata di questo ambiente già coperta dalle altre
                    bocchette.
                  </p>
                ) : (
                  <p
                    className="nota"
                    aria-label="Portata necessaria per dimensionare"
                  >
                    Collega la bocchetta a una macchina per calcolare la misura
                    consigliata.
                  </p>
                )}
                <div className={`${styles.selection} ${styles.terminalSetup}`}>
                  {slots.length > 0 && (
                    <SizeButtons
                      label="Numero di feritoie"
                      values={slots}
                      value={slotCount}
                      unit="feritoie"
                      recommended={overallRecommendation?.variant.slotCount}
                      onChange={(count) => {
                        setSlotCount(count);
                        setSlotWidth(null);
                        setChoice(null);
                      }}
                    />
                  )}
                  {slotWidths.length > 0 && (
                    <SizeButtons
                      label="Dimensione della feritoia (mm)"
                      values={slotWidths}
                      value={selectedWidth}
                      recommended={recommendedSolution?.variant.slotWidthMm}
                      onChange={(width) => {
                        setSlotWidth(width);
                        setChoice(null);
                      }}
                    />
                  )}
                  {noiseLevels.length > 1 && (
                    <label className={styles.sizeNoise}>
                      <span>Rumore massimo</span>
                      <select
                        aria-label="Rumore massimo della lista taglie"
                        value={activeNoise ?? ""}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          setNoise(value);
                          // Un solo livello in lista: la taglia scelta segue il
                          // rumore appena impostato.
                          const index = solutions.findIndex(
                            (item) =>
                              acousticUpperBound(item.operatingPoint) === value,
                          );
                          if (index >= 0) setChoice(index);
                        }}
                      >
                        {noiseLevels.map((value) => (
                          <option key={value} value={value}>
                            {value} dB(A)
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {family.isLinearPerMeter && use === "supply" && (
                    <p className="nota">
                      Rumore di riferimento:{" "}
                      {solution.operatingPoint.noiseLabel} dB(A). La misura
                      consigliata segue il rumore massimo scelto
                      {activeNoise !== null ? ` (${activeNoise} dB(A))` : ""}.
                    </p>
                  )}
                  <div
                    className={styles.mountingChoices}
                    role="group"
                    aria-label="Montaggio terminale"
                  >
                    <span className={styles.sizeLabel}>
                      Montaggio terminale
                    </span>
                    <div>
                      {(
                        airTerminalMountings(family) ?? ["wall", "ceiling"]
                      ).map((value) => (
                        <button
                          key={value}
                          type="button"
                          aria-pressed={mounting === value}
                          onClick={() => setMounting(value)}
                        >
                          <svg viewBox="0 0 64 40" aria-hidden="true">
                            <path d="M10 34V6H58" />
                            {value === "wall" ? (
                              <path
                                className={styles.mountingTerminal}
                                d="M10 14V27"
                              />
                            ) : (
                              <path
                                className={styles.mountingTerminal}
                                d="M26 6H45"
                              />
                            )}
                            {value === "wall" ? (
                              <path
                                className={styles.mountingAir}
                                d="M17 20H40m-5-4 5 4-5 4"
                              />
                            ) : (
                              <path
                                className={styles.mountingAir}
                                d="M35 13V32m-4-5 4 5 4-5"
                              />
                            )}
                          </svg>
                          {value === "wall" ? "Parete" : "Soffitto"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <details
                    className={styles.technical}
                    open={!family.isLinearPerMeter}
                  >
                    <summary>
                      {family.isLinearPerMeter
                        ? "Prestazioni e misura feritoie"
                        : "Dimensioni della bocchetta"}
                    </summary>
                    <TerminalSolutionChoices
                      solutions={solutions}
                      value={solution}
                      onChange={setChoice}
                      recommended={recommendedSolution}
                      linear={family.isLinearPerMeter}
                      circular={family.shape === "circle"}
                      familyCode={family.familyCode}
                      mounting={mounting}
                      noise={activeNoise}
                      onNoiseChange={setNoise}
                    />
                    {systemId && use === "return" && (
                      <p className="nota">
                        Macchina: {formatNumber(balance.required)} m³/h. Griglia
                        scelta:{" "}
                        {formatNumber(solution.operatingPoint.airflowM3h)} m³/h
                        al punto di catalogo. Ogni inserimento aggiunge una
                        griglia.
                      </p>
                    )}
                    {solution.log.map((line, index) => (
                      <p key={index} className="nota">
                        {line}
                      </p>
                    ))}
                    <p className="nota">{family.geometryNote}</p>
                  </details>
                </div>
              </div>
              <div
                className={`${styles.selection} ${styles.operatorSelection}`}
              >
                <OperatorTerminalControls
                  installationId={installationId}
                  draftId={draftId}
                  saveButtonRef={saveButtonRef}
                  key={`${use}-${family.familyCode}`}
                  project={project}
                  room={room}
                  systemId={systemId}
                  family={family}
                  solution={solution}
                  recommendedSolution={requiredForSizing ? solution : undefined}
                  use={use}
                  mounting={mounting}
                  compact
                  point={point}
                  existingTerminalId={existingTerminalId}
                  onPlaced={onPlaced}
                />
              </div>
            </div>
          </>
        )
      )}
    </section>
  );
}
