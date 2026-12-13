import type { Project } from "@/schemas/project";
import {
  modulePlenums,
  syncAttachedPlenums,
} from "../ducted/attached-plenums";
import { linearRunMembers } from "../air-terminals/linear-run";
import { editOperatorTerminal } from "../air-terminals/operator";
import { moveHydronicOutdoorUnit } from "../hydronic/apply";
import { moveHvacOutdoorUnit } from "../air-conditioning/outdoor";
import { movePlacedDevice } from "./move-device";

/**
 * Gira di 180° il solo plenum della bocchetta, lasciando ferma la bocchetta:
 * il corpo è simmetrico e il collare passa sulla faccia opposta. Il plenum
 * diventa manuale, così la sincronizzazione non riporta l'angolo di catalogo.
 * Il plenum della macchina non si gira da solo: segue la macchina.
 */
export function rotatePlenum180(project: Project, id: string): Project {
  const plenum = project.plenums.find((item) => item.id === id);
  if (!plenum) return project;
  if (plenum.locked) throw new Error("Sblocca il plenum prima di ruotarlo.");
  const terminal = project.airTerminals.find(
    (item) => item.id === plenum.attachmentId,
  );
  if (!terminal)
    throw new Error(
      "Il plenum della macchina segue la macchina: ruota la macchina, non il plenum.",
    );
  // Punto composto: gli stacchi sono del corpo intero, quindi girano tutti i
  // plenums dei moduli, non solo quello cliccato.
  const group = modulePlenums(project, plenum);
  if (group.some((item) => item.locked))
    throw new Error("Sblocca i plenum del punto prima di ruotarli.");
  const turned = (item: (typeof group)[number]) => ({
    ...item,
    rotation: item.rotation + Math.PI,
    rotationOffset: (item.rotationOffset ?? 0) + Math.PI,
    status: "manual" as const,
  });
  return syncAttachedPlenums(
    {
      ...project,
      plenums: project.plenums.map((item) =>
        group.some((member) => member.id === item.id) ? turned(item) : item,
      ),
    },
    project,
  );
}

export function rotateDevice90(project: Project, id: string): Project {
  const terminal = project.airTerminals.find((t) => t.id === id);
  const linked = project.plenums.find((p) => p.id === id && p.attachmentId);
  if (linked?.locked) throw new Error("Sblocca il plenum prima di ruotarlo.");
  // La proposta segue il proprietario; un plenum già posizionato ruota da solo.
  if (linked && linked.status === "proposed")
    return rotateDevice90(project, linked.attachmentId!);
  // Un plenum della macchina non ha un proprietario diretto: ruotarlo significa
  // ruotare la macchina stessa, così corpo, etichette e stacchi restano solidali.
  const machinePlenum = project.plenums.find(
    (p) => p.id === id && p.attachmentId === undefined && p.systemId,
  );
  if (machinePlenum) {
    if (machinePlenum.locked)
      throw new Error("Sblocca il plenum prima di ruotarlo.");
    const owner = project.hvacSystems.find(
      (s) => s.id === machinePlenum.systemId && s.type === "ducted",
    )?.indoorUnits[0];
    if (owner) return rotateDevice90(project, owner.id);
  }
  const pump = project.hydronicSystems?.find((s) => s.outdoorUnit.id === id);
  if (pump)
    return moveHydronicOutdoorUnit(project, id, {
      rotation: pump.outdoorUnit.rotation + Math.PI / 2,
    });
  const outdoor = project.hvacSystems.find(
    (s) => s.outdoorUnit?.id === id,
  )?.outdoorUnit;
  if (outdoor)
    return moveHvacOutdoorUnit(project, id, {
      rotation: outdoor.rotation + Math.PI / 2,
    });
  // Comando a parete: ruotarlo di 90° lo lascerebbe perpendicolare nel muro.
  // Lo riposiamo sul muro più vicino alla posa attuale (stessa logica del
  // trascinamento in pianta), conservando quota e stanza.
  const control = project.wallControls?.find((c) => c.id === id);
  if (control) {
    if (control.locked) throw new Error("Sblocca il comando prima di ruotarlo.");
    return movePlacedDevice(project, id, control.position);
  }
  if (terminal) {
    if (linearRunMembers(project, terminal).some((t) => t.locked))
      throw new Error("Sblocca la bocchetta prima di ruotarla.");
    return syncAttachedPlenums(
      editOperatorTerminal(project, id, {
        rotation: terminal.rotation + Math.PI / 2,
      }),
    );
  }
  const rotate = <T extends { id: string; rotation: number; locked?: boolean }>(
    item: T,
  ): T => {
    if (item.id !== id) return item;
    if (item.locked) throw new Error("Sblocca l’elemento prima di ruotarlo.");
    return { ...item, rotation: (item.rotation + Math.PI / 2) % (2 * Math.PI) };
  };
  return syncAttachedPlenums(
    {
      ...project,
      radiators: project.radiators.map(rotate),
      fanCoils: project.fanCoils?.map(rotate),
      // I plenum agganciati seguono il titolare nella sincronizzazione: ruotarli
      // anche qui applicherebbe due volte lo stesso angolo.
      plenums: project.plenums.map((plenum) =>
        plenum.attachmentId ? plenum : rotate(plenum),
      ),
      pillars: project.pillars?.map(rotate),
      hvacSystems: project.hvacSystems.map((s) => ({
        ...s,
        indoorUnits: s.indoorUnits.map(rotate),
        outdoorUnit: s.outdoorUnit ? rotate(s.outdoorUnit) : s.outdoorUnit,
      })),
      hydronicSystems: project.hydronicSystems?.map((s) => ({
        ...s,
        outdoorUnit: rotate(s.outdoorUnit),
      })),
    },
    project,
  );
}
