"use client";
import { LengthInput } from "../LengthInput";
import { useRef, useState } from "react";
import { OpeningSketch } from "./SectionSketches";
import type { Project, Wall } from "@/schemas/project";
import { useProjectStore } from "@/stores/project-store";
import { saveOpening, nextDoorOrientation } from "@/domain/geometry/openings";
import { distance } from "@/domain/geometry/primitives";
import { formatNumber, numberFromForm } from "@/utils/format";

export function WallOpenings({
  project,
  wall,
  standalone = false,
}: {
  project: Project;
  wall: Wall;
  standalone?: boolean;
}) {
  const [type, setType] = useState<"door" | "window">("door");
  // Tipo, cerniera e verso vivono nello stato: le radio e lo schema lo leggono da lì.
  const [hinge, setHinge] = useState<"start" | "end">("start");
  const [swing, setSwing] = useState<"right" | "left">("right");
  const [preset, setPreset] = useState<{
    nonce: number;
    type: "door" | "window";
    values: number[];
  } | null>(null);
  const presetNonce = useRef(0);
  const [editing, setEditing] = useState<string>();
  const commit = useProjectStore((state) => state.commit);
  const opening = project.openings.find((o) => o.id === editing);
  const items = project.openings.filter((o) => o.wallId === wall.id);
  const wallLengthM = distance(wall.start, wall.end);
  const wallHeightM =
    wall.height ??
    Math.max(
      2.7,
      ...project.rooms
        .filter((room) => room.floorId === wall.floorId)
        .map((room) => room.heightM),
    );
  const formKey = `${editing ?? "new"}-${type}-${wall.id}-${preset?.nonce ?? 0}`;
  // Anteprima dello schema mentre si digita, prima di salvare l'apertura.
  const [draft, setDraft] = useState<{ key: string; values: number[] }>();
  const centrata = (width: number) => Math.max(0, (wallLengthM - width) / 2);
  const initial = opening
    ? [
        opening.offsetM,
        opening.widthM,
        opening.heightM,
        opening.sillHeightM ?? (opening.type === "window" ? 0.9 : 0),
      ]
    : preset?.type === type
      ? preset.values
      : [
          centrata(type === "door" ? 0.9 : 1.2),
          type === "door" ? 0.9 : 1.2,
          type === "door" ? 2.1 : 1.2,
          type === "door" ? 0 : 0.9,
        ];
  const [offsetM, widthM, heightM, sillM] =
    draft?.key === formKey ? draft.values : initial;
  const count = items.length;
  // Fuori muro: nota rossa e salvataggio bloccato finché le misure non rientrano.
  const sillEff = type === "window" ? sillM : 0;
  const fuori =
    offsetM < 0 ||
    widthM <= 0 ||
    heightM <= 0 ||
    sillEff < 0 ||
    offsetM + widthM > wallLengthM + 1e-7 ||
    sillEff + heightM > wallHeightM + 1e-7;
  const erroreTesto =
    offsetM + widthM > wallLengthM + 1e-7
      ? "Il foro esce dal muro: accorcia distanza/larghezza"
      : sillEff + heightM > wallHeightM + 1e-7
        ? "Il foro esce dal muro: abbassa altezza o davanzale"
        : "Il foro esce dal muro: controlla le misure";
  // Misure rapide per le nuove aperture: riempiono il form, non salvano nulla.
  const misureRapide: {
    label: string;
    type: "door" | "window";
    widthM: number;
    heightM: number;
    sillHeightM: number;
  }[] = [
    { label: "Porta 90×210", type: "door", widthM: 0.9, heightM: 2.1, sillHeightM: 0 },
    { label: "Porta bagno 70×210", type: "door", widthM: 0.7, heightM: 2.1, sillHeightM: 0 },
    { label: "Finestra 120×120 · davanzale 90", type: "window", widthM: 1.2, heightM: 1.2, sillHeightM: 0.9 },
    { label: "Porta-finestra 90×220", type: "door", widthM: 0.9, heightM: 2.2, sillHeightM: 0 },
  ];
  const applicaPreset = (p: (typeof misureRapide)[number]) => {
    presetNonce.current += 1;
    const nonce = presetNonce.current;
    const values = [centrata(p.widthM), p.widthM, p.heightM, p.sillHeightM];
    setPreset({ nonce, type: p.type, values });
    setType(p.type);
    setDraft({
      key: `${editing ?? "new"}-${p.type}-${wall.id}-${nonce}`,
      values,
    });
  };
  const note = (
    <p className="nota">
      I valori si vedono nello schema: controllali prima di aggiungere.
    </p>
  );
  const addDoor = (
    <button
      type="button"
      className="bottone piccolo"
      disabled={items.some((item) => item.type === "door")}
      onClick={() =>
        commit((p) =>
          saveOpening(p, wall.id, {
            type: "door",
            offsetM: (distance(wall.start, wall.end) - 0.9) / 2,
            widthM: 0.9,
            heightM: 2.1,
            sillHeightM: 0,
          }),
        )
      }
    >
      Aggiungi porta centrata
    </button>
  );
  const list = (
    <>
      {items.map((item) => (
        <div key={item.id} className="apertura-parete">
          <strong>
            {item.type === "door" ? "Porta" : "Finestra"} ·{" "}
            {formatNumber(item.widthM)} × {formatNumber(item.heightM)} m
          </strong>
          <span className="nota">
            A {formatNumber(item.offsetM)} m
            {item.type === "window"
              ? ` · davanzale ${item.sillHeightM === null ? "da verificare" : `${formatNumber(item.sillHeightM)} m`}`
              : ""}
          </span>
          <button
            type="button"
            className="bottone piccolo"
            onClick={() => {
              setEditing(item.id);
              setType(item.type);
              setHinge(item.hinge ?? "start");
              setSwing(item.swing ?? "right");
              setPreset(null);
            }}
          >
            Modifica apertura
          </button>
          {item.type === "door" && (
            <button
              type="button"
              className="bottone piccolo"
              aria-label={`Ruota apertura della porta a ${formatNumber(item.offsetM)} m`}
              title="Ruota l’apertura in pianta: passa alla posizione successiva (cerniera e verso)"
              onClick={() =>
                commit((p) =>
                  saveOpening(
                    p,
                    wall.id,
                    {
                      type: item.type,
                      offsetM: item.offsetM,
                      widthM: item.widthM,
                      heightM: item.heightM,
                      sillHeightM: item.sillHeightM,
                      ...nextDoorOrientation(item.hinge, item.swing),
                    },
                    item.id,
                  ),
                )
              }
            >
              Ruota apertura
            </button>
          )}
          <button
            type="button"
            className="bottone piccolo tenue"
            onClick={() => {
              commit((p) => ({
                ...p,
                openings: p.openings.filter((o) => o.id !== item.id),
              }));
              if (editing === item.id) {
                setEditing(undefined);
                setPreset(null);
                setHinge("start");
                setSwing("right");
              }
            }}
          >
            Rimuovi apertura
          </button>
        </div>
      ))}
      <OpeningSketch
        type={type}
        wallLengthM={wallLengthM}
        wallHeightM={wallHeightM}
        offsetM={offsetM}
        widthM={widthM}
        heightM={heightM}
        sillM={sillM}
        hinge={hinge}
        swing={swing}
      />
      <form
        key={formKey}
        onChange={(event) => {
          const form = new FormData(event.currentTarget);
          const read = (name: string, fallback: number) => {
            const value = numberFromForm(form.get(name));
            return form.get(name) && Number.isFinite(value) ? value : fallback;
          };
          setDraft({
            key: formKey,
            values: [
              read("offset", offsetM),
              read("width", widthM),
              read("height", heightM),
              read("sill", sillM),
            ],
          });
        }}
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          commit((p) =>
            saveOpening(
              p,
              wall.id,
              {
                type,
                offsetM: numberFromForm(form.get("offset")),
                widthM: numberFromForm(form.get("width")),
                heightM: numberFromForm(form.get("height")),
                sillHeightM:
                  type === "window" ? numberFromForm(form.get("sill")) : 0,
                // Fonte unica per tipo/cerniera/verso: lo stato delle radio.
                hinge,
                swing,
              },
              editing,
            ),
          );
        }}
      >
        {!editing && (
          <div className="preset-aperture">
            <p>Misure rapide</p>
            <div className="preset-elenco">
              {misureRapide.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="bottone piccolo preset-clic"
                  onClick={() => applicaPreset(p)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        )}
        <fieldset className="scelta-apertura" aria-label="Tipo apertura">
          <legend>Tipo apertura</legend>
          <div className="opzioni-apertura">
            <label className="cartella-apertura">
              <input
                type="radio"
                name="type"
                value="door"
                checked={type === "door"}
                onChange={() => {
                  setType("door");
                  setPreset(null);
                }}
              />
              <IconPorta />
              <span>Porta</span>
            </label>
            <label className="cartella-apertura">
              <input
                type="radio"
                name="type"
                value="window"
                checked={type === "window"}
                onChange={() => {
                  setType("window");
                  setPreset(null);
                }}
              />
              <IconFinestra />
              <span>Finestra</span>
            </label>
          </div>
        </fieldset>
        <div className="griglia-apertura">
          <LengthInput
            label="Dal lato sinistro"
            baseUnit="m"
            aria-label="Distanza apertura"
            name="offset"
            min="0"
            max={distance(wall.start, wall.end)}
            step=".01"
            required
            defaultValue={initial[0]}
          />
          <LengthInput
            label="Larghezza"
            baseUnit="m"
            aria-label="Larghezza apertura"
            name="width"
            min=".1"
            step=".01"
            required
            defaultValue={initial[1]}
          />
          <LengthInput
            label="Altezza"
            baseUnit="m"
            aria-label="Altezza apertura"
            name="height"
            min=".1"
            step=".01"
            required
            defaultValue={initial[2]}
          />
          {type === "window" && (
            <LengthInput
              label="Davanzale (dal pavimento)"
              baseUnit="m"
              aria-label="Quota davanzale"
              name="sill"
              min="0"
              step=".01"
              required
              defaultValue={initial[3]}
            />
          )}
        </div>
        {type === "door" && (
          <>
            <fieldset className="gruppo-opzioni" aria-label="Lato cerniera porta">
              <legend>Cerniera</legend>
              <div className="opzioni-apertura">
                <label className="cartella-apertura">
                  <input
                    type="radio"
                    name="hinge"
                    value="start"
                    checked={hinge === "start"}
                    onChange={() => setHinge("start")}
                  />
                  <IconCerniera side="start" />
                  <span>Cerniera a sinistra</span>
                </label>
                <label className="cartella-apertura">
                  <input
                    type="radio"
                    name="hinge"
                    value="end"
                    checked={hinge === "end"}
                    onChange={() => setHinge("end")}
                  />
                  <IconCerniera side="end" />
                  <span>Cerniera a destra</span>
                </label>
              </div>
            </fieldset>
            <fieldset className="gruppo-opzioni" aria-label="Verso apertura porta">
              <legend>Apertura verso</legend>
              <div className="opzioni-apertura">
                <label className="cartella-apertura">
                  <input
                    type="radio"
                    name="swing"
                    value="right"
                    checked={swing === "right"}
                    onChange={() => setSwing("right")}
                  />
                  <IconVerso direction="right" />
                  <span>Si apre verso destra</span>
                </label>
                <label className="cartella-apertura">
                  <input
                    type="radio"
                    name="swing"
                    value="left"
                    checked={swing === "left"}
                    onChange={() => setSwing("left")}
                  />
                  <IconVerso direction="left" />
                  <span>Si apre verso sinistra</span>
                </label>
              </div>
            </fieldset>
          </>
        )}
        {fuori && (
          <p className="errore-apertura" role="alert">
            {erroreTesto}
          </p>
        )}
        <button className="bottone chiara" type="submit" disabled={fuori}>
          {editing ? "Salva apertura" : "Aggiungi apertura"}
        </button>
        {editing && (
          <button
            className="bottone tenue"
            type="button"
            onClick={() => {
              setEditing(undefined);
              setPreset(null);
              setHinge("start");
              setSwing("right");
            }}
          >
            Nuova apertura
          </button>
        )}
      </form>
    </>
  );
  // Nel dialogo 3D il comando rapido resta fuori dal gruppo, come prima.
  if (standalone)
    return (
      <>
        {addDoor}
        <details>
          <summary>Porte e finestre</summary>
          {note}
          {list}
        </details>
      </>
    );
  return (
    <details>
      <summary>
        <span>
          Porte e finestre
          <small>
            {count === 0
              ? "Nessuna apertura"
              : count === 1
                ? "1 apertura"
                : `${count} aperture`}
          </small>
        </span>
      </summary>
      {note}
      {addDoor}
      {list}
    </details>
  );
}

// Icone inline delle card: nel repo non ci sono DoorOpen/Window di Phosphor.
function IconPorta() {
  return (
    <svg
      aria-hidden="true"
      width="30"
      height="30"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
    >
      <rect x="6" y="3" width="12" height="18" rx="1" />
      <path d="M6 21h12" />
      <circle cx="15" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconFinestra() {
  return (
    <svg
      aria-hidden="true"
      width="30"
      height="30"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
    >
      <rect x="4" y="4" width="16" height="16" rx="1" />
      <path d="M12 4v16M4 12h16" />
      <path d="M3 21h18" strokeWidth="2.4" />
    </svg>
  );
}

function IconCerniera({ side }: { side: "start" | "end" }) {
  const start = side === "start";
  return (
    <svg
      aria-hidden="true"
      width="46"
      height="34"
      viewBox="0 0 48 36"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
    >
      <rect
        x="8"
        y="5"
        width="32"
        height="25"
        fill="currentColor"
        fillOpacity="0.15"
        strokeWidth="1.7"
      />
      <line
        x1={start ? 8 : 40}
        x2={start ? 8 : 40}
        y1="5"
        y2="30"
        strokeWidth="4"
      />
      <circle
        cx={start ? 35 : 13}
        cy="17"
        r="2"
        fill="currentColor"
        stroke="none"
      />
      <path d="M5 33h38" strokeWidth="2" />
    </svg>
  );
}

function IconVerso({ direction }: { direction: "right" | "left" }) {
  return (
    <svg
      aria-hidden="true"
      width="46"
      height="34"
      viewBox="0 0 48 36"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {direction === "right" ? (
        <path d="M8 18h26M27 9l8 9-8 9" />
      ) : (
        <path d="M40 18H14M21 9l-8 9 8 9" />
      )}
    </svg>
  );
}
