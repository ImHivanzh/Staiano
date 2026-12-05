"use client";
import { LengthInput } from "../LengthInput";
import type { Project } from "@/schemas/project";
import { useProjectStore } from "@/stores/project-store";
import { numberFromForm } from "@/utils/format";
import { removeSelection } from "@/domain/geometry/selection";
import {
  beamCasingTooThin,
  casingTooThin,
  isHollowBeam,
} from "@/domain/geometry/pillars";

import { PlenumProperties } from "./PlenumProperties";
import { ductedMachineElevationM } from "@/domain/ducted/machine";
import { fanCoilVerticalSizeMm } from "@/domain/fan-coils/placement";

export function StructuralProperties({
  project,
  id,
}: {
  project: Project;
  id: string;
}) {
  const commit = useProjectStore((state) => state.commit);
  const plenum = project.plenums.find((pl) => pl.id === id);
  const pillar = project.pillars?.find((c) => c.id === id);
  const system = project.hvacSystems.find(
    (s) => s.type === "ducted" && s.indoorUnits.some((u) => u.id === id),
  );
  const machine = system?.indoorUnits.find((u) => u.id === id);
  const fanCoil = system?.fanCoilId
    ? project.fanCoils?.find((u) => u.id === system.fanCoilId)
    : undefined;
  const machineElevation =
    machine && system
      ? ductedMachineElevationM(project, system, machine)
      : null;
  const item = plenum ?? pillar ?? machine;
  if (!item) return null;
  if (plenum) return <PlenumProperties project={project} id={id} />;
  const heightLabel =
    pillar?.kind === "beam"
      ? "Spessore sotto il controsoffitto (mm)"
      : "Altezza (mm)";
  return (
    <div className="corpo-proprieta">
      <h3>
        {plenum
          ? "Plenum dedicato"
          : pillar
            ? isHollowBeam(pillar)
              ? "Falsa trave"
              : pillar.kind === "beam"
                ? "Trave"
                : pillar.kind === "drywall"
                  ? "Finto pilastro"
                  : "Pilastro"
            : "Macchina canalizzata"}
      </h3>
      {system && project.rooms.find((room) => room.id === machine?.roomId) && (
        <button
          className="bottone chiara"
          onClick={() =>
            system.installationId &&
            useProjectStore
              .getState()
              .openInstallationPlan(system.installationId)
          }
        >
          Configura sulla planimetria 2D
        </button>
      )}
      <form
        key={`${id}-${item.position.x}-${item.position.y}-${item.rotation}-${item.widthMm}-${item.heightMm}-${item.depthMm}-${machineElevation ?? ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const elevation = numberFromForm(data.get("elevation"));
          const patch = {
            position: {
              x: numberFromForm(data.get("x")),
              y: numberFromForm(data.get("y")),
            },
            rotation: (numberFromForm(data.get("rotation")) * Math.PI) / 180,
            widthMm: machine
              ? machine.widthMm
              : numberFromForm(data.get("width")),
            heightMm: machine
              ? machine.heightMm
              : numberFromForm(data.get("height")),
            depthMm: machine
              ? machine.depthMm
              : numberFromForm(data.get("depth")),
          };
          if (
            pillar &&
            isHollowBeam(pillar) &&
            beamCasingTooThin(patch.depthMm, patch.heightMm)
          ) {
            useProjectStore
              .getState()
              .setError(
                "La falsa trave deve avere sezione e altezza maggiori di 25 mm.",
              );
            return;
          }
          if (
            pillar?.kind === "drywall" &&
            casingTooThin(patch.widthMm, patch.depthMm)
          ) {
            useProjectStore
              .getState()
              .setError("Il finto pilastro deve essere più largo di 25 mm.");
            return;
          }
          // Cambiare l'ingombro di un contorno disegnato lo riporta al rettangolo:
          // il contorno non si allarga a mano, si ridisegna.
          const reshape =
            patch.widthMm !== item.widthMm || patch.depthMm !== item.depthMm;
          commit((p) => ({
            ...p,
            pillars: p.pillars?.map((c) => {
              if (c.id !== id) return c;
              if (!reshape || !c.profile) return { ...c, ...patch };
              const box = { ...c };
              delete box.profile;
              return { ...box, ...patch };
            }),
            hvacSystems: p.hvacSystems.map((s) => ({
              ...s,
              indoorUnits: s.indoorUnits.map((u) =>
                u.id === id
                  ? {
                      ...u,
                      ...patch,
                      ...(machine && !fanCoil && Number.isFinite(elevation)
                        ? { elevationOverrideM: elevation }
                        : {}),
                    }
                  : u,
              ),
            })),
            fanCoils:
              machine && fanCoil && Number.isFinite(elevation)
                ? p.fanCoils?.map((u) =>
                    u.id === fanCoil.id
                      ? {
                          ...u,
                          // A soffitto la quota del ventilconvettore è la faccia
                          // inferiore: il centro sta mezzo spessore più su.
                          elevationM:
                            u.mounting === "ceiling"
                              ? elevation - fanCoilVerticalSizeMm(u) / 2000
                              : elevation,
                        }
                      : u,
                  )
                : p.fanCoils,
          }));
        }}
      >
        <fieldset disabled={item.locked}>
          {[
            ["x", "Posizione X (m)", item.position.x],
            ["y", "Posizione Y (m)", item.position.y],
            [
              "rotation",
              "Orientamento (gradi)",
              (item.rotation * 180) / Math.PI,
            ],
            ["width", "Larghezza (mm)", item.widthMm],
            ["height", heightLabel, item.heightMm],
            ["depth", "Profondità (mm)", item.depthMm],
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
                disabled={
                  !!machine &&
                  ["width", "height", "depth"].includes(String(name))
                }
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
                  disabled={
                    !!machine &&
                    ["width", "height", "depth"].includes(String(name))
                  }
                />
              </label>
            ),
          )}
          {machine && (
            <LengthInput
              label="Quota centro macchina"
              baseUnit="m"
              name="elevation"
              aria-label="Quota centro macchina"
              step="any"
              defaultValue={machineElevation ?? 2}
              required
            />
          )}
          <button className="bottone chiara" type="submit">
            Applica oggetto
          </button>
        </fieldset>
      </form>
      <button
        className="bottone piccolo tenue"
        disabled={item.locked}
        onClick={() =>
          commit((p) => removeSelection(p, [{ kind: "device", id }]))
        }
      >
        Elimina oggetto
      </button>
    </div>
  );
}
