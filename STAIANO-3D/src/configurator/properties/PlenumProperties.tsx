"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "@phosphor-icons/react";
import type { Project } from "@/schemas/project";
import { PlenumSketch, type PlenumPortSide } from "./SectionSketches";
import { PlenumConfigurator } from "./PlenumConfigurator";
import { useProjectStore } from "@/stores/project-store";
import { formatNumber, numberFromForm } from "@/utils/format";
import { removeSelection } from "@/domain/geometry/selection";
import { deviceCodes } from "@/services/export/device-codes";
import {
  attachDirectTerminal,
  detachDirectTerminal,
  modulePlenums,
  plenumConnectionSide,
  trapezoidalPlenumBodyFor,
} from "@/domain/ducted/attached-plenums";
import { linearRunMembers } from "@/domain/air-terminals/linear-run";
import { releaseFlexibleRoutes } from "@/domain/ducted/manual-routes";
import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import { usesTrapezoidalPlenumBody } from "@/domain/air-terminals/trapezoidal-plenum";
import {
  cataloguePlenumFitIssue,
  terminalPlenumConnections,
} from "@/domain/air-terminals/commercial-bom";
import { placedPlenumGeometry } from "@/domain/ducted/placement";
import { calculatePlenum } from "@/domain/ducted/plenum";
import {
  defaultPlenumMaterial,
  plenumMaterial,
} from "@/domain/ducted/plenum-material";

export function PlenumProperties({
  project,
  id,
}: {
  project: Project;
  id: string;
}) {
  const plenum = project.plenums.find((p) => p.id === id)!;
  const commit = useProjectStore((state) => state.commit);
  const [configuring, setConfiguring] = useState<string | null>(null);
  const codes = deviceCodes(project);
  const terminal = project.airTerminals.find(
    (t) => t.id === plenum.attachmentId,
  );
  const directTerminal = plenum.directTerminalId
    ? project.airTerminals.find((t) => t.id === plenum.directTerminalId)
    : undefined;
  // Bocchette col flessibile su questo corpo: il loro simbolo in pianta può
  // finire sotto il plenum, quindi restano raggiungibili da qui.
  const connectedTerminals = project.airTerminals.filter(
    (item) => item.plenumId === plenum.id,
  );
  // Punto composto: la direzione degli stacchi è del corpo intero, non del
  // singolo modulo toccato. Vale per i plenums di tutti i suoi moduli.
  const modulePlenumIds = new Set(
    modulePlenums(project, plenum).map((item) => item.id),
  );
  // Senza la stanza di riferimento la preferenza non ha un poligono su cui
  // vincolare il percorso: la casella resta, il calcolo la ignora.
  const plenumRoomKnown =
    !!plenum.roomId && project.rooms.some((room) => room.id === plenum.roomId);
  const floorRooms = project.rooms.filter(
    (room) => room.floorId === plenum.floorId,
  );
  const selectedRouteRooms = new Set(plenum.routeRoomIds ?? []);
  const routePicking = useProjectStore(
    (state) => state.routePickPlenumId === id,
  );
  const setRoutePick = useProjectStore((state) => state.setRoutePickPlenumId);
  // Uscendo dalla scheda la scelta in pianta finisce: il clic su una stanza non
  // deve restare armato su un altro elemento.
  useEffect(
    () => () => {
      if (useProjectStore.getState().routePickPlenumId === id)
        useProjectStore.getState().setRoutePickPlenumId(null);
    },
    [id],
  );
  useEffect(() => {
    if (!routePicking) return;
    const end = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRoutePick(null);
    };
    window.addEventListener("keydown", end);
    return () => window.removeEventListener("keydown", end);
  }, [routePicking, setRoutePick]);
  const machineAttached =
    !!plenum.attachmentId &&
    project.hvacSystems.some((s) =>
      s.indoorUnits.some((u) => u.id === plenum.attachmentId),
    );
  // Bocchette che possono entrare direttamente nel corpo del plenum: stesso
  // impianto, piano, stanza e lato, libere da un altro plenum.
  const directEligible = machineAttached
    ? project.airTerminals.filter(
        (item) =>
          item.systemId === plenum.systemId &&
          item.floorId === plenum.floorId &&
          item.roomId === plenum.roomId &&
          item.use === plenum.use &&
          (item.id === plenum.directTerminalId ||
            (!item.locked &&
              (item.plenumId === plenum.id || !item.plenumId) &&
              linearRunMembers(project, item).length === 1 &&
              !project.plenums.some(
                (other) =>
                  other.attachmentId === item.id ||
                  other.directTerminalId === item.id,
              ))),
      )
    : [];
  // Lo stacco è un dato del corpo: se manca, si parte dalla scheda di catalogo.
  // I valori storici senza geometria propria ricadono sul lato posteriore.
  const machineGeometry = terminal
    ? null
    : placedPlenumGeometry(project, plenum);
  const machinePorts = machineGeometry?.ports ?? [];
  // Un terminale può avere più stacchi (es. diffusore lineare): l'ordine si
  // sceglie per terminale, non per singolo collare. Il calcolo include anche
  // gli stacchi non ancora verificati, così l'ordine resta modificabile.
  const orderedPortTerminals = useMemo(() => {
    if (!machineAttached || !plenum.systemId) return [];
    const branches = calculatePlenum(
      project,
      plenum.systemId,
      plenum.use,
    ).branches;
    return [
      ...new Set(
        branches
          .map((branch) => branch.terminalIds[0])
          .filter((value): value is string => !!value),
      ),
    ];
  }, [machineAttached, plenum.systemId, plenum.use, project]);
  // Sotto le quote del corpo: quanti stacchi, di che diametro e con che portata.
  // È ciò che serve per ordinare il plenum, senza aprire il riepilogo impianto.
  const bodySummary = useMemo(() => {
    if (machineAttached && plenum.systemId) {
      const result = calculatePlenum(project, plenum.systemId, plenum.use);
      if (!result.branches.length) return null;
      const diameters = result.groupedDiameters
        .map((group) => `${group.quantity}× Ø ${group.diameterMm} mm`)
        .join(" · ");
      const airflow =
        plenum.use === "supply"
          ? result.supplyAirflowM3h
          : result.returnAirflowM3h;
      return `${result.branches.length} ${result.branches.length === 1 ? "stacco" : "stacchi"} · ${diameters || "diametri da verificare"} · portata ${formatNumber(airflow, 1)} m³/h`;
    }
    return plenum.portCount && plenum.portDiameterMm
      ? `${plenum.portCount} ${plenum.portCount === 1 ? "stacco" : "stacchi"} · Ø ${plenum.portDiameterMm} mm`
      : null;
  }, [
    machineAttached,
    plenum.systemId,
    plenum.use,
    plenum.portCount,
    plenum.portDiameterMm,
    project,
  ]);
  const movePort = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= orderedPortTerminals.length) return;
    const next = [...orderedPortTerminals];
    [next[index], next[target]] = [next[target], next[index]];
    commit((p) => ({
      ...p,
      plenums: p.plenums.map((item) =>
        item.id === id
          ? { ...item, portOrder: next, portOrderManual: true }
          : item,
      ),
    }));
  };
  const portCount = Math.max(1, plenum.portCount ?? 1, machinePorts.length);
  // Uno stacco solo, per tutti: il lato è unico per il corpo.
  const sideOf = (index: number): PlenumPortSide => {
    if (machinePorts.length) {
      const chosen =
        plenum.connectionPosition ?? plenum.connectionPositions?.[index];
      return chosen === "front" || chosen === "left" || chosen === "right"
        ? chosen
        : (machinePorts[0]?.face ?? "front");
    }
    const side = plenumConnectionSide(project, plenum, index);
    return side === "top" ? "upper" : side === "bottom" ? "lower" : side;
  };
  const staccoSide = sideOf(0);
  const machineFaces = machinePorts.length > 0;
  // Faccia lunga opposta: stessi stacchi sulla stessa linea d'asse.
  const mirrorSide = (side: PlenumPortSide): PlenumPortSide =>
    side === "rear" || side === "lateral"
      ? "front"
      : side === "front"
        ? "rear"
        : side === "left"
          ? "right"
          : side === "right"
            ? "left"
            : side;
  // Ogni famiglia Ecoclima pubblica solo alcune facce per i suoi plenum:
  // EDLS solo laterale, EBLS superiore o laterale. Il selettore e il salvataggio
  // devono rispettare questo vincolo, non offrire tutte le facce.
  const publishedSides: string[] = terminal
    ? terminalPlenumConnections(terminal.family).map((item) => item.position)
    : [];
  const sideAlias = (side: string) =>
    side === "left" || side === "right"
      ? "lateral"
      : side === "top"
        ? "upper"
        : side === "bottom"
          ? "lower"
          : side;
  // Anteprima dello schema mentre si cambiano le direzioni, prima di applicare.
  const [draft, setDraft] = useState<{
    id: string;
    sides: PlenumPortSide[];
    mirrored: boolean;
  }>();
  const selectedSide = sideAlias(staccoSide);
  // La casella serve solo se lo stacco esce da una faccia lunga.
  const draftSide = draft?.id === id ? draft.sides[0] : staccoSide;
  const draftAlias = sideAlias(draftSide);
  const longFace =
    draftAlias === "lateral" ||
    draftSide === "rear" ||
    draftSide === "front" ||
    draftSide === "left" ||
    draftSide === "right";
  const publishedValue =
    publishedSides.find((side) => side === selectedSide) ?? publishedSides[0];
  // Il trapezio non ha una faccia lunga opposta praticabile: lo specchio
  // salvato da una versione precedente non si mostra né si riapplica.
  const trapezoidalBody = usesTrapezoidalPlenumBody(plenum, terminal);
  const mirrorApplied = !trapezoidalBody && plenum.connectionMirrored === true;
  const connectionPositions = Array.from({ length: portCount }, () =>
    mirrorApplied ? mirrorSide(staccoSide) : staccoSide,
  ) as PlenumPortSide[];
  // Lato rivolto alla macchina: vettore plenum→macchina nel riferimento del plenum.
  const machine = project.hvacSystems
    .find((s) => s.id === plenum.systemId)
    ?.indoorUnits.at(0);
  const machineSide = (() => {
    if (!machine) return undefined;
    const vx = machine.position.x - plenum.position.x;
    const vy = machine.position.y - plenum.position.y;
    const right =
      vx * Math.cos(plenum.rotation) + vy * Math.sin(plenum.rotation);
    const front =
      -vx * Math.sin(plenum.rotation) + vy * Math.cos(plenum.rotation);
    if (Math.hypot(right, front) < 0.05) return undefined;
    if (Math.abs(front) >= Math.abs(right)) return front > 0 ? "front" : "rear";
    return right > 0 ? "right" : "left";
  })();
  const checkedMirror = draft?.id === id ? draft.mirrored : mirrorApplied;
  const sketchSides = (
    draft?.id === id ? draft.sides : connectionPositions
  ).map((side) => (checkedMirror ? mirrorSide(side) : side));
  // Accoppiamento diffusore/plenum: la scheda 3F-FB pubblica un collo più
  // stretto della faccia. Il dato resta quello del produttore, ma l'operatore
  // deve vederlo prima di ordinare.
  const fitIssue = terminal ? cataloguePlenumFitIssue(terminal) : null;
  return (
    <div className="corpo-proprieta plenum-scheda">
      <div className="testata-elemento">
        <div className="testo-elemento">
          <div className="riga-nome">
            <h3>
              Plenum {plenum.use === "return" ? "di ripresa" : "di mandata"}
            </h3>
            <span className="targhetta">
              {codes.get(plenum.id) ?? "PL"}
              {plenum.model ? ` · ${plenum.model}` : ""}
            </span>
          </div>
          <p>
            {directTerminal
              ? `Bocchetta ${codes.get(directTerminal.id) ?? "elemento"} applicata direttamente al corpo: nessun flessibile. La bocchetta segue il plenum quando lo sposti o lo ruoti.`
              : terminal
                ? `Collegato alla bocchetta ${codes.get(terminal.id) ?? "elemento"}. Agganciato: segue la bocchetta quando la sposti o la ruoti.`
                : machineAttached
                  ? `Collegato alla macchina ${codes.get(plenum.attachmentId!) ?? "elemento"}. Elemento autonomo: spostalo e ruotalo in pianta o in 3D.`
                  : "Plenum libero: usa Collega e seleziona una bocchetta o una macchina."}
          </p>
          <p className="nota">
            Modificare quote o facce degli stacchi dichiara un plenum su misura.
            Una connessione diversa dalla fonte OEM richiede una quotazione
            separata.
          </p>
          {fitIssue && (
            <p className="nota" role="status">
              {fitIssue}
            </p>
          )}
          {(terminal || directTerminal || connectedTerminals.length > 0) && (
            <div className="azioni-scheda">
              {terminal && (
                <button
                  type="button"
                  className="bottone chiara"
                  onClick={() =>
                    useProjectStore
                      .getState()
                      .select({ kind: "device", id: terminal.id })
                  }
                >
                  Apri la bocchetta {codes.get(terminal.id) ?? ""}
                </button>
              )}
              {connectedTerminals
                .filter(
                  (item) =>
                    item.id !== terminal?.id && item.id !== directTerminal?.id,
                )
                .map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="bottone chiara"
                    onClick={() =>
                      useProjectStore
                        .getState()
                        .select({ kind: "device", id: item.id })
                    }
                  >
                    Apri la bocchetta {codes.get(item.id) ?? ""}
                  </button>
                ))}
              {directTerminal && (
                <button
                  type="button"
                  className="bottone chiara"
                  onClick={() =>
                    useProjectStore
                      .getState()
                      .select({ kind: "device", id: directTerminal.id })
                  }
                >
                  Apri la bocchetta {codes.get(directTerminal.id) ?? ""}
                </button>
              )}
            </div>
          )}
        </div>
        <div className="anteprima-schema">
          <PlenumSketch
            positions={sketchSides}
            size={{ widthMm: plenum.widthMm, depthMm: plenum.depthMm }}
            heightMm={plenum.heightMm}
            machineSide={machineSide}
          />
          <p className="quota-schema">
            {plenum.widthMm} × {plenum.depthMm} mm
            {plenum.heightMm ? ` · h ${plenum.heightMm} mm` : ""}
          </p>
          {bodySummary && <p className="quota-schema">{bodySummary}</p>}
          {plenum.shape !== "trapezoidal" && (
            <button
              type="button"
              className="bottone"
              disabled={plenum.locked}
              onClick={() => setConfiguring(id)}
            >
              Configura graficamente
            </button>
          )}
          {configuring === id && (
            <PlenumConfigurator
              project={project}
              plenum={plenum}
              onClose={() => setConfiguring(null)}
            />
          )}
        </div>
      </div>
      {machineAttached && (
        <section className="gruppo-campi">
          <h4>Bocchetta diretta</h4>
          <label className="campo campo-largo">
            <span>Bocchetta applicata al corpo (senza flessibile)</span>
            <select
              value={plenum.directTerminalId ?? ""}
              disabled={plenum.locked}
              onChange={(event) => {
                const value = event.currentTarget.value;
                const state = useProjectStore.getState();
                state.beginBusy(
                  value ? "Bocchetta sul plenum…" : "Distacco bocchetta…",
                );
                try {
                  commit((p) =>
                    value
                      ? attachDirectTerminal(p, id, value)
                      : detachDirectTerminal(p, id),
                  );
                } finally {
                  state.endBusy();
                }
              }}
            >
              <option value="">Nessuna · flessibile</option>
              {directEligible.map((item) => (
                <option key={item.id} value={item.id}>
                  {codes.get(item.id)} · {item.family}
                </option>
              ))}
            </select>
            <small>
              La bocchetta si monta sul corpo del plenum: nessun flessibile e
              nessun tratto di canale. Si sposta e ruota con il plenum, che
              resta agganciato alla macchina.
            </small>
          </label>
          {plenum.directTerminalId && !directEligible.length && (
            <p className="nota" role="status">
              La bocchetta collegata non è più disponibile.
            </p>
          )}
        </section>
      )}
      {machineAttached && orderedPortTerminals.length > 1 && (
        <section className="gruppo-campi">
          <h4>Ordine degli stacchi</h4>
          <p className="nota">
            L&apos;ordine decide da quale stacco parte ogni flessibile. Sposta
            uno stacco per evitare che i tubi si incrocino.
          </p>
          <ol className="elenco-stacchi">
            {orderedPortTerminals.map((terminalId, index) => {
              const terminal = project.airTerminals.find(
                (item) => item.id === terminalId,
              );
              return (
                <li key={terminalId}>
                  <span>
                    <strong>{index + 1}</strong> ·{" "}
                    {codes.get(terminalId) ?? terminal?.family ?? "Stacco"}
                  </span>
                  <button
                    type="button"
                    className="bottone piccolo tenue"
                    aria-label={`Sposta stacco ${index + 1} su`}
                    disabled={plenum.locked || index === 0}
                    onClick={() => movePort(index, -1)}
                  >
                    <ArrowUp size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="bottone piccolo tenue"
                    aria-label={`Sposta stacco ${index + 1} giù`}
                    disabled={
                      plenum.locked || index === orderedPortTerminals.length - 1
                    }
                    onClick={() => movePort(index, 1)}
                  >
                    <ArrowDown size={14} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}
      <form
        id="plenum-form"
        key={JSON.stringify(plenum)}
        onChange={(event) => {
          const data = new FormData(event.currentTarget);
          const count = Math.max(1, Number(data.get("ports")) || 1);
          const side = (data.get("port-position") ??
            staccoSide ??
            "rear") as PlenumPortSide;
          setDraft({
            id,
            sides: Array.from({ length: Math.min(count, 24) }, () => side),
            mirrored: data.get("mirror") !== null,
          });
        }}
        onSubmit={async (e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const nextUse = terminal
            ? plenum.use
            : (String(data.get("use") ?? plenum.use) as "supply" | "return");
          if (!terminal && nextUse !== plenum.use) {
            const system = project.hvacSystems.find(
              (item) => item.id === plenum.systemId,
            );
            const conflict = project.plenums.some(
              (item) =>
                item.id !== id &&
                item.systemId === plenum.systemId &&
                item.use === nextUse &&
                (item.attachmentId === undefined ||
                  item.attachmentId === null ||
                  system?.indoorUnits.some(
                    (unit) => unit.id === item.attachmentId,
                  )),
            );
            if (conflict) {
              useProjectStore
                .getState()
                .setError(
                  `La macchina ha già il plenum di ${nextUse === "supply" ? "mandata" : "ripresa"}: massimo due plenums per macchina.`,
                );
              return;
            }
          }
          const nextPortCount = Math.max(1, numberFromForm(data.get("ports")));
          // Un lato per tutto il corpo: gli stacchi escono dalla stessa faccia.
          const rawSide = String(
            data.get("port-position") ?? staccoSide ?? "rear",
          );
          const side = (
            publishedSides.length ? sideAlias(rawSide) : rawSide
          ) as
            | "lateral"
            | "upper"
            | "lower"
            | "rear"
            | "front"
            | "left"
            | "right"
            | "custom";
          if (publishedSides.length && !publishedSides.includes(side)) {
            useProjectStore
              .getState()
              .setError(
                `La famiglia ${terminal?.family ?? ""} ammette solo gli stacchi ${publishedSides.join(" o ")}.`,
              );
            return;
          }
          const positions = Array.from({ length: nextPortCount }, () => side);
          // Lo specchio non è un dato di catalogo: senza la casella il campo
          // resta assente, così un progetto vecchio non cambia.
          const connectionMirrored = machineFaces
            ? plenum.connectionMirrored
            : data.get("mirror") !== null || undefined;
          // La forma è del corpo composto: trapezoidale o rettangolare vale per
          // tutti i moduli della stessa linea, come gli stacchi.
          const nextShape = String(data.get("shape")) as
            "rectangular" | "trapezoidal";
          // Il trapezio ha le misure del disegno (149 × 240, ruotate a parete):
          // scegliendo la forma il corpo le prende, invece di restare la scatola
          // su misura che il 3D non riconosce.
          const trapezoidalBody =
            nextShape === "trapezoidal" && terminal
              ? trapezoidalPlenumBodyFor(
                  terminal,
                  airTerminalFaceWidthMm(terminal),
                )
              : null;
          // Il punto composto è un solo corpo: se un modulo è bloccato non si
          // cambia la direzione a metà gruppo.
          if (
            modulePlenums(project, plenum).some(
              (item) => item.id !== id && item.locked,
            )
          ) {
            useProjectStore
              .getState()
              .setError(
                "Sblocca i plenums del punto prima di cambiare gli stacchi.",
              );
            return;
          }
          // Il commit è sincrono e su progetti grandi blocca il frame: prima si
          // lascia dipingere l'indicatore, poi si applica.
          useProjectStore.getState().beginBusy("Aggiornamento stacchi…");
          try {
            await new Promise((resolve) =>
              requestAnimationFrame(() => setTimeout(resolve, 0)),
            );
            commit((p) =>
              releaseFlexibleRoutes(
                {
                  ...p,
                  plenums: p.plenums.map((pl) =>
                    pl.id === id
                      ? {
                          ...pl,
                          use: nextUse,
                          model: String(data.get("model")),
                          widthMm:
                            trapezoidalBody?.widthMm ??
                            numberFromForm(data.get("width")),
                          heightMm:
                            trapezoidalBody?.heightMm ??
                            numberFromForm(data.get("height")),
                          depthMm:
                            trapezoidalBody?.depthMm ??
                            numberFromForm(data.get("depth")),
                          portCount: nextPortCount,
                          portDiameterMm: numberFromForm(data.get("diameter")),
                          material: data.get("material") as
                            "insulated" | "galvanized",
                          shape: nextShape,
                          connectionNote: String(
                            data.get("connection-note") ??
                              pl.connectionNote ??
                              "",
                          ),
                          connectionPosition: positions[0],
                          connectionPositions: positions,
                          connectionMirrored,
                          preferSameRoom: undefined,
                          status: "manual",
                          // Quote scritte dall'operatore: non sono più quelle di catalogo.
                          catalogueBody: false,
                        }
                      : modulePlenumIds.has(pl.id)
                        ? {
                            ...pl,
                            shape: nextShape,
                            ...(trapezoidalBody
                              ? {
                                  heightMm: trapezoidalBody.heightMm,
                                  depthMm: trapezoidalBody.depthMm,
                                }
                              : {}),
                            connectionPosition: side,
                            connectionPositions: Array.from(
                              { length: Math.max(1, pl.portCount ?? 1) },
                              () => side,
                            ),
                            connectionMirrored,
                            preferSameRoom: undefined,
                            status: "manual",
                          }
                        : pl,
                  ),
                },
                plenum.systemId,
              ),
            );
          } finally {
            useProjectStore.getState().endBusy();
          }
        }}
      >
        <fieldset disabled={plenum.locked}>
          {(() => {
            // Un solo lato per tutto il corpo: gli stacchi escono dalla stessa faccia.
            return (
              <section className="gruppo-campi">
                <h4>Stacchi</h4>
                <label className="campo campo-largo">
                  <span>Direzione stacchi</span>
                  <select
                    name="port-position"
                    defaultValue={
                      machineFaces
                        ? staccoSide
                        : (publishedValue ?? selectedSide)
                    }
                  >
                    {machineFaces ? (
                      <>
                        <option value="front">
                          Davanti · verso le bocchette
                        </option>
                        <option value="left">Sinistra</option>
                        <option value="right">Destra</option>
                      </>
                    ) : publishedSides.length ? (
                      publishedSides.map((side) => (
                        <option key={side} value={side}>
                          {side === "upper"
                            ? "Sopra · verso l’alto"
                            : side === "lateral"
                              ? "Laterale · lato lungo"
                              : side === "lower"
                                ? "Sotto · verso il basso"
                                : side}
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="rear">Dietro · orizzontali</option>
                        <option value="front">Davanti</option>
                        <option value="upper">Sopra · verso l’alto</option>
                        <option value="lower">Sotto · verso il basso</option>
                        <option value="left">Sinistra</option>
                        <option value="right">Destra</option>
                      </>
                    )}
                  </select>
                  <small>
                    Tutti gli stacchi escono dallo stesso lato del corpo. È un
                    dato del plenum, non della bocchetta: non modifica le quote
                    dichiarate.
                  </small>
                </label>
                {!machineFaces && longFace && !trapezoidalBody && (
                  <label className="campo campo-largo">
                    <span>
                      <input
                        name="mirror"
                        type="checkbox"
                        defaultChecked={plenum.connectionMirrored === true}
                      />{" "}
                      Specchia 180° — stacchi sulla faccia opposta
                    </span>
                    <small>
                      Stessa linea d&apos;asse, corpo girato: la bocchetta resta
                      dove è e le quote non cambiano.
                    </small>
                  </label>
                )}
                <label className="campo">
                  <span>Numero stacchi</span>
                  <input
                    name="ports"
                    type="number"
                    min="1"
                    max="24"
                    step="1"
                    defaultValue={portCount}
                    required
                  />
                </label>
                <label className="campo">
                  <span>Diametro stacchi (mm)</span>
                  <input
                    name="diameter"
                    type="number"
                    min="1"
                    max="2000"
                    step="1"
                    defaultValue={plenum.portDiameterMm ?? 160}
                    required
                  />
                </label>
                {!machineFaces && (
                  <label className="campo campo-largo">
                    <span>Nota stacchi</span>
                    <textarea
                      name="connection-note"
                      rows={2}
                      maxLength={200}
                      defaultValue={plenum.connectionNote ?? ""}
                    />
                  </label>
                )}
              </section>
            );
          })()}
          <section className="gruppo-campi">
            <h4>Corpo</h4>
            <label className="campo campo-largo">
              <span>Modello</span>
              <input name="model" maxLength={100} defaultValue={plenum.model} />
            </label>
            {(
              [
                [
                  "width",
                  "Larghezza (mm)",
                  plenum.widthMm,
                  machineAttached && !plenum.directTerminalId,
                ],
                [
                  "height",
                  "Altezza (mm)",
                  plenum.heightMm,
                  machineAttached && !plenum.directTerminalId,
                ],
                ["depth", "Profondità (mm)", plenum.depthMm, false],
              ] as const
            ).map(([name, label, value, readOnly]) => (
              <label className="campo" key={name}>
                <span>{label}</span>
                <input
                  name={name}
                  type="number"
                  min="1"
                  max="10000"
                  step="1"
                  defaultValue={value}
                  readOnly={readOnly}
                  required
                />
              </label>
            ))}
            <label className="campo">
              <span>Forma</span>
              <select name="shape" defaultValue={plenum.shape ?? "rectangular"}>
                <option value="rectangular">Rettangolare</option>
                <option value="trapezoidal">Trapezoidale</option>
              </select>
            </label>
            {!terminal && !plenum.directTerminalId && (
              <label className="campo campo-largo">
                <span>Lato impianto</span>
                <select
                  name="use"
                  defaultValue={plenum.use}
                  onChange={(event) => {
                    // Il materiale segue il lato: la ripresa nasce zincata, la mandata isolata.
                    const material =
                      event.currentTarget.form?.elements.namedItem("material");
                    if (material instanceof HTMLSelectElement)
                      material.value = defaultPlenumMaterial(
                        event.target.value === "return" ? "return" : "supply",
                      );
                  }}
                >
                  <option value="supply">Mandata</option>
                  <option value="return">Ripresa</option>
                </select>
                <small>
                  Massimo due plenums per macchina: mandata e, se serve,
                  ripresa. Il secondo collegamento prende il lato libero.
                </small>
              </label>
            )}
            <label className="campo campo-largo">
              <span>Materiale</span>
              <select name="material" defaultValue={plenumMaterial(plenum)}>
                <option value="insulated">Isolato</option>
                <option value="galvanized">Lamiera zincata</option>
              </select>
              <small>
                Di serie: lamiera zincata per la ripresa, isolato per la
                mandata. Il materiale cambia l&apos;articolo: il plenum isolato
                (famiglia EPI, con isolamento) e quello in lamiera zincata
                (famiglia EPZ) sono due codici di listino distinti, con prezzo
                diverso. La quotazione segue il materiale scelto.
              </small>
            </label>
          </section>
          <section className="gruppo-campi">
            <h4>Percorso</h4>
            <p className="nota">
              Il flessibile passa solo nelle stanze scelte qui in pianta. La
              stanza del plenum e quella della bocchetta sono sempre incluse.
            </p>
            <button
              type="button"
              className="bottone chiara"
              aria-pressed={!!plenum.fanRouting}
              onClick={() =>
                commit((p) => ({
                  ...p,
                  plenums: p.plenums.map((item) =>
                    modulePlenumIds.has(item.id)
                      ? { ...item, fanRouting: !plenum.fanRouting || undefined }
                      : item,
                  ),
                }))
              }
            >
              {plenum.fanRouting ? "Ventaglio attivo" : "Percorso a ventaglio"}
            </button>
            <button
              type="button"
              className="bottone chiara"
              aria-pressed={!!plenum.fewestHoles}
              onClick={() =>
                commit((p) => ({
                  ...p,
                  plenums: p.plenums.map((item) =>
                    modulePlenumIds.has(item.id)
                      ? { ...item, fewestHoles: !plenum.fewestHoles || undefined }
                      : item,
                  ),
                }))
              }
            >
              {plenum.fewestHoles ? "Meno fori: attivo" : "Meno fori nei muri"}
            </button>
            <p className="nota">
              Con «meno fori» i flessibili passano per la catena di stanze che
              attraversa meno muri, anche se il giro è più lungo.
            </p>
            <p className="nota">
              Con il ventaglio i flessibili escono dritti dal proprio stacco e
              si aprono distanziati: il ramo più esterno prende la corsia più
              larga, quelli interni si scostano man mano.
            </p>
            {plenumRoomKnown ? (
              <button
                type="button"
                className="bottone chiara"
                aria-pressed={routePicking}
                onClick={() => {
                  if (routePicking) {
                    setRoutePick(null);
                    return;
                  }
                  // La stanza si sceglie col puntatore: uno strumento di
                  // disegno attivo renderebbe la pianta sorda.
                  useProjectStore.getState().setTool("select");
                  setRoutePick(id);
                }}
              >
                {routePicking ? "Fine selezione" : "Scegli le stanze in pianta"}
              </button>
            ) : (
              <p className="nota" role="status">
                La stanza del plenum non è riconosciuta: la selezione non si
                applica.
              </p>
            )}
            {routePicking && (
              <p className="nota" role="status">
                Clicca una stanza sulla planimetria per includerla o escluderla.
                Esc termina.
              </p>
            )}
            {selectedRouteRooms.size > 0 && (
              <>
                <p className="nota">
                  Stanze scelte:{" "}
                  {floorRooms
                    .filter((room) => selectedRouteRooms.has(room.id))
                    .map((room) => room.name || "Stanza")
                    .join(", ") || "nessuna"}
                  .
                </p>
                <button
                  type="button"
                  className="bottone chiara"
                  onClick={() => {
                    setRoutePick(null);
                    commit((p) => ({
                      ...p,
                      plenums: p.plenums.map((item) =>
                        modulePlenumIds.has(item.id)
                          ? {
                              ...item,
                              routeRoomIds: undefined,
                              preferSameRoom: undefined,
                            }
                          : item,
                      ),
                    }));
                  }}
                >
                  Torna al percorso automatico
                </button>
              </>
            )}
          </section>
        </fieldset>
      </form>
      <button
        className="bottone chiara azione-principale"
        type="submit"
        form="plenum-form"
        disabled={plenum.locked}
      >
        Applica plenum
      </button>
      <button
        className="bottone pericolo"
        disabled={plenum.locked}
        onClick={() =>
          commit((p) => removeSelection(p, [{ kind: "device", id }]))
        }
      >
        Elimina plenum
      </button>
    </div>
  );
}
