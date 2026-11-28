"use client";
import { LengthInput } from "./LengthInput";
import { useProjectStore } from "@/stores/project-store";
import { useShallow } from "zustand/react/shallow";
import { addPillar } from "@/domain/geometry/pillars";
import { ceilingHeightAt } from "@/domain/geometry/ceilings";
import { numberFromForm } from "@/utils/format";

/** Tre decimali: un centimetro in metri, senza il rumore del calcolo. */
const roundCentimetres = (value: number | undefined) =>
  value === undefined ? 0 : Number(value.toFixed(3));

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
  const finishedTopM = room
    ? ceilingHeightAt(project, room, room.centroid)
    : project.projectSettings.defaultHeightM;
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
            ["width", `Larghezza ${noun} (mm)`, 300],
            ["depth", `Profondità ${noun} (mm)`, beam ? 3000 : 300],
            beam
              ? ["height", "Spessore sotto il controsoffitto (mm)", 300]
              : casing
                ? ["height", "Altezza finto pilastro (mm)", finishedTopM * 1000]
                : [
                    "height",
                    "Altezza pilastro (mm)",
                    (room?.heightM ?? project.projectSettings.defaultHeightM) *
                      1000,
                  ],
            // Centesimi di metro: il centro stanza arriva con il rumore del
            // calcolo e non va mostrato come 2,3499999999999996.
            ["x", `Posizione X ${noun} (m)`, roundCentimetres(room?.centroid.x)],
            ["y", `Posizione Y ${noun} (m)`, roundCentimetres(room?.centroid.y)],
            ["rotation", `Orientamento ${noun} (gradi)`, 0],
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
                aria-label={String(label)}
                step="any"
                defaultValue={value}
                required
              />
            ) : (
              <label className="campo" key={name}>
                <span>{label}</span>
                <input
                  type="number"
                  name={String(name)}
                  aria-label={String(label)}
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
