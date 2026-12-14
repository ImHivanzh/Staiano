"use client";
import type { Project } from "@/schemas/project";
import { useProjectStore } from "@/stores/project-store";
import { ComponentColorField } from "./ComponentColorField";
import { withElementLocked } from "./elementLock";
import { RadiatorFinishes } from "./RadiatorFinishes";
import { TerminalEditForm } from "./TerminalEditForm";

/**
 * Parametri rapidi per l'elemento selezionato, da mostrare dentro il comando
 * in vista (barra 3D, menu azioni 2D): blocco, colore di presentazione,
 * finiture radiatore e — solo dove non esiste già un form inline — il form
 * della bocchetta. Nulla qui modifica il modello dati oltre a `locked` e
 * `componentColors`, le stesse preferenze già esposte dal pannello Proprietà.
 */
export function DeviceQuickPanel({
  project,
  id,
  includeTerminalForm = false,
}: {
  project: Project;
  id: string;
  includeTerminalForm?: boolean;
}) {
  const commit = useProjectStore((state) => state.commit);
  const readOnly = useProjectStore((state) => state.readOnly);
  const radiator = project.radiators.find((r) => r.id === id);
  const terminal = project.airTerminals.find((t) => t.id === id);
  // Stessa lista di `selectedObject` in Properties.tsx, senza i muri: per
  // ogni collezione qui sotto il rendering 3D registra `sketchupId`, quindi
  // il colore personalizzato è reale (controller in ComponentColorController).
  const device = [
    ...(project.fanCoils ?? []),
    ...(project.wallControls ?? []),
    ...(project.hydronicSystems?.map((s) => s.outdoorUnit) ?? []),
    ...project.hvacSystems.flatMap((s) =>
      s.outdoorUnit ? [s.outdoorUnit] : [],
    ),
    ...project.plenums,
    ...(project.pillars ?? []),
    ...project.hvacSystems.flatMap((s) => s.indoorUnits),
  ].find((o) => o.id === id);
  const element = radiator ?? terminal ?? device;
  if (!element) return null;
  return (
    <div>
      <label className="campo">
        <span>
          <input
            type="checkbox"
            checked={element.locked}
            disabled={readOnly}
            onChange={(e) =>
              commit((p) => withElementLocked(p, id, e.target.checked))
            }
          />{" "}
          Blocca elemento
        </span>
      </label>
      <ComponentColorField id={id} locked={element.locked} />
      {radiator && <RadiatorFinishes device={radiator} />}
      {includeTerminalForm && terminal && (
        <TerminalEditForm project={project} id={id} />
      )}
    </div>
  );
}
