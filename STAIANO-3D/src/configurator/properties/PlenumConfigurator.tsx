"use client";
import { useEffect, useRef, useState } from "react";
import {
  cancelPreviewRoutes,
  previewRoutes,
} from "@/services/ducted/preview-routes";
import {
  compareRoutes,
  idsToRoute,
  projectWithPlenum,
  type RouteChange,
} from "@/domain/ducted/plenum-preview";
import type { Plenum, Project } from "@/schemas/project";
import { PlenumView3D } from "./PlenumView3D";
import { createPortal } from "react-dom";
import { X } from "@phosphor-icons/react";
import { useProjectStore } from "@/stores/project-store";
import { releaseFlexibleRoutes } from "@/domain/ducted/manual-routes";
import { calculatePlenum, PLENUM_DIAMETERS_MM } from "@/domain/ducted/plenum";
import type { PlenumConnectionSide } from "@/domain/ducted/attached-plenums";
import {
  editPlenum,
  faceSize,
  plenumLayout,
  portIssues,
  type PlenumLayout,
} from "@/domain/ducted/plenum-editor";
import { deviceCodes } from "@/services/export/device-codes";
import styles from "./PlenumConfigurator.module.css";

const FACE_LABEL: Record<PlenumConnectionSide, string> = {
  front: "Davanti",
  rear: "Dietro",
  left: "Fianco sinistro",
  right: "Fianco destro",
  top: "Sopra",
  bottom: "Sotto",
};
/** Scelta salvata per i plenum di bocchetta (nomi delle schede). */
const SIDES = [
  ["lateral", "Laterale lungo"],
  ["upper", "Sopra"],
  ["lower", "Sotto"],
  ["front", "Davanti"],
  ["left", "Sinistra"],
  ["right", "Destra"],
] as const;
const GAP = 90;
const PAD = 130;
const snap = (mm: number) => Math.round(mm / 10) * 10;

type Size = "widthMm" | "heightMm" | "depthMm";
type Drag = {
  pointerId: number;
  /** Matrice schermo→disegno fissata alla presa: la scala non balla. */
  matrix: DOMMatrix;
} & (
  | { kind: "port"; index: number }
  | { kind: "size"; key: Size; start: number; from: number; sign: number }
);
type Face = {
  face: PlenumConnectionSide;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Il fianco destro si guarda da fuori: l'orizzontale è specchiata. */
  flip: 1 | -1;
};

/** Faccia aperta: fianco sinistro, frontale, fianco destro allineati in basso. */
function unfold(layout: PlenumLayout, current: PlenumConnectionSide): Face[] {
  const list: PlenumConnectionSide[] = layout.machine
    ? ["left", "front", "right"]
    : [current];
  let x = 0;
  return list.map((face) => {
    const { a, b } = faceSize(face, layout);
    const item: Face = {
      face,
      x,
      y: 0,
      w: a,
      h: b,
      flip: face === "right" ? -1 : 1,
    };
    x += a + GAP;
    return item;
  });
}

const sizeKeys = (face: PlenumConnectionSide): [Size, Size] =>
  face === "left" || face === "right"
    ? ["depthMm", "heightMm"]
    : face === "top" || face === "bottom"
      ? ["widthMm", "depthMm"]
      : ["widthMm", "heightMm"];

export function PlenumConfigurator({
  project,
  plenum,
  onClose,
}: {
  project: Project;
  plenum: Plenum;
  onClose: () => void;
}) {
  const commit = useProjectStore((state) => state.commit);
  const [draft, setDraft] = useState(plenum);
  const [selected, setSelected] = useState(0);
  const drag = useRef<Drag | null>(null);
  const [frozenView, setFrozenView] = useState<string | null>(null);
  const codes = deviceCodes(project);
  const layout = plenumLayout(project, draft);
  const issues = portIssues(layout);
  const terminal = project.airTerminals.find(
    (item) => item.id === draft.attachmentId,
  );
  // Plenum di bocchetta: gli stacchi sono quelli del suo plenum, non si toccano.
  const fixed = !!terminal;
  // Con le bocchette collegate alla macchina, numero e diametri sono i loro.
  const derived =
    layout.machine &&
    !!draft.systemId &&
    calculatePlenum(project, draft.systemId, draft.use).branches.length > 0;
  const current = layout.ports[0]?.face ?? "front";
  const faces = unfold(layout, current);
  const width = Math.max(...faces.map((f) => f.x + f.w));
  const height = Math.max(...faces.map((f) => f.h));
  const viewBox = `${-PAD} ${-PAD} ${width + PAD * 2} ${height + PAD * 2}`;
  const port = layout.ports.find((item) => item.index === selected);

  const place = (
    index: number,
    face: PlenumConnectionSide,
    u: number,
    v: number,
  ) => {
    const item = layout.ports.find((p) => p.index === index);
    if (!item || fixed) return;
    // Il collare resta dentro la faccia: oltre il bordo non si fabbrica.
    const size = faceSize(face, layout);
    const limit = (value: number, side: number) => {
      const room = Math.max(0, 0.5 - item.diameterMm / 2 / side);
      return Math.min(room, Math.max(-room, value));
    };
    setDraft(
      editPlenum(layout, draft, {
        port: { index, face, u: limit(u, size.a), v: limit(v, size.b) },
      }),
    );
  };
  const resize = (key: Size, value: number) =>
    setDraft(editPlenum(layout, draft, { size: { [key]: value } }));

  const grab = (
    event: React.PointerEvent<SVGElement>,
    target:
      | { kind: "port"; index: number }
      | { kind: "size"; key: Size; sign: number },
  ) => {
    const svg = event.currentTarget.ownerSVGElement!;
    const matrix = svg.getScreenCTM()!.inverse();
    svg.setPointerCapture(event.pointerId);
    event.preventDefault();
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      matrix,
    );
    const shared = { pointerId: event.pointerId, matrix };
    drag.current =
      target.kind === "port"
        ? { ...shared, ...target }
        : {
            ...shared,
            ...target,
            start: layout[target.key],
            from: target.key === "heightMm" ? at.y : at.x,
          };
    setFrozenView(viewBox);
  };
  const move = (event: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== event.pointerId) return;
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(
      d.matrix,
    );
    if (d.kind === "size") {
      // La quota verticale si tira dal bordo alto, con la base ferma.
      const delta = (d.key === "heightMm" ? at.y : at.x) - d.from;
      resize(d.key, snap(d.start + delta * d.sign));
      return;
    }
    const over =
      faces.find((f) => at.x >= f.x && at.x <= f.x + f.w) ??
      faces.find((f) => f.face === port?.face);
    if (!over) return;
    const size = faceSize(over.face, layout);
    const bottom = height;
    place(
      d.index,
      over.face,
      (snap(at.x - over.x - over.w / 2) * over.flip) / size.a,
      snap(bottom - over.h / 2 - at.y) / size.b,
    );
  };
  const release = () => {
    drag.current = null;
    setFrozenView(null);
  };
  const keys = (event: React.KeyboardEvent, index: number) => {
    const item = layout.ports.find((p) => p.index === index);
    const view = faces.find((f) => f.face === item?.face);
    const step = event.shiftKey ? 50 : 10;
    const delta = (
      {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, step],
        ArrowDown: [0, -step],
      } as Record<string, [number, number] | undefined>
    )[event.key];
    if (!item || !view || !delta) return;
    event.preventDefault();
    const size = faceSize(item.face, layout);
    place(
      index,
      item.face,
      item.u + (delta[0] * view.flip) / size.a,
      item.v + delta[1] / size.b,
    );
  };

  // Anteprima in tempo reale: a ogni modifica ricalcola ottimizzazioni e
  // percorsi come farebbe «Applica», senza toccare il progetto.
  const [effect, setEffect] = useState<{
    busy: boolean;
    rows: RouteChange[];
  } | null>(null);
  const bodyDepth =
    draft.portPositions && layout.machine ? layout.totalDepthMm : undefined;
  useEffect(() => {
    const systemId = draft.systemId;
    if (!systemId || draft === plenum) {
      setEffect(null);
      useProjectStore.getState().setPlanPreview(null);
      return;
    }
    let stale = false;
    setEffect((old) => ({ busy: true, rows: old?.rows ?? [] }));
    const timer = window.setTimeout(async () => {
      try {
        const after = projectWithPlenum(
          project,
          bodyDepth ? { ...draft, depthMm: bodyDepth } : draft,
        );
        // Subito il corpo nuovo con i percorsi di prima; i nuovi arrivano dal router.
        useProjectStore
          .getState()
          .setPlanPreview({ ...after, ducts: project.ducts });
        const ids = idsToRoute(after, systemId);
        const result = ids.length
          ? await previewRoutes(after, ids, (quick) => {
              if (stale) return;
              const merged = (after.ducts ?? []).map((d) => quick.find((x) => x.id === d.id) ?? d);
              useProjectStore.getState().setPlanPreview({ ...after, ducts: merged });
            })
          : null;
        const colliding = result?.colliding ?? new Set<string>();
        const ducts = result?.ducts ?? [];
        if (stale) return;
        // Sostituito da una modifica più recente, o calcolo fallito: resta l'anteprima di prima.
        if (ids.length && !result) {
          setEffect((old) => (old ? { ...old, busy: false } : old));
          return;
        }
        const routed = ducts.length
          ? {
              ...after,
              ducts: (after.ducts ?? []).map(
                (d) => ducts.find((x) => x.id === d.id) ?? d,
              ),
            }
          : after;
        // La pianta disegna subito il corpo nuovo e i percorsi appena calcolati.
        useProjectStore.getState().setPlanPreview(routed);
        const rows = compareRoutes(project, routed, systemId, colliding);
        setEffect({
          busy: false,
          rows,
        });
      } catch {
        if (!stale) setEffect({ busy: false, rows: [] });
      }
    }, 250);
    return () => {
      stale = true;
      cancelPreviewRoutes();
      window.clearTimeout(timer);
    };
  }, [draft, plenum, project, bodyDepth]);
  // Chiusa la scheda la pianta torna al progetto salvato.
  useEffect(() => () => useProjectStore.getState().setPlanPreview(null), []);
  const footprint = (l: PlenumLayout) =>
    `${Math.round(l.widthMm)} × ${Math.round(l.totalDepthMm)} mm in pianta, h ${Math.round(l.heightMm)} mm`;
  const before = plenumLayout(project, plenum);
  const grown =
    Math.round(layout.totalDepthMm) !== Math.round(before.totalDepthMm) ||
    Math.round(layout.widthMm) !== Math.round(before.widthMm) ||
    Math.round(layout.heightMm) !== Math.round(before.heightMm);
  const changed = (effect?.rows ?? []).filter(
    (r) =>
      r.hits ||
      r.beforeM === null ||
      r.afterM === null ||
      Math.abs(r.afterM - r.beforeM) > 0.02,
  );
  const hitCount = (effect?.rows ?? []).filter((r) => r.hits).length;

  const apply = () => {
    commit((p) =>
      releaseFlexibleRoutes(
        {
          ...p,
          plenums: p.plenums.map((item) =>
            item.id !== draft.id
              ? item
              : // Il corpo salvato misura quanto quello disegnato, raccordo incluso.
                draft.portPositions && layout.machine
                ? { ...draft, depthMm: layout.totalDepthMm }
                : draft,
          ),
        },
        draft.systemId,
      ),
    );
    if (!useProjectStore.getState().error) onClose();
  };

  // Ordine degli stacchi per bocchetta: trascinare una riga sposta quel ramo su un altro stacco.
  const order = [...new Set(layout.ports.map((item) => item.terminalId).filter((id): id is string => !!id))];
  const dragFrom = useRef<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const reorder = (from: number, to: number) => {
    if (from === to) return;
    const next = [...order];
    next.splice(to, 0, ...next.splice(from, 1));
    setDraft({ ...draft, portOrder: next, portOrderManual: true });
    const moved = layout.ports.find((item) => item.terminalId === order[from]);
    if (moved) setSelected(moved.index);
  };
  const label = (index: number) => {
    const id = layout.ports.find((p) => p.index === index)?.terminalId;
    return id ? (codes.get(id) ?? "") : "";
  };
  const sizes: [Size, string][] = [
    ["widthMm", "Larghezza"],
    ["heightMm", "Altezza"],
    ["depthMm", layout.machine ? "Profondità scatola" : "Profondità"],
  ];

  const panel = (
    <aside
      className={styles.panel}
      aria-label={`Configuratore plenum di ${draft.use === "return" ? "ripresa" : "mandata"}`}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") onClose();
      }}
    >
      <header className={styles.panelHeader}>
        <h2>Plenum di {draft.use === "return" ? "ripresa" : "mandata"}</h2>
        <button
          type="button"
          className="bottone"
          aria-label="Chiudi senza applicare"
          title="Chiudi senza applicare (Esc)"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </button>
      </header>
      <div className={styles.panelBody}>
        <div className={styles.layout}>
          <div className={styles.canvas}>
            <svg
              viewBox={frozenView ?? viewBox}
              role="group"
              aria-label="Facce del plenum: trascina gli stacchi e i bordi"
              onPointerMove={move}
              onPointerUp={release}
              onPointerCancel={release}
            >
              {faces.map((face) => {
                const bottom = height;
                const top = bottom - face.h;
                const [across, up] = sizeKeys(face.face);
                return (
                  <g key={face.face}>
                    <rect
                      x={face.x}
                      y={top}
                      width={face.w}
                      height={face.h}
                      rx={12}
                      className={styles.face}
                    />
                    <path
                      className={styles.axis}
                      d={`M ${face.x + face.w / 2} ${top} V ${bottom} M ${face.x} ${bottom - face.h / 2} H ${face.x + face.w}`}
                    />
                    <text
                      x={face.x + face.w / 2}
                      y={bottom + 70}
                      className={styles.title}
                    >
                      {FACE_LABEL[face.face]}
                    </text>
                    <text
                      x={face.x + face.w / 2}
                      y={top - 40}
                      className={styles.dim}
                    >
                      {Math.round(faceSize(face.face, layout).a)} ×{" "}
                      {Math.round(faceSize(face.face, layout).b)}
                    </text>
                    <rect
                      data-testid={`bordo-alto-${face.face}`}
                      x={face.x + face.w / 2 - 50}
                      y={top - 14}
                      width={100}
                      height={28}
                      rx={14}
                      className={styles.handleY}
                      onPointerDown={(e) =>
                        grab(e, { kind: "size", key: up, sign: -1 })
                      }
                    />
                    <rect
                      data-testid={`bordo-lato-${face.face}`}
                      // Il fianco sinistro si tira verso fuori.
                      x={(face.face === "left" ? face.x : face.x + face.w) - 14}
                      y={bottom - face.h / 2 - 50}
                      width={28}
                      height={100}
                      rx={14}
                      className={styles.handleX}
                      onPointerDown={(e) =>
                        grab(e, {
                          kind: "size",
                          key: across,
                          // La faccia è ancorata a sinistra: il centro segue.
                          sign: face.face === "left" ? -1 : 1,
                        })
                      }
                    />
                  </g>
                );
              })}
              {layout.ports.map((item) => {
                const view = faces.find((f) => f.face === item.face);
                if (!view) return null;
                const size = faceSize(item.face, layout);
                const cx = view.x + view.w / 2 + item.u * size.a * view.flip;
                const cy = height - view.h / 2 - item.v * size.b;
                const r = item.diameterMm / 2;
                return (
                  <g
                    key={item.index}
                    role={fixed ? "img" : "button"}
                    tabIndex={fixed ? undefined : 0}
                    data-testid="stacco"
                    aria-label={`Stacco ${item.index + 1} ${label(item.index)}, ${FACE_LABEL[item.face]}, diametro ${item.diameterMm} mm`}
                    aria-pressed={fixed ? undefined : selected === item.index}
                    className={`${styles.port} ${fixed ? styles.fixed : ""} ${issues.has(item.index) ? styles.bad : ""} ${selected === item.index ? styles.selected : ""}`}
                    onPointerDown={(e) => {
                      if (fixed) return;
                      setSelected(item.index);
                      e.currentTarget.focus();
                      grab(e, { kind: "port", index: item.index });
                    }}
                    onFocus={() => setSelected(item.index)}
                    onKeyDown={(e) => keys(e, item.index)}
                  >
                    <circle cx={cx} cy={cy} r={r} />
                    <circle cx={cx} cy={cy} r={r * 0.72} />
                    <text x={cx} y={cy}>
                      {item.index + 1}
                    </text>
                    <text x={cx} y={cy + r * 0.45} className={styles.code}>
                      {label(item.index)}
                    </text>
                  </g>
                );
              })}
            </svg>
            <p className={styles.hint}>
              {fixed
                ? "Gli stacchi sono quelli del plenum della bocchetta; tira le maniglie per cambiare misura."
                : `Trascina gli stacchi per spostarli${layout.machine ? ", anche da una faccia all'altra" : ""}; tira le maniglie per cambiare misura. Frecce: 10 mm, con Maiusc 50 mm.`}
            </p>
          </div>
          <div className={styles.view3d}>
            <PlenumView3D
              layout={layout}
              issues={issues}
              selected={selected}
              onSelect={(index) => !fixed && setSelected(index)}
            />
          </div>
          <aside className={styles.side}>
            <section>
              <h3>Misure corpo (mm)</h3>
              {sizes.map(([key, name]) => (
                <label key={key}>
                  <span>{name}</span>
                  <input
                    type="number"
                    min={100}
                    max={key === "depthMm" ? 2000 : 5000}
                    step={10}
                    // Si applica uscendo dal campo: digitando non si taglia.
                    key={Math.round(layout[key])}
                    defaultValue={Math.round(layout[key])}
                    onBlur={(e) => {
                      const value = Number(e.currentTarget.value);
                      if (value && value !== Math.round(layout[key]))
                        resize(key, value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                  />
                </label>
              ))}
              <p className={grown ? styles.warn : styles.hint}>
                Ingombro: {footprint(layout)}
                {grown ? ` (prima ${footprint(before)})` : ""}
              </p>
              {layout.machine && (
                <p className={styles.hint}>
                  Lunghezza totale con raccordo e collari:{" "}
                  {Math.round(layout.totalDepthMm)} mm. Un corpo più grande
                  dell&apos;attacco macchina allunga il raccordo.
                </p>
              )}
            </section>
            {!layout.machine && !fixed && (
              <section>
                <h3>Faccia degli stacchi</h3>
                <div className={styles.chips}>
                  {SIDES.map(([value, name]) => (
                    <button
                      key={value}
                      type="button"
                      className="bottone piccolo chiara"
                      aria-pressed={draft.connectionPosition === value}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          connectionPosition: value,
                          connectionPositions: Array(draft.portCount ?? 1).fill(
                            value,
                          ),
                          portPositions: undefined,
                          status: "manual",
                          catalogueBody: false,
                        })
                      }
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </section>
            )}
            {effect && (
              <section aria-live="polite">
                <h3>Effetto sui percorsi {effect.busy ? "· calcolo…" : ""}</h3>
                <p className={hitCount ? styles.warn : styles.hint}>
                  {hitCount
                    ? `${hitCount} flessibili in urto con corpi o altri tubi`
                    : `${effect.rows.length} flessibili, nessun urto`}
                  {changed.length ? ` · ${changed.length} cambiano` : ""}
                </p>
                {changed.slice(0, 8).map((r) => (
                  <p key={r.ductId} className={styles.hint}>
                    {codes.get(r.terminalId ?? "") ?? "Ramo"}:{" "}
                    {r.beforeM === null ? "nuovo" : `${r.beforeM.toFixed(2)} m`}{" "}
                    →{" "}
                    {r.afterM === null
                      ? "non trovato"
                      : `${r.afterM.toFixed(2)} m`}
                    {r.hits ? " ⚠" : ""}
                  </p>
                ))}
              </section>
            )}
            <section>
              <h3>Stacchi</h3>
              {fixed || derived ? (
                <p className={styles.hint}>
                  {fixed
                    ? `${layout.ports.length} × Ø ${draft.portDiameterMm ?? 160} mm, definiti dal plenum della bocchetta: non modificabili.`
                    : "Numero e diametri arrivano dalle bocchette collegate."}
                </p>
              ) : (
                <>
                  <label>
                    <span>Quanti</span>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={draft.portCount ?? 1}
                      onChange={(e) => {
                        const count = Math.round(Number(e.currentTarget.value));
                        if (count < 1 || count > 24) return;
                        setDraft({
                          ...draft,
                          portCount: count,
                          connectionPositions: undefined,
                          portPositions: undefined,
                          status: "manual",
                          catalogueBody: false,
                        });
                      }}
                    />
                  </label>
                  <label>
                    <span>Diametro (mm)</span>
                    <select
                      value={draft.portDiameterMm ?? 160}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          portDiameterMm: Number(e.currentTarget.value),
                          status: "manual",
                          catalogueBody: false,
                        })
                      }
                    >
                      {[
                        ...new Set([
                          ...PLENUM_DIAMETERS_MM,
                          draft.portDiameterMm ?? 160,
                        ]),
                      ]
                        .sort((a, b) => a - b)
                        .map((value) => (
                          <option key={value} value={value}>
                            Ø {value}
                          </option>
                        ))}
                    </select>
                  </label>
                </>
              )}
              {layout.machine && !fixed && order.length > 1 && (
                <ol className={styles.order} aria-label="Ordine degli stacchi: trascina per riordinare">
                  {order.map((id, i) => (
                    <li
                      key={id}
                      draggable
                      className={`${styles.orderRow} ${dragOver === i ? styles.orderOver : ""}`}
                      onDragStart={(e) => {
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", String(i));
                        dragFrom.current = i;
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDragOver(i);
                      }}
                      onDragLeave={() => setDragOver(null)}
                      onDragEnd={() => setDragOver(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOver(null);
                        if (dragFrom.current !== null) reorder(dragFrom.current, i);
                        dragFrom.current = null;
                      }}
                    >
                      <span aria-hidden="true">⠿</span> {i + 1} · {codes.get(id) ?? "Ramo"}
                    </li>
                  ))}
                </ol>
              )}
              {port && !fixed && (
                <p className={styles.chosen}>
                  <strong>
                    Stacco {port.index + 1} {label(port.index)}
                  </strong>
                  <br />Ø {port.diameterMm} · {FACE_LABEL[port.face]}
                  <br />
                  Dal centro:{" "}
                  {Math.round(port.u * faceSize(port.face, layout).a)} mm
                  orizz., {Math.round(port.v * faceSize(port.face, layout).b)}{" "}
                  mm vert.
                </p>
              )}
              {!fixed && (
                <button
                  type="button"
                  className="bottone chiara"
                  onClick={() =>
                    setDraft({ ...draft, portPositions: undefined })
                  }
                >
                  Disponi automaticamente
                </button>
              )}
              <button
                type="button"
                className="bottone tenue"
                onClick={() => setDraft(plenum)}
              >
                Ripristina
              </button>
            </section>
          </aside>
        </div>
      </div>
      <footer className={styles.footer}>
        <span role="status" className={issues.size ? styles.warn : styles.ok}>
          {issues.size
            ? `${issues.size} stacchi si toccano o escono dalla faccia`
            : "Stacchi a posto"}
        </span>
        <button type="button" className="bottone chiara" onClick={onClose}>
          Annulla
        </button>
        <button type="button" className="bottone" onClick={apply}>
          Applica al progetto
        </button>
      </footer>
    </aside>
  );
  return createPortal(panel, document.body);
}
