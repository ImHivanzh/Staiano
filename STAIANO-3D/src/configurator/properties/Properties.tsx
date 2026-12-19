"use client";
import { rotateDevice90 } from "@/domain/geometry/rotate-device";
import { useProjectStore } from "@/stores/project-store";
import { useShallow } from "zustand/react/shallow";
import type { Project, Room, Selection } from "@/schemas/project";
import {
  addAdjacentRoom,
  mergeRooms,
  recomputeProject,
  resizeRectangularRoom,
  resizeWallRunInternal,
  updateRoom,
} from "@/domain/project";
import { bounds, distance } from "@/domain/geometry/primitives";
import { calculateBetaRoomLoad } from "@/domain/thermal/beta";
import { formatNumber, numberFromForm } from "@/utils/format";
import { useState } from "react";
import { DeviceProperties } from "./DeviceProperties";
import { ComponentColorField } from "./ComponentColorField";
import { withElementLocked } from "./elementLock";
import { WallOpenings } from "./WallOpenings";
import { DrywallProperties } from "./DrywallProperties";
import { followWallTransforms } from "@/domain/geometry/follow-walls";
import { setWallsThickness } from "@/domain/geometry/wall-thickness";
import {
  CursorClick,
  GearSix,
  Ruler,
  Info,
  PlusSquare,
  Scissors,
} from "@phosphor-icons/react";
import "./inspector.css";
import { LengthInput } from "../LengthInput";
import { FullscreenDialog } from "../FullscreenDialog";
import { RadiantFloorPanel } from "../systems/RadiantFloorPanel";
import { CeilingDesign, CeilingToggle } from "./CeilingDesign";
import { RoomConditioning } from "./RoomConditioning";
import { RoomLighting } from "./RoomLighting";
import { roomRectSides } from "@/domain/geometry/dimensions";
import { wallRun, wallRunMeasuredLength } from "@/domain/geometry/wall-runs";
import {
  setWallEndpoints,
  splitWall,
  mergeWallSegments,
} from "@/domain/geometry/wall-commands";

export function selectionWithProperties(
  project: Project,
  selection: Selection[],
) {
  const devices = [
    ...project.radiators,
    ...(project.fanCoils ?? []),
    ...(project.wallControls ?? []),
    ...(project.hydronicSystems?.map((system) => system.outdoorUnit) ?? []),
    ...project.hvacSystems.flatMap((system) =>
      system.outdoorUnit ? [system.outdoorUnit] : [],
    ),
    ...project.airTerminals,
    ...project.plenums,
    ...(project.ducts ?? []),
    ...(project.pillars ?? []),
    ...project.hvacSystems.flatMap((system) => system.indoorUnits),
  ];
  return selection.filter((item) =>
    (item.kind === "room"
      ? project.rooms
      : item.kind === "wall"
        ? project.walls
        : devices
    ).some((object) => object.id === item.id),
  );
}

function WallTypeField({ type: initialType }: { type: "INTERNO" | "ESTERNO" }) {
  const [type, setType] = useState(initialType);
  return (
    <div className="campo">
      <span>Tipo di muro</span>
      <div className="scelta-tipo-muro" role="group" aria-label="Tipo muro">
        {(["INTERNO", "ESTERNO"] as const).map((option) => (
          <button
            key={option}
            type="button"
            className="bottone"
            aria-pressed={type === option}
            onClick={() => setType(option)}
          >
            {option === "INTERNO" ? "Interno" : "Esterno"}
          </button>
        ))}
      </div>
      <input type="hidden" name="type" value={type} />
    </div>
  );
}

/**
 * Entry pavimento radiante dall'inspector di stanza (fuori dal flusso
 * posizionale equipmentDraft/onPlace): il pannello è montato solo a dialog
 * aperto, così a ogni apertura si reinizializza dalla riga salvata.
 */
function RadiantFloorEntry({
  project,
  room,
}: {
  project: Project;
  room: Room;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="bottone" onClick={() => setOpen(true)}>
        Pavimento radiante
      </button>
      <FullscreenDialog
        open={open}
        title={`Pavimento radiante — ${room.name || "Stanza"}`}
        onClose={() => setOpen(false)}
      >
        {open && (
          <RadiantFloorPanel
            project={project}
            room={room}
            onClose={() => setOpen(false)}
          />
        )}
      </FullscreenDialog>
    </>
  );
}

export function Properties() {
  const {
    project: p,
    selection: selected,
    commit,
    commitRoutes,
    setError,
  } = useProjectStore(
    useShallow((state) => ({
      project: state.project,
      selection: state.selection,
      commit: state.commit,
      commitRoutes: state.commitRoutes,
      setError: state.setError,
    })),
  );
  if (!p) return null;
  const selection = selectionWithProperties(p, selected);
  if (!selection.length) return null;
  const rooms = selection
    .filter((s) => s.kind === "room")
    .map((s) => p.rooms.find((r) => r.id === s.id))
    .filter((r) => !!r);
  const walls = selection
    .filter((s) => s.kind === "wall")
    .map((s) => p.walls.find((w) => w.id === s.id))
    .filter((w) => !!w);
  const r = rooms[0],
    w = walls[0];
  const wallChain = w ? wallRun(p, w.id) : null;
  const wallInternal = w ? wallRunMeasuredLength(p, w.id, "internal") : 0;
  const deviceId = selection.find((s) => s.kind === "device")?.id;
  const selectedObject = [
    ...p.walls,
    ...p.radiators,
    ...(p.fanCoils ?? []),
    ...(p.wallControls ?? []),
    ...(p.hydronicSystems?.map((s) => s.outdoorUnit) ?? []),
    ...p.hvacSystems.flatMap((s) => (s.outdoorUnit ? [s.outdoorUnit] : [])),
    ...p.airTerminals,
    ...p.plenums,
    ...(p.pillars ?? []),
    ...p.hvacSystems.flatMap((s) => s.indoorUnits),
  ].find((o) => o.id === (deviceId ?? w?.id));
  return (
    <aside className="proprieta">
      <div className="titolo-pannello">
        <h2>
          {selection.length > 1
            ? `${selection.length} elementi selezionati`
            : r
              ? r.name || "Stanza senza nome"
              : w
                ? "Parete"
                : deviceId
                  ? "Apparecchio"
                  : "Seleziona un elemento"}
        </h2>
        <p className="tipo-selezione">
          {r
            ? "Stanza selezionata"
            : w
              ? walls.length > 1
                ? `${walls.length} pareti · modifica tutte`
                : `${w.type === "ESTERNO" ? "Esterno" : "Interno"} · ${formatNumber(w.thickness * 1000, 0)} mm`
              : deviceId
                ? "Apparecchio selezionato"
                : "Il tuo progetto"}
        </p>
      </div>
      <div className="azioni-elemento">
        {deviceId && !p.ducts?.some((duct) => duct.id === deviceId) && (
          <button
            className="bottone piccolo"
            onClick={() => commitRoutes((p) => rotateDevice90(p, deviceId))}
          >
            Ruota 90°
          </button>
        )}
        {selectedObject && (
          <label className="campo">
            <span>
              <input
                type="checkbox"
                checked={selectedObject.locked}
                onChange={(e) => {
                  const locked = e.target.checked;
                  commit((p) => withElementLocked(p, selectedObject.id, locked));
                }}
              />{" "}
              Blocca elemento
            </span>
          </label>
        )}
      </div>
      {deviceId && (
        <ComponentColorField
          id={deviceId}
          locked={selectedObject?.locked || p.ducts?.find((duct) => duct.id === deviceId)?.locked}
        />
      )}
      {deviceId && <DeviceProperties project={p} id={deviceId} />}
      {!r && !w && !deviceId && (
        <div className="pannello-vuoto guida-inspector">
          <CursorClick size={32} aria-hidden="true" />
          <h3>Parti da una stanza</h3>
          <p className="nota">
            Clicca una stanza nella pianta o nel 3D. Qui trovi solo gli
            strumenti per l’elemento selezionato.
          </p>
          <ol>
            <li>
              <strong>Seleziona</strong>
              <span>Stanza, parete o apparecchio</span>
            </li>
            <li>
              <strong>Configura</strong>
              <span>Scegli l’impianto e vedi il risultato</span>
            </li>
            <li>
              <strong>Esporta</strong>
              <span>Documento finale con viste del progetto</span>
            </li>
          </ol>
        </div>
      )}
      {r && (
        <div
          key={`${r.id}-${r.heightM}-${r.netAreaM2}`}
          className="corpo-proprieta"
        >
          {r.geometryStatus === "unresolved" && (
            <p role="status" className="nota">
              Contorno da richiudere. Superficie, volume e fabbisogno mostrano
              l’ultima geometria chiusa; apparecchi conservati. Correggere i
              muri prima di dimensionare.
            </p>
          )}
          <dl className="dati-stanza">
            <div>
              <dt>Superficie netta</dt>
              <dd data-testid="room-area">
                {formatNumber(r.netAreaM2)} <small>m²</small>
              </dd>
            </div>
            <div>
              <dt>
                {r.ceilingHeightM !== null ? "Altezza finita" : "Altezza"}
              </dt>
              <dd>
                {formatNumber(r.ceilingHeightM ?? r.heightM)} <small>m</small>
              </dd>
            </div>
            <div className="carico">
              <dt>
                {r.conditioningExclusion ? "Non climatizzato" : "Fabbisogno"}
              </dt>
              <dd data-testid="room-load">
                {formatNumber(r.designLoadW / 1000)} <small>kW</small>
              </dd>
            </div>
          </dl>
          <p className="nota nota-fabbisogno">
            Volume utile {formatNumber(r.volumeM3)} m³. Il fabbisogno serve a
            scegliere la potenza dell’impianto.
          </p>
          {r.ceilingHeightM !== null && (
            <p className="nota" data-testid="ceiling-void">
              Vuoto tecnico sopra il controsoffitto: almeno{" "}
              {formatNumber((r.heightM - r.ceilingHeightM) * 100)} cm fino alla
              struttura. Verifica anche ingombri dei plenum, diametri e curve.
            </p>
          )}
          <p className="impianto-attuale">
            <GearSix size={17} aria-hidden="true" />
            {r.conditioningExclusion
              ? "Escluso dalla climatizzazione"
              : r.systemType === "fanCoil"
                ? p.fanCoils?.some((unit) => unit.roomId === r.id) ||
                  !p.hvacSystems.some(
                    (s) => s.type === "ducted" && s.roomIds.includes(r.id),
                  )
                  ? `${p.fanCoils?.filter((unit) => unit.roomId === r.id).length ?? 0} ventilconvettori nella stanza`
                  : "Servita da ventilconvettore canalizzato in un’altra stanza"
                : r.systemType === "none"
                  ? "Impianto da configurare"
                  : r.systemType === "radiator"
                    ? `${p.radiators.filter((d) => d.roomId === r.id).length} radiatori nella stanza`
                    : r.systemType === "floorHeating"
                      ? "Pavimento radiante"
                    : p.hvacSystems.find(
                        (s) =>
                          s.type === r.systemType && s.roomIds.includes(r.id),
                      )?.name ||
                      (r.systemType === "ducted"
                        ? "Impianto canalizzato"
                        : "Climatizzazione split")}
          </p>
          <RadiantFloorEntry project={p} room={r} />
          <details className="azione-inspector">
            <summary>
              <Ruler size={20} aria-hidden="true" />
              <span>
                Modifica stanza<small>Misure e nome</small>
              </span>
            </summary>
            <form
              key={`${r.heightM}-${r.ceilingHeightM}`}
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget),
                  heightM = numberFromForm(data.get("height")),
                  ceilingHeightM = data.get("ceiling")
                    ? numberFromForm(data.get("ceilingHeight"))
                    : null;
                if (ceilingHeightM !== null && ceilingHeightM >= heightM) {
                  setError(
                    "La quota del controsoffitto deve essere inferiore all'altezza della stanza.",
                  );
                  return;
                }
                commit((p) =>
                  updateRoom(p, r.id, {
                    name: String(data.get("name")),
                    heightM,
                    ceilingHeightM,
                  }),
                );
              }}
            >
              <label className="campo">
                <span>Nome stanza</span>
                <input
                  name="name"
                  defaultValue={r.name}
                  maxLength={100}
                  aria-label="Nome stanza"
                />
              </label>
              <LengthInput
                label="Altezza stanza"
                aria-label="Altezza stanza"
                name="height"
                min={0.1}
                max={30}
                step={0.01}
                defaultValue={r.heightM}
                required
              />
              <CeilingToggle
                enabled={r.ceilingHeightM !== null}
                defaultHeightM={
                  r.ceilingHeightM ?? Math.max(0.1, r.heightM - 0.3)
                }
              />
              <button className="bottone chiara" type="submit">
                Applica proprietà
              </button>
            </form>
            <CeilingDesign project={p} room={r} />
            <RoomConditioning
              key={`${r.id}-${r.conditioningExclusion?.reason ?? "active"}`}
              room={r}
            />
            <RoomLighting project={p} room={r} />
            {roomRectSides(r) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  commit((p) =>
                    resizeRectangularRoom(
                      p,
                      r.id,
                      numberFromForm(data.get("width")),
                      numberFromForm(data.get("length")),
                    ),
                  );
                }}
              >
                <h3>Quote nette stanza</h3>
                <p className="nota">Modifica anche i muri collegati.</p>
                <LengthInput
                  label="Larghezza netta"
                  baseUnit="m"
                  name="width"
                  min="0.1"
                  max="100"
                  step="0.01"
                  defaultValue={(
                    bounds(r.polygon).maxX - bounds(r.polygon).minX
                  ).toFixed(3)}
                  required
                />
                <LengthInput
                  label="Lunghezza netta"
                  baseUnit="m"
                  name="length"
                  min="0.1"
                  max="100"
                  step="0.01"
                  defaultValue={(
                    bounds(r.polygon).maxY - bounds(r.polygon).minY
                  ).toFixed(3)}
                  required
                />
                <button className="bottone" type="submit">
                  Aggiorna quote nette
                </button>
              </form>
            )}
            {rooms.length === 2 && (
              <button
                className="bottone"
                onClick={() => {
                  let height: number | undefined;
                  if (rooms[0].heightM !== rooms[1].heightM) {
                    const entered = window.prompt(
                      `Altezze diverse: ${rooms[0].heightM} m e ${rooms[1].heightM} m. Altezza del nuovo ambiente (m):`,
                      String(rooms[0].heightM),
                    );
                    if (entered === null) return;
                    height = numberFromForm(entered);
                  }
                  if (
                    window.confirm(
                      "Eliminare la parete condivisa e unire le due stanze? Operazione annullabile.",
                    )
                  )
                    commit((p) =>
                      mergeRooms(p, rooms[0].id, rooms[1].id, height),
                    );
                }}
              >
                Unisci le due stanze
              </button>
            )}
          </details>
          <details className="azione-inspector dettagli-inspector">
            <summary>
              <Info size={19} aria-hidden="true" />
              <span>
                Dettagli tecnici<small>Volume, perimetro e calcolo</small>
              </span>
            </summary>
            <dl className="dati-secondari">
              <div>
                <dt>Volume netto</dt>
                <dd>{formatNumber(r.volumeM3)} m³</dd>
              </div>
              <div>
                <dt>Perimetro netto</dt>
                <dd>{formatNumber(r.perimeterM)} m</dd>
              </div>
            </dl>
            <p className="formula">
              Volume netto: {formatNumber(r.volumeM3)} m³
              <br />
              {r.conditioningExclusion
                ? `Escluso dalla climatizzazione: ${r.conditioningExclusion.reason}. Carico da dimensionare: 0 W.`
                : p.projectSettings.thermalMethod === "uni12831-beta"
                  ? `Fabbisogno: ${formatNumber(r.designLoadW)} W.`
                  : `× ${formatNumber(p.projectSettings.coefficientWm3)} W/m³ = ${formatNumber(r.designLoadW)} W`}
            </p>
            {p.projectSettings.thermalMethod === "uni12831-beta" &&
              !r.conditioningExclusion &&
              (() => {
                const beta = calculateBetaRoomLoad(
                  p,
                  r,
                  p.projectSettings.thermalBeta,
                  r.volumeM3,
                );
                return (
                  <p className="formula" data-testid="beta-breakdown">
                    UNI 12831 semplificato <strong>(beta)</strong>: trasmissione{" "}
                    {formatNumber(Math.round(beta.transmissionW))} W +
                    ventilazione {formatNumber(Math.round(beta.ventilationW))}{" "}
                    W (ΔT {formatNumber(beta.deltaT)} K) ={" "}
                    {formatNumber(beta.totalW)} W.
                  </p>
                );
              })()}
            <p className="nota">
              {p.projectSettings.thermalMethod === "uni12831-beta"
                ? "Stima beta per dimensionamento preliminare: senza ponti termici né apporti solari. Verifica tecnica necessaria prima dell'esecuzione."
                : "Stima convenzionale. Verifica tecnica necessaria prima dell'esecuzione."}
            </p>
          </details>
        </div>
      )}
      {w && (
        <div
          className="corpo-proprieta"
          key={`${w.id}-${w.type}-${distance(w.start, w.end)}-${w.thickness}`}
        >
          {walls.length === 2 && (
            <button
              className="bottone piccolo"
              onClick={() =>
                commit((p) => mergeWallSegments(p, walls[0].id, walls[1].id))
              }
            >
              Unisci segmenti collineari
            </button>
          )}
          <form
            className="campi-muro"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget),
                thickness = numberFromForm(data.get("thickness")) / 1000,
                type = String(data.get("type")) as "INTERNO" | "ESTERNO";
              commit((p) => {
                const resized =
                  walls.length === 1
                    ? resizeWallRunInternal(
                        p,
                        w.id,
                        numberFromForm(data.get("length")),
                      )
                    : p;
                const ids = new Set(walls.map((w) => w.id));
                const typed = recomputeProject(
                  followWallTransforms(
                    resized,
                    resized.walls.map((v) =>
                      ids.has(v.id) ? { ...v, type } : v,
                    ),
                  ),
                );
                // Senza modifica non si ricalcolano le giunzioni.
                return typed.walls.some(
                  (v) =>
                    ids.has(v.id) && Math.abs(v.thickness - thickness) > 1e-9,
                )
                  ? setWallsThickness(typed, ids, thickness)
                  : typed;
              });
            }}
          >
            <h3 className="titolo-gruppo">Dimensioni</h3>
            {walls.length === 1 && (
              <LengthInput
                label="Lunghezza interna utile"
                baseUnit="m"
                name="length"
                min="0.05"
                max="100"
                step="0.01"
                defaultValue={wallInternal}
                required
                aria-label="Lunghezza muro"
              />
            )}
            <WallTypeField type={w.type} />
            <LengthInput
              label="Spessore"
              baseUnit="mm"
              name="thickness"
              min="10"
              max="2000"
              step="1"
              defaultValue={w.thickness * 1000}
              required
            />
            <p className="nota">
              Quote e superficie stanza riferite alle facce interne dei muri.
              {wallChain && wallChain.walls.length > 1
                ? ` La misura vale per l’intera fila di ${wallChain.walls.length} segmenti collineari: modificarla sposta l’estremo finale della fila.`
                : ""}
            </p>
            <button className="bottone chiara" type="submit">
              Applica parete{walls.length > 1 ? " a tutti" : ""}
            </button>
          </form>

          <label className="campo">
            <span>
              <input
                type="checkbox"
                checked={walls.every((v) => v.drillable !== false)}
                onChange={(e) => {
                  const ids = new Set(walls.map((v) => v.id)),
                    drillable = e.target.checked ? undefined : false;
                  commit((p) => ({
                    ...p,
                    walls: p.walls.map((v) =>
                      ids.has(v.id) ? { ...v, drillable } : v,
                    ),
                  }));
                }}
              />{" "}
              Muro forabile dai percorsi
            </span>
          </label>
          {walls.length === 1 && (
            <WallOpenings key={`${w.id}-openings`} project={p} wall={w} />
          )}
          {walls.length === 1 && (
            <DrywallProperties key={`${w.id}-drywall`} project={p} wall={w} />
          )}
          {walls.length === 1 && (
            <details>
              <summary>Estremi, angolo e divisione muro</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = new FormData(e.currentTarget);
                  commit((p) =>
                    setWallEndpoints(
                      p,
                      w.id,
                      {
                        x: numberFromForm(d.get("sx")),
                        y: numberFromForm(d.get("sy")),
                      },
                      {
                        x: numberFromForm(d.get("ex")),
                        y: numberFromForm(d.get("ey")),
                      },
                    ),
                  );
                }}
              >
                {[
                  ["sx", "Inizio X (m)", w.start.x],
                  ["sy", "Inizio Y (m)", w.start.y],
                  ["ex", "Fine X (m)", w.end.x],
                  ["ey", "Fine Y (m)", w.end.y],
                ].map(([name, label, value]) =>
                  /\((m|mm|cm)\)$/.test(String(label)) ? (
                    <LengthInput
                      key={name}
                      label={String(label).replace(/ \((m|mm|cm)\)$/, "")}
                      baseUnit={
                        String(label).endsWith("(mm)")
                          ? "mm"
                          : String(label).endsWith("(cm)")
                            ? "cm"
                            : "m"
                      }
                      name={String(name)}
                      step="any"
                      defaultValue={value}
                    />
                  ) : (
                    <label className="campo" key={name}>
                      <span>{label}</span>
                      <input
                        type="number"
                        name={String(name)}
                        step="any"
                        defaultValue={value}
                      />
                    </label>
                  ),
                )}
                <button className="bottone piccolo" disabled={w.locked}>
                  Applica estremi e angolo
                </button>
              </form>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const d = new FormData(e.currentTarget);
                  commit((p) =>
                    splitWall(p, w.id, numberFromForm(d.get("offset"))),
                  );
                }}
              >
                <LengthInput
                  label="Posizione divisione lungo asse"
                  baseUnit="m"
                  name="offset"
                  step="0.01"
                  defaultValue={distance(w.start, w.end) / 2}
                />
                <button className="bottone piccolo" disabled={w.locked}>
                  Dividi segmento
                </button>
              </form>
            </details>
          )}
          {walls.length === 1 && (
            <details className="azione-inspector">
              <summary>
                <PlusSquare size={20} aria-hidden="true" />
                <span>
                  Aggiungi stanza adiacente
                  <small>Usa questa parete come lato condiviso</small>
                </span>
              </summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  commit((p) =>
                    addAdjacentRoom(
                      p,
                      w.id,
                      numberFromForm(data.get("depth")),
                      String(data.get("name")),
                      numberFromForm(data.get("height")),
                    ),
                  );
                }}
              >
                <label className="campo">
                  <span>Nome nuovo ambiente</span>
                  <input
                    name="name"
                    defaultValue="Nuovo ambiente"
                    maxLength={100}
                  />
                </label>
                <LengthInput
                  label="Profondità netta"
                  baseUnit="m"
                  name="depth"
                  min="0.1"
                  max="30"
                  step="0.01"
                  defaultValue="3"
                  required
                />
                <LengthInput
                  label="Altezza"
                  baseUnit="m"
                  name="height"
                  min="0.1"
                  max="30"
                  step="0.01"
                  defaultValue={p.projectSettings.defaultHeightM}
                  required
                />
                <button className="bottone" type="submit">
                  Crea ambiente adiacente
                </button>
              </form>
            </details>
          )}
          <div className="chiudi-parete">
            <button
              className="bottone"
              onClick={() => {
                useProjectStore.getState().setTool("wall");
                useProjectStore.getState().setDrawKind("wall");
                setError(null);
              }}
            >
              <Scissors size={16} aria-hidden="true" />
              Dividi stanza: disegna parete
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
