"use client";
import { useState } from "react";
import { LengthInput } from "./LengthInput";
import { useProjectStore } from "@/stores/project-store";
import { useShallow } from "zustand/react/shallow";
import { addPillar } from "@/domain/geometry/pillars";
import { ceilingHeightAt } from "@/domain/geometry/ceilings";
import { pointInPolygon } from "@/domain/geometry/primitives";
import { numberFromForm } from "@/utils/format";
import type { Project } from "@/schemas/project";

/** Tre decimali: un centimetro in metri, senza il rumore del calcolo. */
const roundCentimetres = (value: number | undefined) =>
  value === undefined ? 0 : Number(value.toFixed(3));

type Room = Project["rooms"][number];

export function PillarDialog() {
  const { project, selection, activeFloorId, commit, pillarDialog } =
    useProjectStore(
      useShallow((state) => ({
        project: state.project,
        selection: state.selection,
        activeFloorId: state.activeFloorId,
        commit: state.commit,
        pillarDialog: state.pillarDialog,
      })),
    );
  if (!project || !pillarDialog) return null;
  const beam = pillarDialog === "beam";
  const casing = pillarDialog === "drywall";
  const noun = beam ? "trave" : casing ? "finto pilastro" : "pilastro";
  const room =
    project.rooms.find((r) => r.id === selection[0]?.id) ??
    project.rooms.find((r) => r.floorId === activeFloorId);
  return (
    <PillarForm
      key={`${pillarDialog}:${selection[0]?.id ?? activeFloorId}`}
      project={project}
      activeFloorId={activeFloorId}
      room={room}
      noun={noun}
      beam={beam}
      casing={casing}
      commit={commit}
    />
  );
}

function PillarForm({
  project,
  activeFloorId,
  room,
  noun,
  beam,
  casing,
  commit,
}: {
  project: Project;
  activeFloorId: string;
  room: Room | undefined;
  noun: string;
  beam: boolean;
  casing: boolean;
  commit: (change: (project: Project) => Project) => void;
}) {
  const finishedTopM = room
    ? ceilingHeightAt(project, room, room.centroid)
    : project.projectSettings.defaultHeightM;
  // Il finto pilastro arriva a pari col cartongesso del punto in cui lo si posa:
  // se la stanza selezionata è un'altra, il default seguiva il suo soffitto e
  // lasciava la cassa fuori quota. La quota segue X e Y finché non la si scrive.
  const [placed, setPlaced] = useState({
    x: roundCentimetres(room?.centroid.x),
    y: roundCentimetres(room?.centroid.y),
  });
  const placedRoom =
    project.rooms.find(
      (item) =>
        item.floorId === activeFloorId && pointInPolygon(placed, item.polygon),
    ) ?? room;
  const casingTopMm = Math.round(
    (placedRoom ? ceilingHeightAt(project, placedRoom, placed) : finishedTopM) *
      1000,
  );
  const close = () => useProjectStore.setState({ pillarDialog: false });
  return (
    <div className="sfondo-dialogo">
      <section
        className="dialogo"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pillar-title"
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          close();
        }}
      >
        <div className="testata-dialogo">
          <h2 id="pillar-title">Aggiungi {noun}</h2>
          <button
            className="bottone tenue"
            aria-label={`Chiudi ${noun}`}
            onClick={close}
          >
            ×
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            commit((p) =>
              addPillar(p, activeFloorId, {
                ...(beam
                  ? { kind: "beam" as const }
                  : casing
                    ? { kind: "drywall" as const }
                    : {}),
                position: {
                  x: numberFromForm(d.get("x")),
                  y: numberFromForm(d.get("y")),
                },
                rotation: (numberFromForm(d.get("rotation")) * Math.PI) / 180,
                widthMm: numberFromForm(d.get("width")),
                depthMm: numberFromForm(d.get("depth")),
                heightMm: numberFromForm(d.get("height")),
              }),
            );
            const state = useProjectStore.getState();
            if (!state.error) {
              const pillar = state.project?.pillars?.at(-1);
              if (pillar) state.select({ kind: "device", id: pillar.id });
              close();
            }
          }}
        >
          {[
            { name: "width", label: `Larghezza ${noun} (mm)`, value: 300 },
            {
              name: "depth",
              label: `Profondità ${noun} (mm)`,
              value: beam ? 3000 : 300,
            },
            beam
              ? {
                  name: "height",
                  label: "Spessore sotto il controsoffitto (mm)",
                  value: 300,
                }
              : casing
                ? {
                    name: "height",
                    label: "Altezza finto pilastro (mm)",
                    value: casingTopMm,
                    // La quota segue X/Y: si rimonta il campo col nuovo default.
                    key: `height-${casingTopMm}`,
                  }
                : {
                    name: "height",
                    label: "Altezza pilastro (mm)",
                    value:
                      (room?.heightM ??
                        project.projectSettings.defaultHeightM) * 1000,
                  },
            // Centesimi di metro: il centro stanza arriva con il rumore del
            // calcolo e non va mostrato come 2,3499999999999996.
            {
              name: "x",
              label: `Posizione X ${noun} (m)`,
              value: placed.x,
              onValueChange: (value: number) =>
                Number.isFinite(value) &&
                setPlaced((current) => ({ ...current, x: value })),
            },
            {
              name: "y",
              label: `Posizione Y ${noun} (m)`,
              value: placed.y,
              onValueChange: (value: number) =>
                Number.isFinite(value) &&
                setPlaced((current) => ({ ...current, y: value })),
            },
            {
              name: "rotation",
              label: `Orientamento ${noun} (gradi)`,
              value: 0,
            },
          ].map(({ name, label, value, key, onValueChange }) =>
            /\((m|mm|cm)\)$/.test(label) ? (
              <LengthInput
                key={key ?? name}
                label={label.replace(/ \((m|mm|cm)\)$/, "")}
                baseUnit={
                  label.endsWith("(mm)")
                    ? "mm"
                    : label.endsWith("(cm)")
                      ? "cm"
                      : "m"
                }
                name={name}
                aria-label={label}
                step="any"
                defaultValue={value}
                onValueChange={onValueChange}
                required
              />
            ) : (
              <label className="campo" key={name}>
                <span>{label}</span>
                <input
                  type="number"
                  name={name}
                  aria-label={label}
                  step="any"
                  defaultValue={value}
                  required
                />
              </label>
            ),
          )}
          <p className="nota">
            {beam
              ? "La trave parte dalla faccia del controsoffitto (o dal solaio se assente): bocchette e plenum al suo interno sono incassati e non generano interferenze."
              : casing
                ? "Finto pilastro in cartongesso: pannelli perimetrali da 12,5 mm; l'interno è un vuoto, i flessibili ci corrono senza ostacoli. La superficie occupata è sottratta alla superficie utile."
                : "Ingombro reale in 2D e 3D; superficie occupata sottratta alla superficie interna utile."}
          </p>
          <div className="azioni">
            <button className="bottone tenue" type="button" onClick={close}>
              Annulla
            </button>
            <button className="bottone pieno" type="submit">
              Inserisci {noun}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
