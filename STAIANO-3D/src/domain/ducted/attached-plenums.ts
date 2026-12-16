import type { Plenum, Point, Project } from "@/schemas/project";
import { linearRunMembers } from "../air-terminals/linear-run";
import { newId } from "../project";
import { roomCeilingHeightM } from "../air-conditioning/elevation";
import { roofHeightAt, directCeilingElevationM } from "../geometry/ceilings";
import {
  defaultTerminalPlenumSpecification,
  resolveTerminalAccessorySpecification,
  terminalPlenumBody,
  terminalPlenumConnections,
} from "../air-terminals/commercial-bom";
import {
  TRAPEZOIDAL_PLENUM_MM,
  isTrapezoidalPlenumFamily,
  trapezoidalNeckMm,
  usesTrapezoidalDrawing,
  usesTrapezoidalPlenumBody,
} from "../air-terminals/trapezoidal-plenum";
import {
  addMachinePlenum,
  machinePlenum,
  machinePlenums,
  placedPlenumGeometry,
  plenumMachineUnit,
} from "./placement";
import { calculatePlenum } from "./plenum";
import { defaultPlenumMaterial } from "./plenum-material";
import { ductedMachineElevationM, ductedMachineForDevice } from "./machine";
import { ensureFanCoilAirSystem } from "../fan-coils/air";
import {
  fanCoilProductAtVersion,
  isDuctedFanCoil,
} from "../catalogs/fan-coils";
import {
  airTerminalFaceWidthMm,
  airTerminalRenderDepthMm,
} from "../air-terminals/geometry";
import {
  DRYWALL_PANEL_M,
  casingAt,
  pillarFootprint,
} from "../geometry/pillars";
import { lineIntersection, onSegment } from "../geometry/primitives";
import { drywallSideForRoom } from "../geometry/drywall-sides";
import { flexibleDuctOuterRadiusM } from "../catalogs/flexible-ducts";

export function insertPlenum(
  project: Project,
  roomId: string,
  position: Point,
): Project {
  const room = project.rooms.find((r) => r.id === roomId);
  if (!room) throw new Error("Inserisci il plenum in una stanza.");
  return {
    ...project,
    plenums: [
      ...project.plenums,
      {
        id: newId(),
        systemId: null,
        attachmentId: null,
        use: "supply",
        floorId: room.floorId,
        roomId,
        position,
        rotation: 0,
        widthMm: 600,
        heightMm: 200,
        depthMm: 200,
        // +0.2: il flessibile (raggio ~0,1 m) parte dall'asse del plenum e deve restare sopra il controsoffitto.
        elevationM: roomCeilingHeightM(room) + 0.2,
        portCount: 1,
        portDiameterMm: 160,
        material: defaultPlenumMaterial("supply"),
        status: "manual",
        locked: false,
        designSettings: null,
        model: "Plenum su misura",
      },
    ],
  };
}

/** Ventilconvettore senza distribuzione aria: plenum libero già collegato alla macchina. */
export function addFanCoilPlenum(project: Project, fanCoilId: string): Project {
  const unit = project.fanCoils?.find((item) => item.id === fanCoilId);
  if (!unit) throw new Error("Clicca un ventilconvettore configurato.");
  const free = insertPlenum(project, unit.roomId, unit.position);
  const id = free.plenums.at(-1)!.id;
  // Lo stacco esce dal lato opposto alla macchina: il default ("rear") guarda il ventilconvettore.
  return connectPlenum(
    {
      ...free,
      plenums: free.plenums.map((p) =>
        p.id === id ? { ...p, connectionPosition: "front" as const } : p,
      ),
    },
    id,
    fanCoilId,
  );
}

/** Plenum creato cliccando una macchina canalizzata o un ventilconvettore canalizzabile. */
export function addPlenumOnMachine(
  project: Project,
  machineId: string,
): Project {
  const ducted = ductedMachineForDevice(project, machineId);
  const fanCoilId =
    ducted?.system.fanCoilId ??
    (!ducted && project.fanCoils?.some((unit) => unit.id === machineId)
      ? machineId
      : undefined);
  // Senza attacco dichiarato il percorso macchina non può proporre il plenum
  // (né di mandata né di ripresa): il ventilconvettore usa allora la propria bocca.
  if (fanCoilId && !ducted?.system.genericMachine?.dischargeConnection)
    return addFanCoilPlenum(project, fanCoilId);
  return addMachinePlenum(project, machineId);
}

/**
 * Plenum della bocchetta come elemento autonomo: nasce con le misure di
 * catalogo del terminale ma è un corpo separato, con posizione, rotazione,
 * materiale e stacchi propri. Il collegamento resta l'unico legame.
 */
export function addTerminalPlenum(
  project: Project,
  terminalId: string,
): Project {
  const terminal = project.airTerminals.find((t) => t.id === terminalId);
  if (!terminal)
    throw new Error(
      "Clicca una bocchetta configurata per creare il suo plenum.",
    );
  if (terminal.locked)
    throw new Error("Sblocca la bocchetta prima di aggiungere il plenum.");
  if (
    project.plenums.some(
      (p) =>
        p.attachmentId === terminal.id || p.directTerminalId === terminal.id,
    )
  )
    throw new Error("La bocchetta ha già un plenum collegato.");
  // Bocchetta modulare: ogni pezzo del modulo riceve il suo plenum, come se fosse singolo.
  const targets = linearRunMembers(project, terminal).filter(
    (t) =>
      t.id === terminal.id ||
      (!t.locked &&
        !project.plenums.some(
          (p) => p.attachmentId === t.id || p.directTerminalId === t.id,
        )),
  );
  const created = new Map<string, Plenum>();
  for (const target of targets) {
    const body = catalogueTerminalPlenum(project, target);
    if (!body)
      throw new Error(
        "La bocchetta non ha un plenum di catalogo: verifica famiglia e misura nella scheda Bocchetta.",
      );
    created.set(target.id, { ...body, id: newId(), status: "proposed" });
  }
  return syncAttachedPlenums({
    ...project,
    plenums: [...project.plenums, ...created.values()],
    airTerminals: project.airTerminals.map((t) =>
      created.has(t.id) ? { ...t, plenumId: created.get(t.id)!.id } : t,
    ),
  });
}

export function connectPlenum(
  project: Project,
  plenumId: string,
  ownerId: string,
): Project {
  const fanCoil = project.fanCoils?.find((unit) => unit.id === ownerId);
  if (fanCoil && !ductedMachineForDevice(project, ownerId)) {
    if (
      !isDuctedFanCoil(
        fanCoilProductAtVersion(fanCoil.productId, fanCoil.catalogVersion),
      )
    )
      throw new Error("Il ventilconvettore non è canalizzabile.");
    if (fanCoil.locked)
      throw new Error("Sblocca gli elementi prima di collegarli.");
    project = ensureFanCoilAirSystem(project, ownerId).project;
  }
  const plenum = project.plenums.find((p) => p.id === plenumId);
  const terminal = project.airTerminals.find((t) => t.id === ownerId);
  const machine = ductedMachineForDevice(project, ownerId);
  const system = machine?.system;
  const owner = terminal ?? machine?.unit;
  if (!plenum || !owner || owner.floorId !== plenum.floorId)
    throw new Error(
      "Collega il plenum a una bocchetta o a una macchina sullo stesso piano.",
    );
  if (plenum.locked || owner.locked || machine?.locked)
    throw new Error("Sblocca gli elementi prima di collegarli.");
  if (
    terminal &&
    project.plenums.some(
      (p) =>
        p.id !== plenumId &&
        (p.attachmentId === terminal.id || p.directTerminalId === terminal.id),
    )
  )
    throw new Error("La bocchetta ha già un plenum collegato.");
  // La macchina ha al massimo due plenum, uno per lato: anche un plenum
  // storico (senza attachmentId) occupa il proprio lato. La ripresa non è
  // obbligatoria, ma il terzo plenum non si crea.
  let use = terminal ? terminal.use : plenum.use;
  if (!terminal) {
    const existing = machinePlenums(project, system!.id).filter(
      (item) => item.id !== plenumId,
    );
    if (existing.length >= 2)
      throw new Error("La macchina ha già i plenum di mandata e di ripresa.");
    if (existing.some((item) => item.use === use)) {
      const free = use === "supply" ? ("return" as const) : ("supply" as const);
      if (existing.some((item) => item.use === free))
        throw new Error("La macchina ha già i plenum di mandata e di ripresa.");
      use = free;
    }
  }
  const next: Project = {
    ...project,
    plenums: project.plenums.map((p) =>
      p.id === plenumId
        ? {
            ...p,
            attachmentId: owner.id,
            systemId: terminal ? terminal.systemId : system!.id,
            use,
            // Sulla macchina il plenum si appoggia esattamente alla bocca:
            // la posa si ricalcola dal titolare, non resta dove era stato messo.
            ...(!terminal
              ? {
                  widthMm: owner.widthMm,
                  heightMm: owner.heightMm,
                  status: "proposed" as const,
                }
              : {}),
          }
        : p,
    ),
    airTerminals: project.airTerminals.map((t) =>
      t.id === terminal?.id
        ? { ...t, plenumId }
        : t.plenumId === plenumId
          ? { ...t, plenumId: null }
          : t,
    ),
    ducts: project.ducts?.filter((d) => d.plenumId !== plenumId),
  };
  return syncAttachedPlenums(next);
}

export {
  directCeilingElevationM,
  directEffectiveElevationM,
} from "../geometry/ceilings";

/** Bocchetta montata direttamente sul corpo del plenum, senza flessibile. */
export function directPlenumTerminal(
  project: Project,
  plenum: Pick<Plenum, "directTerminalId">,
): Project["airTerminals"][number] | undefined {
  return plenum.directTerminalId
    ? project.airTerminals.find((t) => t.id === plenum.directTerminalId)
    : undefined;
}

/**
 * Monta una bocchetta sul corpo del plenum macchina: nessun flessibile, la
 * bocchetta segue il plenum e ne chiude la bocca. Il plenum prende una
 * dimensione che contiene il fronte della bocchetta.
 */
export function attachDirectTerminal(
  project: Project,
  plenumId: string,
  terminalId: string,
): Project {
  const plenum = project.plenums.find((p) => p.id === plenumId);
  if (!plenum) throw new Error("Plenum inesistente.");
  if (plenum.locked)
    throw new Error("Sblocca il plenum prima di collegare la bocchetta.");
  const system = project.hvacSystems.find(
    (s) =>
      s.id === plenum.systemId &&
      (plenum.attachmentId === undefined ||
        plenum.attachmentId === null ||
        s.indoorUnits.some((u) => u.id === plenum.attachmentId)),
  );
  const machine =
    system?.indoorUnits.find((u) => u.id === plenum.attachmentId) ??
    (plenum.attachmentId === undefined || plenum.attachmentId === null
      ? system?.indoorUnits[0]
      : undefined);
  if (!system || !machine)
    throw new Error("Il plenum deve essere collegato a una macchina.");
  const terminal = project.airTerminals.find((t) => t.id === terminalId);
  if (!terminal) throw new Error("Bocchetta inesistente.");
  if (terminal.locked)
    throw new Error("Sblocca la bocchetta prima di applicarla al plenum.");
  if (
    terminal.systemId !== plenum.systemId ||
    terminal.floorId !== plenum.floorId ||
    terminal.use !== plenum.use ||
    terminal.roomId !== plenum.roomId
  )
    throw new Error(
      "Scegli una bocchetta dello stesso impianto, piano, stanza e lato del plenum.",
    );
  const geometry = placedPlenumGeometry(project, plenum);
  const round = (value: number) => Math.ceil(value / 10) * 10;
  const width = round(
    Math.max(
      geometry?.bodyWidthMm ?? plenum.widthMm,
      airTerminalFaceWidthMm(terminal) + 40,
      200,
    ),
  );
  const height = round(
    Math.max(geometry?.bodyHeightMm ?? plenum.heightMm, 180),
  );
  const depth = round(
    Math.max(
      geometry?.totalDepthMm ?? plenum.depthMm,
      // La diretta sta sotto il plenum: la profondità del corpo deve
      // contenere il fronte in pianta (l'altezza di faccia), altrimenti
      // la bocchetta rientra nella macchina.
      terminal.heightMm + 160,
      240,
    ),
  );
  // Terminali che appartenevano a questo corpo e restano senza plenum: i loro
  // flessibili non possono restare appesi a un collegamento cancellato.
  const cleared = new Set(
    project.airTerminals
      .filter((t) => t.id !== terminal.id && t.plenumId === plenumId)
      .map((t) => t.id),
  );
  // La diretta esce dai branches: lo stacco salvato non deve contarla più,
  // altrimenti resta un collare fantasma (Ø di riserva) nel riepilogo.
  const branchesBefore = plenum.systemId
    ? calculatePlenum(project, plenum.systemId, plenum.use).branches
    : [];
  const nDirect = branchesBefore.filter((b) =>
    b.terminalIds.includes(terminal.id),
  ).length;
  const branchesAfterCount = branchesBefore.length - nDirect;
  const directPortCount =
    plenum.portCount != null
      ? Math.max(branchesAfterCount, plenum.portCount - nDirect)
      : null;
  const next: Project = {
    ...project,
    // Il plenum dedicato della bocchetta non serve più: il corpo è uno solo.
    plenums: project.plenums
      .filter((p) => p.attachmentId !== terminal.id)
      .map((p) => {
        if (p.id === plenumId)
          return {
            ...p,
            attachmentId: machine.id,
            directTerminalId: terminal.id,
            widthMm: width,
            heightMm: height,
            depthMm: depth,
            status: "manual" as const,
            ...(directPortCount != null
              ? directPortCount === 0
                ? { portCount: undefined, portDiameterMm: undefined }
                : { portCount: directPortCount }
              : {}),
          };
        if (p.directTerminalId === terminal.id)
          return { ...p, directTerminalId: null };
        return p;
      }),
    airTerminals: project.airTerminals.map((t) => {
      if (t.id === terminal.id) return { ...t, plenumId };
      return t.plenumId === plenumId && t.id !== terminal.id
        ? { ...t, plenumId: null }
        : t;
    }),
    ducts: (project.ducts ?? []).filter(
      (d) =>
        d.terminalId !== terminal.id &&
        !(d.terminalId && cleared.has(d.terminalId)),
    ),
  };
  return syncAttachedPlenums(next, project);
}

/** Stacca la bocchetta diretta: resta dov'è, senza flessibile. */
export function detachDirectTerminal(
  project: Project,
  plenumId: string,
): Project {
  const plenum = project.plenums.find((p) => p.id === plenumId);
  if (!plenum?.directTerminalId) return project;
  const terminalId = plenum.directTerminalId;
  const intermediate: Project = {
    ...project,
    plenums: project.plenums.map((p) =>
      p.id === plenumId ? { ...p, directTerminalId: null } : p,
    ),
    airTerminals: project.airTerminals.map((t) => {
      if (t.id !== terminalId || t.plenumId !== plenumId) return t;
      // Da diretta la quota wall era "faccia sotto il plenum": da libera
      // diventa centro wall (envelope ±altezza/2) con la sommità a filo
      // della faccia inferiore del plenum. Il solo +=profondità/2 lascerebbe
      // ~1 cm d'overlap quando altezza di faccia > profondità resa
      // (EDLS: 80 contro 60 mm), falsa collisione col plenum staccato.
      const plenumBottom =
        plenum.elevationM != null
          ? plenum.elevationM - plenum.heightMm / 2000
          : null;
      return {
        ...t,
        plenumId: null,
        elevationM:
          t.mounting === "wall" && t.elevationM != null
            ? plenumBottom != null
              ? plenumBottom - t.heightMm / 2000
              : t.elevationM + airTerminalRenderDepthMm(t) / 2000
            : t.elevationM,
      };
    }),
  };
  // Da libera la bocchetta torna branch: lo stacco salvato la riconta.
  // Anche il solo-sfilo (portCount azzerato all'attach) va ricalcolato:
  // saltare il passaggio lascerebbe il riepilogo al default inventato.
  if (plenum.systemId) {
    const branches = calculatePlenum(
      intermediate,
      plenum.systemId,
      plenum.use,
    ).branches;
    if (branches.length || plenum.portCount != null) {
      const count = Math.max(branches.length, plenum.portCount ?? 0);
      const diameters = branches.map((b) => b.diameterMm);
      const uniqueDiameters = new Set(diameters);
      const portDiameterMm =
        count === 0
          ? undefined
          : branches.length &&
              diameters.every((d) => d != null) &&
              uniqueDiameters.size === 1
            ? diameters[0]!
            : plenum.portDiameterMm;
      intermediate.plenums = intermediate.plenums.map((p) =>
        p.id === plenumId
          ? {
              ...p,
              portCount: count === 0 ? undefined : count,
              portDiameterMm,
            }
          : p,
      );
    }
  }
  return syncAttachedPlenums(intermediate, project);
}

type AttachmentOwner = {
  systemId: string | null;
  elevationM?: number | null;
  position: Point;
  rotation: number;
  roomId: string;
  floorId: string;
};

/** Bocchetta o macchina a cui il plenum è agganciato. */
function attachmentOwner(
  project: Project,
  plenum: Plenum,
): AttachmentOwner | undefined {
  if (plenum.attachmentId) {
    const terminal = project.airTerminals.find(
      (t) => t.id === plenum.attachmentId,
    );
    if (terminal) return terminal;
    const system = project.hvacSystems.find((s) =>
      s.indoorUnits.some((u) => u.id === plenum.attachmentId),
    );
    const unit = system?.indoorUnits.find((u) => u.id === plenum.attachmentId);
    if (unit)
      return {
        ...unit,
        systemId: system!.id,
        elevationM: ductedMachineElevationM(project, system!, unit),
      };
  }
  if (plenum.attachmentId !== undefined || !plenum.systemId) return undefined;
  const system = project.hvacSystems.find((s) => s.id === plenum.systemId);
  const unit = system?.indoorUnits[0];
  return unit
    ? {
        ...unit,
        systemId: system!.id,
        elevationM: ductedMachineElevationM(project, system!, unit),
      }
    : undefined;
}

/**
 * Riallineamento assiale. Invariante: la faccia del plenum agganciato a una
 * bocchetta sta a filo del dorso della bocchetta stessa; un offset assiale
 * oltre la posa di catalogo è uno stato sganciato da correggere, non un
 * distacco scelto. Decisione fissata: anche un offset legacy intenzionale
 * oltre catalogo viene riallineato in silenzio (la perdita è dichiarata qui
 * e nel test dedicato). Solo chi è più lontano del catalogo si muove, e mai
 * oltre la posa di catalogo: distacchi più vicini, offset laterale, quota,
 * rotazione e misure salvate restano.
 */
function realignAxiallyDetachedPlenums(project: Project): Project {
  const realigned = new Set<string>();
  const plenums = project.plenums.map((plenum) => {
    if (!plenum.attachmentId || plenum.directTerminalId || plenum.locked)
      return plenum;
    const terminal = project.airTerminals.find(
      (t) => t.id === plenum.attachmentId,
    );
    if (!terminal || terminal.mounting !== "wall") return plenum;
    if (usesTrapezoidalPlenumBody(plenum, terminal)) return plenum;
    const catalogue = attachedPlenumPose(project, plenum);
    if (!catalogue) return plenum;
    const dx = catalogue.position.x - terminal.position.x;
    const dy = catalogue.position.y - terminal.position.y;
    const length = Math.hypot(dx, dy);
    if (length < 1e-6) return plenum;
    const axis = { x: dx / length, y: dy / length };
    const axialCatalogue = dx * axis.x + dy * axis.y;
    const axialCurrent =
      (plenum.position.x - terminal.position.x) * axis.x +
      (plenum.position.y - terminal.position.y) * axis.y;
    if (axialCurrent <= axialCatalogue + 0.01) return plenum;
    const shift = axialCurrent - axialCatalogue;
    realigned.add(plenum.id);
    return {
      ...plenum,
      position: {
        x: plenum.position.x - axis.x * shift,
        y: plenum.position.y - axis.y * shift,
      },
    };
  });
  if (!realigned.size) return project;
  // Stacchi spostati: i flessibili congelati calcolati valgono per la posa
  // vecchia e tornano da calcolare, come già fa la fit nel cavedio.
  return {
    ...project,
    plenums,
    ducts: reopenRoutesOfMovedPlenums(project, realigned),
  };
}

/** Posa del plenum che segue il titolare conservando il distacco salvato. */
export function followAttachmentPose(
  plenum: Pick<Plenum, "position" | "rotation">,
  previous: Pick<AttachmentOwner, "position" | "rotation">,
  owner: Pick<AttachmentOwner, "position" | "rotation">,
): Pick<Plenum, "position" | "rotation"> {
  const angle = owner.rotation - previous.rotation;
  const dx = plenum.position.x - previous.position.x;
  const dy = plenum.position.y - previous.position.y;
  return {
    rotation: plenum.rotation + angle,
    position: {
      x: owner.position.x + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: owner.position.y + dx * Math.sin(angle) + dy * Math.cos(angle),
    },
  };
}

/**
 * Plenums del punto composto: un modulo è un solo corpo, quindi le proprietà
 * degli stacchi valgono per tutti i plenums dei suoi moduli, non solo per
 * quello selezionato.
 */
export function modulePlenums(
  project: Project,
  plenum: Plenum,
): Project["plenums"] {
  const terminal = project.airTerminals.find(
    (t) => t.id === plenum.attachmentId,
  );
  if (!terminal) return [plenum];
  const members = new Set(linearRunMembers(project, terminal).map((t) => t.id));
  return project.plenums.filter(
    (item) => item.attachmentId && members.has(item.attachmentId),
  );
}

/** Lati macchina (sistema e uso) il cui plenum è stato eliminato. */
export function removedMachineSides(
  project: Project,
  previous: Project,
): Set<string> {
  return new Set(
    previous.plenums
      .filter(
        (pl) =>
          pl.systemId &&
          !project.plenums.some((p) => p.id === pl.id) &&
          !previous.airTerminals.some((t) => t.id === pl.attachmentId),
      )
      .map((pl) => `${pl.systemId}:${pl.use}`),
  );
}

/** Recompute attachment poses from their owner at every command and 3D preview. */
export function syncAttachedPlenums(
  project: Project,
  previous?: Project,
  removedSides?: ReadonlySet<string>,
): Project {
  // Corpo manuale che seguiva la scheda precedente: se larghezza/altezza
  // salvate coincidono con terminalPlenumBody(spec) del terminale in
  // `previous` (varianti legacy/mounting incluse), il cambio di bocchetta
  // aggiorna la faccia alla scheda corrente. La profondità resta quella
  // salvata (scelta dell'operatore, es. PL20 500 contro i 200 di tabella);
  // quote di faccia custom (divergenti dalla spec precedente) restano sue.
  // Senza `previous` niente invenzioni.
  const followedSpecBody = (plenum: Plenum) => {
    if (!previous || plenum.status === "proposed") return null;
    const terminal = project.airTerminals.find(
      (t) => t.id === plenum.attachmentId,
    );
    if (
      !terminal ||
      terminal.mounting === "ceiling" ||
      usesTrapezoidalPlenumBody(plenum, terminal)
    )
      return null;
    const spec =
      resolveTerminalAccessorySpecification(terminal)?.plenum ??
      defaultTerminalPlenumSpecification(terminal);
    if (!spec?.lengthMm || !spec.widthMm || !spec.heightMm) return null;
    const prevTerminal = previous.airTerminals.find(
      (t) => t.id === terminal.id,
    );
    if (!prevTerminal) return null;
    const prevSpec =
      resolveTerminalAccessorySpecification(prevTerminal)?.plenum ??
      defaultTerminalPlenumSpecification(prevTerminal);
    if (!prevSpec?.lengthMm || !prevSpec.widthMm || !prevSpec.heightMm)
      return null;
    const prevSizes = {
      lengthMm: prevSpec.lengthMm,
      widthMm: prevSpec.widthMm,
      heightMm: prevSpec.heightMm,
    };
    const followed = [false, true].some((legacy) =>
      [
        prevTerminal,
        { ...prevTerminal, mounting: "ceiling" as const },
        { ...prevTerminal, mounting: "wall" as const },
      ].some((candidate) => {
        const body = terminalPlenumBody(candidate, prevSizes, legacy);
        return (
          plenum.widthMm === body.widthMm &&
          plenum.heightMm === body.heightMm
        );
      }),
    );
    if (!followed) return null;
    const body = terminalPlenumBody(terminal, {
      lengthMm: spec.lengthMm,
      widthMm: spec.widthMm,
      heightMm: spec.heightMm,
    });
    return { widthMm: body.widthMm, heightMm: body.heightMm };
  };
  const plenums = project.plenums
    .flatMap((plenum): Plenum[] => {
      const saved = previous?.plenums.find((p) => p.id === plenum.id);
      const oldOwner = saved ? attachmentOwner(previous!, saved) : undefined;
      const owner = attachmentOwner(project, plenum);
      // Bocchetta applicata direttamente: il corpo resta ancorato alla macchina,
      // la posa della bocchetta si calcola in fondo, insieme a quella del corpo.
      if (plenum.directTerminalId) {
        const direct = project.airTerminals.find(
          (t) => t.id === plenum.directTerminalId,
        );
        if (!direct) return [{ ...plenum, directTerminalId: null }];
        // Macchina sparita: il corpo non ha più un attacco a cui stare.
        if (!owner) return [];
        return [
          {
            ...plenum,
            systemId: owner.systemId ?? plenum.systemId,
            roomId: owner.roomId,
            floorId: owner.floorId,
          },
        ];
      }
      // Bocchetta portata da soffitto a parete (o viceversa): il corpo si rifà
      // nella posa nuova e si riavvicina alla faccia. Il distacco scelto per la
      // vecchia posa non vale più: resta solo quello della posa nuova.
      const mountingOf = (owner: AttachmentOwner | undefined) =>
        (owner as (AttachmentOwner & { mounting?: string }) | undefined)
          ?.mounting;
      const mountingChanged =
        !!oldOwner &&
        !!owner &&
        mountingOf(owner) !== undefined &&
        mountingOf(oldOwner) !== mountingOf(owner);
      const terminalOwner =
        !!plenum.attachmentId &&
        project.airTerminals.some((t) => t.id === plenum.attachmentId);
      // Una bocchetta a soffitto ha sempre il plenum sopra di sé: la posa è un
      // vincolo geometrico, non un distacco scelto. Vale per proposed e manual,
      // per un progetto riaperto senza posa precedente e anche per un plenum
      // bloccato (il lock impedisce lo spostamento interattivo, non autorizza un
      // corpo staccato). Il corpo si ricentra sulla bocchetta con l'eventuale
      // sfalsamento del trapezio; misure e stacchi restano quelli dichiarati.
      const terminalOwnerBody = terminalOwner
        ? project.airTerminals.find((t) => t.id === plenum.attachmentId)
        : undefined;
      const ceilingPose =
        !!terminalOwnerBody &&
        !!owner &&
        terminalOwnerBody.mounting === "ceiling";
      // Il trapezio anche a parete ha la bocca in alto, non al centro del corpo:
      // la quota è un vincolo come a soffitto, altrimenti il corpo resta 42 mm
      // sopra la bocchetta e la bocca non tocca il diffusore.
      const trapezoidalWallPose =
        !!terminalOwnerBody &&
        !!owner &&
        terminalOwnerBody.mounting !== "ceiling" &&
        usesTrapezoidalPlenumBody(plenum, terminalOwnerBody);
      // Il plenum della macchina non ha un distacco scelto: la faccia di
      // aspirazione resta a filo della bocca macchina. Anche qui la posa si
      // ricalcola, così un progetto salvato con la profondità vecchia non resta
      // compenetrato nella macchina.
      const machinePose = !!plenum.attachmentId && !!owner && !terminalOwner;
      const fixedPose = ceilingPose || machinePose || trapezoidalWallPose;
      // Agganciato come il plenum della macchina: conserva il distacco scelto,
      // ma segue spostamenti e rotazioni del titolare. La sola proposta iniziale
      // usa la posa di catalogo calcolata qui sotto.
      if (
        saved &&
        oldOwner &&
        owner &&
        !mountingChanged &&
        !fixedPose &&
        (plenum.attachmentId === undefined ||
          !terminalOwner ||
          plenum.status !== "proposed")
      ) {
        const followed = followAttachmentPose(plenum, oldOwner, owner);
        const expected = followAttachmentPose(saved, oldOwner, owner);
        const already =
          Math.abs(plenum.rotation - expected.rotation) < 1e-3 &&
          Math.abs(plenum.position.x - expected.position.x) < 0.02 &&
          Math.abs(plenum.position.y - expected.position.y) < 0.02;
        const specFollowed = followedSpecBody(plenum);
        return [
          {
            ...plenum,
            systemId: owner.systemId,
            roomId: owner.roomId,
            floorId: owner.floorId,
            ...(already ? {} : followed),
            ...(specFollowed
              ? {
                  widthMm: specFollowed.widthMm,
                  heightMm: specFollowed.heightMm,
                }
              : {}),
            // Una quota modificata esplicitamente nel comando prevale sul seguito.
            ...(saved.elevationM != null &&
            plenum.elevationM === saved.elevationM &&
            oldOwner.elevationM != null &&
            owner.elevationM != null
              ? {
                  elevationM:
                    saved.elevationM + owner.elevationM - oldOwner.elevationM,
                }
              : {}),
          },
        ];
      }
      if (!plenum.attachmentId) return [plenum];
      if (
        !project.airTerminals.some((t) => t.id === plenum.attachmentId) &&
        !project.hvacSystems.some((s) =>
          s.indoorUnits.some((u) => u.id === plenum.attachmentId),
        )
      )
        return [];
      // Senza la posa precedente il plenum gia posizionato resta dov'e:
      // aggiorna solo il legame con il titolare.
      if (plenum.status !== "proposed" && !fixedPose && !mountingChanged) {
        const terminal = project.airTerminals.find(
          (t) => t.id === plenum.attachmentId,
        );
        const system = project.hvacSystems.find((s) =>
          s.indoorUnits.some((u) => u.id === plenum.attachmentId),
        );
        const owner =
          terminal ??
          system?.indoorUnits.find((u) => u.id === plenum.attachmentId);
        const specFollowed = followedSpecBody(plenum);
        return owner
          ? [
              {
                ...plenum,
                systemId: terminal ? terminal.systemId : (system?.id ?? null),
                floorId: owner.floorId,
                roomId: owner.roomId,
                ...(specFollowed
                  ? {
                      widthMm: specFollowed.widthMm,
                      heightMm: specFollowed.heightMm,
                    }
                  : {}),
              },
            ]
          : [];
      }
      // Gli stacchi scelti per la vecchia posa non valgono nella nuova: si torna a
      // quelli di catalogo (a parete «sopra», a soffitto «dietro»). Le misure
      // dichiarate dall'operatore restano invece sue.
      const placed = attachedPlenumPose(
        project,
        mountingChanged
          ? {
              ...plenum,
              connectionPosition: undefined,
              connectionPositions: undefined,
            }
          : plenum,
      );
      // Il plenum macchina si riallinea per non compenetrare la macchina, ma un
      // distacco di quota scelto dall'operatore (es. +30 mm) resta suo.
      const manualElevation =
        machinePose &&
        plenum.status === "manual" &&
        placed?.elevationM != null &&
        saved?.elevationM != null &&
        oldOwner?.elevationM != null &&
        plenum.elevationM === saved.elevationM
          ? saved.elevationM - oldOwner.elevationM
          : 0;
      // Una quota variata esplicitamente nel comando vince sulla posa automatica.
      const explicitElevation =
        machinePose &&
        plenum.status === "manual" &&
        saved?.elevationM != null &&
        plenum.elevationM != null &&
        plenum.elevationM !== saved.elevationM
          ? plenum.elevationM
          : undefined;
      return placed
        ? [
            {
              ...placed,
              ...(explicitElevation !== undefined
                ? { elevationM: explicitElevation }
                : manualElevation
                  ? { elevationM: placed.elevationM! + manualElevation }
                  : {}),
            },
          ]
        : [];
    })
    .map((plenum) => {
      // Un distacco scelto resta, ma il corpo non si stacca mai in verticale
      // dalla bocchetta a parete a cui è agganciato.
      const terminal = project.airTerminals.find(
        (t) => t.id === plenum.attachmentId,
      );
      return terminal?.mounting === "wall" &&
        !plenum.locked &&
        terminal.elevationM != null &&
        plenum.elevationM != null &&
        Math.abs(plenum.elevationM - terminal.elevationM) >
          (plenum.heightMm + (terminal.heightMm ?? 0)) / 2000
        ? {
            ...plenum,
            // Il trapezio a parete ha la bocca 42 mm sopra il centro del corpo.
            elevationM:
              attachedPlenumPose(project, plenum)?.elevationM ??
              terminal.elevationM,
          }
        : plenum;
    })
    .map((plenum) => {
      // Vincolo: il plenum della macchina resta attaccato alla macchina anche in
      // quota. Prima la quota seguiva il titolare solo quando nessun altro comando
      // l'aveva gia toccata (`plenum.elevationM === saved.elevationM`): se cambiava
      // l'altezza della stanza il corpo restava alla quota vecchia, cioe staccato
      // dalla macchina. Ora la quota si riprende sempre dal centro della macchina.
      // Un plenum posato a mano conserva la quota scelta (il distacco segue il
      // titolare nel primo passaggio); solo la proposta automatica si riallinea
      // sempre al centro della macchina.
      if (plenum.locked || plenum.status === "manual") return plenum;
      const system = project.hvacSystems.find((s) =>
        s.indoorUnits.some((u) => u.id === plenum.attachmentId),
      );
      const unit = system?.indoorUnits.find(
        (u) => u.id === plenum.attachmentId,
      );
      if (!system || !unit) return plenum;
      const elevationM = ductedMachineElevationM(project, system, unit);
      return Math.abs((plenum.elevationM ?? 0) - elevationM) > 1e-6
        ? { ...plenum, elevationM }
        : plenum;
    });
  const posed = { ...project, plenums };
  // Lato macchina eliminato in questa modifica: i rami non si ricreano,
  // altrimenti restano appesi nel vuoto.
  const removed =
    removedSides ??
    (previous ? removedMachineSides(project, previous) : new Set<string>());
  const directTerminalIds = new Set(
    plenums
      .map((plenum) => plenum.directTerminalId)
      .filter((id): id is string => !!id),
  );
  // Corpo macchina per i ricalcoli sotto: agganciato a un'unità interna, o
  // senza `attachmentId` ma con unità univocamente determinabile (una sola
  // interna nel sistema, vedi `plenumMachineUnit`). Un `attachmentId` da
  // bocchetta resta fuori, come prima.
  const machineBody = (plenum: Plenum) =>
    !plenum.directTerminalId &&
    !!plenum.systemId &&
    (plenum.attachmentId
      ? !project.airTerminals.some((t) => t.id === plenum.attachmentId) &&
        !!plenumMachineUnit(project, plenum)
      : !!plenumMachineUnit(project, plenum));
  // Il plenum della bocchetta si salva col corpo di catalogo: calculatePlenum legge
  // stacchi e diametro dal corpo salvato, senza questo passaggio il plenum macchina
  // resta con gli stacchi della misura vecchia.
  for (let i = 0; i < plenums.length; i++) {
    const plenum = plenums[i];
    if (plenum.locked || plenum.directTerminalId || !plenum.attachmentId)
      continue;
    const terminal = project.airTerminals.find(
      (t) => t.id === plenum.attachmentId,
    );
    if (!terminal) continue;
    const body = withCatalogueBody(project, plenum);
    // Rotazione del plenum terminale: deriva sempre dalla bocchetta (stessa
    // convenzione della posa proposta), mai dal valore salvato. La posizione
    // si corregge solo se il corpo sta dalla parte sbagliata della faccia.
    const rotation = terminal.rotation + (body.rotationOffset ?? 0);
    let position = body.position;
    if (terminal.mounting !== "ceiling") {
      const forward = { x: Math.sin(rotation), y: -Math.cos(rotation) };
      const dx = body.position.x - terminal.position.x;
      const dy = body.position.y - terminal.position.y;
      if (dx * forward.x + dy * forward.y < 0) {
        const distance = Math.hypot(dx, dy);
        position = {
          x: terminal.position.x + forward.x * distance,
          y: terminal.position.y + forward.y * distance,
        };
      }
    }
    plenums[i] =
      rotation === body.rotation && position === body.position
        ? body
        : { ...body, rotation, position };
  }
  for (let i = 0; i < plenums.length; i++) {
    const plenum = plenums[i];
    if (plenum.attachmentId === undefined && plenum.systemId)
      plenums[i] = machinePlenum(posed, plenum.systemId, plenum.use) ?? plenum;
  }
  // Un tubo per ogni stacco: il plenum macchina segue i rami in entrambe le
  // direzioni, nei limiti della sua larghezza. Se l'operatore ha dichiarato il
  // corpo (status "manual") il numero di stacchi resta suo.
  for (let i = 0; i < plenums.length; i++) {
    const body = plenums[i];
    if (body.locked || !machineBody(body)) continue;
    const branches = plenums
      .filter(
        (pl) =>
          pl.systemId === body.systemId &&
          pl.use === body.use &&
          project.airTerminals.some((t) => t.id === pl.attachmentId),
      )
      .reduce((sum, pl) => sum + (pl.portCount ?? 1), 0);
    const capacity = Math.max(
      1,
      Math.floor(body.widthMm / ((body.portDiameterMm ?? 160) + 30)),
    );
    // Un plenum senza stacchi non esiste: con zero rami resta uno.
    const wanted = Math.max(1, Math.min(branches, capacity));
    if (body.status !== "manual" && wanted !== (body.portCount ?? 1))
      plenums[i] = { ...body, portCount: wanted };
  }
  // Corpo comodo calcolato dagli stacchi: il plenum salvato prende larghezza,
  // altezza e profondità della geometria (transizione dalla bocca macchina), così
  // 3D, percorsi, collisioni e distinta leggono la stessa misura. La profondità
  // cresce verso valle: la posa resta ancorata alla faccia della macchina.
  // Due passate: senza raccordo macchina quotato la bocca è il corpo salvato,
  // quindi la misura nuova si rilegge una volta (passo di convergenza).
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    for (let i = 0; i < plenums.length; i++) {
      const plenum = plenums[i];
      if (plenum.locked || !machineBody(plenum)) continue;
      const geometry = placedPlenumGeometry(posed, plenum);
      if (
        !geometry?.bodyWidthMm ||
        !geometry.bodyHeightMm ||
        !geometry.totalDepthMm
      )
        continue;
      const width = geometry.bodyWidthMm;
      const height = geometry.bodyHeightMm;
      const depth = geometry.totalDepthMm;
      if (
        plenum.widthMm === width &&
        plenum.heightMm === height &&
        Math.abs(plenum.depthMm - depth) < 1e-6
      )
        continue;
      // Il corpo cresce verso valle, la faccia di aspirazione resta a filo
      // della macchina: il centro arretra/avanza di metà della differenza di
      // profondità. `delta` è già quella metà (mm/2000), non si divide ancora.
      const delta = (depth - plenum.depthMm) / 2000;
      plenum.position = {
        x: plenum.position.x - Math.sin(plenum.rotation) * delta,
        y: plenum.position.y + Math.cos(plenum.rotation) * delta,
      };
      plenums[i] = {
        ...plenum,
        widthMm: width,
        heightMm: height,
        depthMm: depth,
      };
      changed = true;
    }
    if (!changed) break;
  }
  const ducts = (project.ducts ?? [])
    .filter((d) => {
      // La bocchetta applicata al plenum non ha flessibile.
      if (d.terminalId && directTerminalIds.has(d.terminalId)) return false;
      const terminal = project.airTerminals.find((t) => t.id === d.terminalId);
      if (
        terminal?.systemId &&
        removed.has(`${terminal.systemId}:${terminal.use}`)
      )
        return false;
      const plenum = plenums.find((p) => p.id === d.plenumId);
      return (
        !!plenum &&
        (plenum.attachmentId === undefined ||
          (plenum.systemId === d.systemId &&
            (!d.terminalId ||
              project.airTerminals.some(
                (t) => t.id === d.terminalId && t.systemId === d.systemId,
              )) &&
            Number(d.branchId?.split(":").at(-1) ?? 0) <
              (plenum.portCount ?? 1)))
      );
    })
    .map((d) => ({ ...d }));
  for (const plenum of plenums) {
    const terminal = project.airTerminals.find(
      (t) => t.id === plenum.attachmentId,
    );
    if (!terminal || !terminal.systemId || !plenum.systemId) continue;
    if (directTerminalIds.has(terminal.id)) continue;
    if (removed.has(`${plenum.systemId}:${terminal.use}`)) continue;
    for (let i = 0; i < (plenum.portCount ?? 1); i++) {
      const branchId = `${plenum.id}:${i}`;
      const existing = ducts.find(
        (d) => d.plenumId === plenum.id && d.branchId === branchId,
      );
      if (existing) {
        if (existing.kind === "flexible")
          existing.diameterMm = plenum.portDiameterMm ?? 160;
        continue;
      }
      ducts.push({
        id: newId(),
        systemId: plenum.systemId,
        plenumId: plenum.id,
        terminalId: terminal.id,
        branchId,
        kind: "flexible",
        shape: "circle",
        diameterMm: plenum.portDiameterMm ?? 160,
        widthMm: null,
        heightMm: null,
        routing: "orthogonal",
        waypoints: [],
        decisionOrigin: "suggested",
        locked: false,
      });
    }
  }
  for (const plenum of plenums.filter((p) => p.attachmentId === undefined)) {
    const geometry = placedPlenumGeometry(posed, plenum);
    if (!geometry) continue;
    const branches = geometry.ports.flatMap((port) =>
      port.branch.terminalIds.map((terminalId) => ({ port, terminalId })),
    );
    for (let i = ducts.length - 1; i >= 0; i--) {
      const duct = ducts[i];
      if (
        duct.plenumId === plenum.id &&
        duct.terminalId &&
        !branches.some(
          ({ port, terminalId }) =>
            terminalId === duct.terminalId && port.branch.id === duct.branchId,
        )
      )
        ducts.splice(i, 1);
    }
    for (const { port, terminalId } of branches) {
      const terminal = project.airTerminals.find((t) => t.id === terminalId);
      if (
        !terminal ||
        directTerminalIds.has(terminal.id) ||
        terminal.plenumId !== plenum.id ||
        !terminalPlenum(posed, terminal)
      )
        continue;
      const duct = ducts.find(
        (d) =>
          d.plenumId === plenum.id &&
          d.terminalId === terminalId &&
          d.branchId === port.branch.id,
      );
      if (duct) {
        if (duct.kind === "flexible") duct.diameterMm = port.diameterMm;
      } else
        ducts.push({
          id: newId(),
          systemId: plenum.systemId!,
          plenumId: plenum.id,
          terminalId,
          branchId: port.branch.id,
          kind: "flexible",
          shape: "circle",
          diameterMm: port.diameterMm,
          widthMm: null,
          heightMm: null,
          routing: "orthogonal",
          waypoints: [],
          decisionOrigin: "suggested",
          locked: false,
        });
    }
  }
  // Cambiare faccia sposta i raccordi: un percorso tracciato a mano per la posa
  // vecchia non vale più e creerebbe un cappio. Lo stesso vale per numero e
  // diametro degli stacchi quando il corpo è dichiarato dall'operatore: il
  // plenum macchina automatico, invece, segue le bocchette come il loro plenum,
  // quindi i percorsi tracciati a mano restano.
  const resetPorts = new Set<string>();
  for (const plenum of plenums) {
    const old = previous?.plenums.find((item) => item.id === plenum.id);
    if (!old) continue;
    const ownedByTerminal = project.airTerminals.some(
      (terminal) => terminal.id === plenum.attachmentId,
    );
    if (
      JSON.stringify(old.connectionPositions) !==
        JSON.stringify(plenum.connectionPositions) ||
      old.connectionPosition !== plenum.connectionPosition ||
      old.connectionMirrored !== plenum.connectionMirrored ||
      JSON.stringify(old.portPositions) !==
        JSON.stringify(plenum.portPositions) ||
      // Cambiare forma sposta la faccia degli stacchi (trapezio a parete),
      // anche se il lato salvato resta lo stesso.
      old.shape !== plenum.shape ||
      // Un giro di 180° sposta i collari sulla faccia opposta anche a parità
      // di lato: il percorso manuale ripartirebbe dal collare sbagliato.
      old.rotationOffset !== plenum.rotationOffset ||
      (!ownedByTerminal &&
        plenum.status === "manual" &&
        (old.portCount !== plenum.portCount ||
          old.portDiameterMm !== plenum.portDiameterMm))
    )
      resetPorts.add(plenum.id);
  }
  if (resetPorts.size)
    for (const duct of ducts) {
      if (duct.routing !== "manual") continue;
      const body = plenums.find((plenum) => plenum.id === duct.plenumId);
      const machine = body && machinePlenum(posed, duct.systemId, body.use);
      if (
        !resetPorts.has(duct.plenumId) &&
        !(machine && resetPorts.has(machine.id))
      )
        continue;
      duct.routing = "orthogonal";
      duct.waypoints = [];
      duct.decisionOrigin = "suggested";
    }
  // Bocchetta applicata direttamente: posa del corpo sulla macchina e della
  // bocchetta sulla faccia sotto del corpo (lato stanza, per ogni montaggio).
  const terminals = project.airTerminals.map((t) => ({ ...t }));
  for (const plenum of plenums) {
    if (!plenum.directTerminalId) continue;
    const terminal = terminals.find((t) => t.id === plenum.directTerminalId);
    const system = project.hvacSystems.find((s) => s.id === plenum.systemId);
    const unit = system?.indoorUnits.find((u) => u.id === plenum.attachmentId);
    if (!terminal || !system || !unit) {
      // Attacco perso a metà: non lasciare una bocchetta appesa al nulla.
      plenum.directTerminalId = null;
      if (terminal?.plenumId === plenum.id) terminal.plenumId = null;
      continue;
    }
    // Bloccati: la posa salvata resta com'è (come gli altri loop di sync);
    // il riallineamento del locked avviene solo sbloccandolo.
    if (plenum.locked || terminal.locked) continue;
    const rotation = unit.rotation + (terminal.use === "return" ? Math.PI : 0);
    const gap = (unit.depthMm + plenum.depthMm) / 2000;
    const elevationM = ductedMachineElevationM(project, system, unit);
    plenum.rotation = rotation;
    plenum.position = {
      x: unit.position.x - Math.sin(rotation) * gap,
      y: unit.position.y + Math.cos(rotation) * gap,
    };
    plenum.elevationM = elevationM;
    plenum.systemId = system.id;
    plenum.roomId = unit.roomId;
    plenum.floorId = unit.floorId;
    terminal.systemId = system.id;
    terminal.roomId = unit.roomId;
    terminal.floorId = unit.floorId;
    terminal.rotation = rotation;
    // Posa sul fondo del plenum, non su fascia/parete: via i legami che
    // riposerebbero la bocchetta altrove a ogni syncCeilingTerminals.
    terminal.ceilingBandId = undefined;
    terminal.ceilingEdge = undefined;
    terminal.wallId = null;
    // Bocchetta applicata sempre sulla faccia sotto del plenum (lato
    // stanza), anche se catalogata a parete: il corpo sta sotto la faccia
    // di fondo, centrato sul plenum in pianta, griglia verso il basso.
    // I due corpi non si compenetrano: solo la bocchetta incassata
    // (EDSC-C) entra di 20 mm, perché il suo collo deve attraversare il
    // foro della lamiera; le altre di 1 mm.
    const bodyDepth = airTerminalRenderDepthMm(terminal) / 1000;
    const engagement = terminal.family === "EDSC-C" ? 0.02 : 0.001;
    terminal.position = { x: plenum.position.x, y: plenum.position.y };
    const onBody =
      elevationM - plenum.heightMm / 2000 - bodyDepth + engagement;
    // Fondo del corpo sopra il controsoffitto: la griglia scende al piano
    // del soffitto sotto la sua impronta (il vuoto fra fondo e griglia lo
    // chiude il collo nel rendering), altrimenti in F4 resta incassata nel
    // foro del cartongesso, dietro il fondo del plenum.
    const ceilingM = directCeilingElevationM(project, terminal);
    terminal.elevationM = Math.max(
      0.05,
      ceilingM !== null ? Math.min(onBody, ceilingM) : onBody,
    );
  }
  // Prima il riallineamento assiale (fronte a filo della bocchetta), poi la
  // fit nel cavedio: allunga il corpo preservando quel fronte, invece di
  // preservare il fronte distaccato e vederselo tirare avanti dopo.
  return fitPlenumsToCasings(
    realignAxiallyDetachedPlenums({
      ...project,
      plenums,
      ducts,
      airTerminals: terminals.map((t) =>
        t.plenumId && !plenums.some((p) => p.id === t.plenumId)
          ? { ...t, plenumId: null }
          : t,
      ),
    }),
  );
}

export type PlenumConnectionSide =
  "left" | "right" | "rear" | "front" | "top" | "bottom";

function normalizedSide(
  position:
    | "lateral"
    | "upper"
    | "lower"
    | "rear"
    | "front"
    | "left"
    | "right"
    | "custom",
  lateral: "rear" | "right" = "rear",
): PlenumConnectionSide {
  return position === "upper"
    ? "top"
    : position === "lower"
      ? "bottom"
      : // "lateral" è lo stacco sulla faccia lunga del corpo (EDLS/EDFL: la
        // parete alta da 240/300 mm, come nel disegno Ecoclima). A parete il
        // corpo è girato e lo stesso stacco passa sulla faccia alta ("top").
        position === "lateral"
        ? lateral
        : position === "right"
          ? "right"
          : position === "left"
            ? "left"
            : position === "front"
              ? "front"
              : "rear";
}

/**
 * Alias delle facce pubblicate dal catalogo: il disegno usa "lateral" per la
 * faccia lunga del corpo, mentre la geometria la chiama rear (top a parete).
 */
function publishedSideAlias(value: string) {
  return value === "top" || value === "upper"
    ? "upper"
    : value === "bottom" || value === "lower"
      ? "lower"
      : value === "left" || value === "right" || value === "lateral"
        ? "lateral"
        : value;
}

/** Facce ammesse per il plenum della bocchetta (vuoto = nessun vincolo). */
function publishedPlenumSides(
  terminal: Project["airTerminals"][number],
): string[] {
  return terminalPlenumConnections(terminal.family).map(
    (item) => item.position,
  );
}

/** Faccia lunga opposta: lo stesso stacco visto dall'altro lato del corpo. */
function mirroredSide(side: PlenumConnectionSide): PlenumConnectionSide {
  return side === "rear"
    ? "front"
    : side === "front"
      ? "rear"
      : side === "left"
        ? "right"
        : side === "right"
          ? "left"
          : side;
}

/**
 * Lato del corpo su cui arrivano gli stacchi: uno solo per tutto il plenum.
 * La scelta dell'operatore (o la scheda) vale per ogni stacco, così i flessibili
 * escono tutti dalla stessa faccia. `portIndex` resta per compatibilità: non
 * esistono più lati diversi sullo stesso plenum.
 */
export function plenumConnectionSide(
  project: Project,
  plenum: Plenum,
  _portIndex = 0,
): PlenumConnectionSide {
  let side: PlenumConnectionSide;
  const terminal = project.airTerminals.find(
    (t) => t.id === plenum.attachmentId,
  );
  // La scelta dell'operatore è un lato diverso da quello di scheda: solo quella
  // blocca i ripieghi (es. stacco superiore senza spazio sotto il solaio).
  const spec = terminal
    ? (resolveTerminalAccessorySpecification(terminal)?.plenum ??
      defaultTerminalPlenumSpecification(terminal))
    : undefined;
  const catalogueSide = spec?.connectionPosition;
  const stored =
    plenum.connectionPosition ?? plenum.connectionPositions?.at(0) ?? undefined;
  // Ogni famiglia Ecoclima pubblica solo alcune facce per il proprio plenum
  // (EDLS solo laterale, EBLS superiore o laterale). Un lato salvato fuori
  // catalogo non è una scelta valida: la geometria usa il lato di catalogo.
  const published = terminal ? publishedPlenumSides(terminal) : [];
  const allowed = (value: string) =>
    !published.length || published.includes(publishedSideAlias(value));
  // Un lato diverso da quello di scheda è una scelta: vale per tutto il corpo.
  // Un vecchio progetto può averla salvata solo nel primo stacco. `right` e
  // `left` sono l'alias storico di "laterale": non sono una scelta nuova e
  // ricadono sulla faccia di catalogo (il lato lungo per EDLS/EDFL).
  const explicit = (value?: string) =>
    value &&
    value !== catalogueSide &&
    publishedSideAlias(value) !== catalogueSide &&
    allowed(value)
      ? value
      : undefined;
  const chosen =
    explicit(plenum.connectionPosition) ??
    explicit(plenum.connectionPositions?.at(0)) ??
    explicit(stored);
  const position =
    chosen ??
    catalogueSide ??
    // Plenum della macchina: gli stacchi guardano la stanza, non la macchina.
    (terminal
      ? terminal.mounting === "ceiling"
        ? "upper"
        : "lateral"
      : "front");
  // Le posizioni di catalogo sono date col plenum sopra il controsoffitto
  // (altezza = P, faccia lunga = "laterale"). A parete il corpo è girato e lo
  // stacco passa sulla faccia alta, verso il vuoto sopra il controsoffitto.
  const wall = terminal && terminal.mounting !== "ceiling" && !chosen;
  // Parete in verticale su plenum rettangolare: il corpo segue la bocchetta
  // ruotata, la faccia lunga di catalogo (laterale/superiore) diventa una
  // faccia laterale del corpo e gli stacchi si distribuiscono in quota.
  // Il trapezio EDLS/EDLH resta sul comportamento storico (shell a parte).
  const verticalWall =
    !!wall &&
    !!terminal.wallVertical &&
    !(spec
      ? usesTrapezoidalDrawing(terminal.family, spec)
      : isTrapezoidalPlenumFamily(terminal.family));
  // Famiglia con entrambe le facce pubblicate (es. EGA6: superiore e laterale):
  // a parete la laterale di catalogo resta sulla faccia posteriore del corpo
  // girato, dove il foro entra; le famiglie con sola laterale (trapezio EDLS)
  // conservano il passaggio sulla faccia alta verso il vuoto del controsoffitto.
  const dualPublished =
    published.includes("upper") && published.includes("lateral");
  // Stacco superiore di catalogo senza spazio per il flessibile sotto il solaio: esce di lato.
  const room = project.rooms.find((r) => r.id === plenum.roomId);
  // Vale solo per la posizione di catalogo: una scelta dell'operatore resta.
  if (
    !chosen &&
    terminal &&
    position === "upper" &&
    !wall &&
    room &&
    roofHeightAt(project, room, plenum.position) -
      ((plenum.elevationM ?? 2) +
        plenum.heightMm / 2000 +
        ATTACHED_PLENUM_COLLAR_LENGTH_M) <
      0.28
  )
    side = normalizedSide("lateral", "rear");
  else
    // A parete il corpo è girato: la faccia lunga (quella che a soffitto è
    // dietro) guarda in alto, verso il vuoto sopra il controsoffitto. Anche il
    // trapezio esce da lì: il corpo pieno dietro non ha un collare praticabile.
    side = normalizedSide(
      (verticalWall && (position === "lateral" || position === "upper")
        ? "right"
        : wall && position === "lateral" && !dualPublished
          ? "upper"
          : position) as Parameters<typeof normalizedSide>[0],
      terminal ? "rear" : "right",
    );
  // Faccia lunga opposta: stessa linea d'asse, altro lato del corpo. Il
  // trapezio ha una sola faccia lunga piana (l'altra è la bocca o lo scalino),
  // quindi lo specchio non ha un secondo lato praticabile.
  return plenum.connectionMirrored &&
    !usesTrapezoidalPlenumBody(plenum, terminal)
    ? mirroredSide(side)
    : side;
}

/** Same physical collar length for route endpoints and the visible terminal-plenum sleeves. */
export const ATTACHED_PLENUM_COLLAR_LENGTH_M = 0.06;

/** Posizione locale dello stacco sul corpo, in metri. */
export function plenumPortLocal(
  plenum: Pick<Plenum, "widthMm" | "heightMm" | "depthMm">,
  side: PlenumConnectionSide,
  ordinal: number,
  total: number,
  lead = ATTACHED_PLENUM_COLLAR_LENGTH_M,
  // Bocchetta a parete in verticale (flag reale della bocchetta risolta):
  // solo con true gli stacchi laterali si impilano in quota (z). Senza flag
  // — nessuna bocchetta risolvibile — resta l'euristica dimensionale storica.
  wallVertical?: boolean,
  /** Posizione scelta nel configuratore: vince sulla fila automatica. */
  at?: { u: number; v: number } | null,
) {
  const fraction = total > 1 ? (ordinal + 0.5) / total - 0.5 : 0;
  const halfWidth = plenum.widthMm / 2000;
  const halfDepth = plenum.depthMm / 2000;
  const halfHeight = plenum.heightMm / 2000;
  const vertical =
    wallVertical ??
    (plenum.heightMm > plenum.widthMm && plenum.heightMm > plenum.depthMm);
  if (at) {
    const out = (half: number) => half + lead;
    const x = (at.u * plenum.widthMm) / 1000,
      z = (at.v * plenum.heightMm) / 1000;
    return side === "top" || side === "bottom"
      ? {
          x,
          y: (at.v * plenum.depthMm) / 1000,
          z: (side === "top" ? 1 : -1) * out(halfHeight),
        }
      : side === "left" || side === "right"
        ? {
            x: (side === "right" ? 1 : -1) * out(halfWidth),
            y: (at.u * plenum.depthMm) / 1000,
            z,
          }
        : { x, y: (side === "front" ? 1 : -1) * out(halfDepth), z };
  }
  return side === "top"
    ? { x: fraction * (plenum.widthMm / 1000), y: 0, z: halfHeight + lead }
    : side === "bottom"
      ? {
          x: fraction * (plenum.widthMm / 1000),
          y: 0,
          z: -halfHeight - lead,
        }
      : side === "left"
        ? vertical
          ? // Corpo verticale (bocchetta a parete in verticale, altezza asse
            // lungo): sulla faccia laterale gli stacchi si impilano in quota.
            { x: -halfWidth - lead, y: 0, z: fraction * (plenum.heightMm / 1000) }
          : {
              x: -halfWidth - lead,
              y: fraction * (plenum.depthMm / 1000),
              z: 0,
            }
        : side === "right"
          ? vertical
            ? {
                x: halfWidth + lead,
                y: 0,
                z: fraction * (plenum.heightMm / 1000),
              }
            : {
                x: halfWidth + lead,
                y: fraction * (plenum.depthMm / 1000),
                z: 0,
              }
          : side === "front"
            ? {
                x: fraction * (plenum.widthMm / 1000),
                y: halfDepth + lead,
                z: 0,
              }
            : {
                x: fraction * (plenum.widthMm / 1000),
                y: -halfDepth - lead,
                z: 0,
              };
}

/**
 * Il plenum sta dietro il muro pieno della bocchetta: centro del corpo dentro
 * lo spessore del muro (stesso calcolo della guardia in routes.ts), nessuna
 * controparete dichiarata per la stanza e corpo non nel vuoto sopra il
 * controsoffitto (lì la faccia alta resta raggiungibile e non si migra).
 */
function plenumBehindSolidWall(
  project: Project,
  plenum: Plenum,
  terminal: Project["airTerminals"][number],
): boolean {
  if (terminal.mounting !== "wall" || !terminal.wallId) return false;
  const wall = project.walls.find(
    (item) => item.id === terminal.wallId && item.floorId === terminal.floorId,
  );
  if (!wall || drywallSideForRoom(wall, terminal.roomId)) return false;
  const dx = wall.end.x - wall.start.x,
    dy = wall.end.y - wall.start.y,
    length = Math.hypot(dx, dy);
  if (length <= 1e-6) return false;
  const nx = -dy / length,
    ny = dx / length,
    mid = {
      x: (wall.start.x + wall.end.x) / 2,
      y: (wall.start.y + wall.end.y) / 2,
    },
    side = Math.sign(
      (terminal.position.x - mid.x) * nx + (terminal.position.y - mid.y) * ny,
    );
  if (!side) return false;
  const towardRoom = { x: nx * side, y: ny * side },
    plenumDistance =
      (plenum.position.x - mid.x) * towardRoom.x +
      (plenum.position.y - mid.y) * towardRoom.y;
  if (plenumDistance >= wall.thickness / 2 - 0.02) return false;
  const room = project.rooms.find((r) => r.id === terminal.roomId);
  // In proposta la quota salvata può essere stantia: la posa ricalcolata sta
  // alla quota della bocchetta (faccia a parete), è quella da confrontare col
  // controsoffitto.
  const elevationM =
    plenum.status === "proposed"
      ? (terminal.elevationM ?? plenum.elevationM ?? 0)
      : (plenum.elevationM ?? 0);
  if (
    room?.ceilingHeightM != null &&
    elevationM - plenum.heightMm / 2000 >= room.ceilingHeightM - 1e-6
  )
    return false;
  return true;
}

/**
 * Plenum di catalogo salvato con le misure di tabella: il punto d'attacco prende
 * le dimensioni della bocchetta (e il trapezio EDLS/EDLH la parte alta 149 mm),
 * così corpo 3D, bocca e stacchi coincidono.
 */
export function withCatalogueBody(project: Project, plenum: Plenum): Plenum {
  const terminal = project.airTerminals.find(
    (t) => t.id === plenum.attachmentId,
  );
  if (!terminal) return plenum;
  // Con più pleni di catalogo per la stessa misura (superiore/laterale) la
  // risoluzione esatta è nulla: si ricade sulla scheda di partenza usata
  // alla creazione, così il corpo segue anche i cambi di posa (es. la
  // bocchetta ruotata in verticale a parete). La faccia salvata sul plenum,
  // se presente tra le voci ambigue, comanda sulla risoluzione.
  const savedSide =
    plenum.connectionPosition ?? plenum.connectionPositions?.at(0) ?? null;
  let spec =
    resolveTerminalAccessorySpecification(terminal)?.plenum ??
    defaultTerminalPlenumSpecification(terminal, undefined, savedSide);
  if (!spec?.lengthMm || !spec.widthMm || !spec.heightMm) return plenum;
  // Heal dei progetti salvati col vecchio default superiore a parete: corpo
  // esattamente della voce upper, dietro il muro pieno senza cavità. La
  // faccia "upper" salvata alla creazione non si distingue da una scelta
  // dell'operatore, perciò la migrazione richiede anche corpo e posa da
  // vecchio default; sopra il controsoffitto la superiore resta valida.
  // Choke point: questo passaggio gira a ogni sync/commit e in lettura
  // (stacchi, posa, mesh), e dopo la migrazione il corpo combacia con la
  // laterale, quindi i run successivi sono no-op a regime.
  let working = plenum;
  let healed = false;
  if (
    terminal.mounting !== "ceiling" &&
    (savedSide === null || savedSide === "upper") &&
    !usesTrapezoidalPlenumBody(plenum, terminal) &&
    plenumBehindSolidWall(project, plenum, terminal)
  ) {
    const upperSpec = defaultTerminalPlenumSpecification(
      terminal,
      undefined,
      "upper",
    );
    const lateralSpec = defaultTerminalPlenumSpecification(
      terminal,
      undefined,
      "lateral",
    );
    if (
      upperSpec &&
      lateralSpec &&
      upperSpec !== lateralSpec &&
      upperSpec.lengthMm &&
      upperSpec.widthMm &&
      upperSpec.heightMm
    ) {
      const upperSizes = {
        lengthMm: upperSpec.lengthMm,
        widthMm: upperSpec.widthMm,
        heightMm: upperSpec.heightMm,
      };
      const oldDefaultBody = [false, true]
        .flatMap((legacy) => [
          terminalPlenumBody(terminal, upperSizes, legacy),
          terminalPlenumBody(
            { ...terminal, mounting: "ceiling" },
            upperSizes,
            legacy,
          ),
          terminalPlenumBody({ ...terminal, mounting: "wall" }, upperSizes, legacy),
        ])
        .some(
          (candidate) =>
            plenum.widthMm === candidate.widthMm &&
            plenum.heightMm === candidate.heightMm &&
            plenum.depthMm === candidate.depthMm,
        );
      if (
        oldDefaultBody &&
        (plenum.portDiameterMm ?? 160) === upperSpec.portDiameterMm &&
        (plenum.portCount ?? 1) === upperSpec.portCount
      ) {
        working = {
          ...plenum,
          connectionPosition: "lateral",
          ...(plenum.connectionPositions
            ? {
                connectionPositions: plenum.connectionPositions.map(
                  () => "lateral" as const,
                ),
              }
            : {}),
        };
        spec = lateralSpec;
        healed = true;
      }
    }
  }
  if (!spec.lengthMm || !spec.widthMm || !spec.heightMm) return plenum;
  const sizes = {
    lengthMm: spec.lengthMm,
    widthMm: spec.widthMm,
    heightMm: spec.heightMm,
  };
  // Il corpo di catalogo si riconosce dalle misure, in qualunque orientamento:
  // cambiando la posa (soffitto ↔ parete) le stesse misure di tabella sono
  // ruotate, non un plenum su misura. Un plenum ancora in proposta è per
  // definizione quello del catalogo, anche quando la bocchetta ha già cambiato
  // modello o lunghezza: le misure salvate sono quelle di *prima* e vanno
  // riportate alla scheda corrente insieme a stacchi e canna.
  // Bloccato: la posa resta vincolata alla bocchetta, il corpo resta di catalogo
  // (il lock ferma lo spostamento interattivo, non la scheda).
  const provisional = plenum.status === "proposed";
  const catalogue =
    healed ||
    provisional ||
    [false, true]
      .flatMap((legacy) => [
        terminalPlenumBody(terminal, sizes, legacy),
        terminalPlenumBody({ ...terminal, mounting: "ceiling" }, sizes, legacy),
        terminalPlenumBody({ ...terminal, mounting: "wall" }, sizes, legacy),
      ])
      .some(
        (candidate) =>
          plenum.widthMm === candidate.widthMm &&
          plenum.heightMm === candidate.heightMm &&
          plenum.depthMm === candidate.depthMm,
      );
  const body = terminalPlenumBody(terminal, sizes);
  // Plenum di catalogo solo spostato: la sezione trasversale è ancora quella di
  // tabella, la lunghezza è quella vecchia, quindi il corpo segue comunque la
  // nuova misura della bocchetta. Il corpo che l'operatore ha quotato a mano
  // (`catalogueBody: false`) resta suo; per i progetti vecchi vale il modello.
  const moved =
    !plenum.locked &&
    plenum.status === "manual" &&
    plenum.catalogueBody !== false &&
    (plenum.catalogueBody === true || plenum.model === spec.modelCode) &&
    plenum.heightMm === body.heightMm &&
    plenum.depthMm === body.depthMm &&
    plenum.widthMm !== body.widthMm;
  if (!catalogue && !moved) return plenum;
  const changed =
    plenum.widthMm !== body.widthMm ||
    plenum.heightMm !== body.heightMm ||
    plenum.depthMm !== body.depthMm;
  if (!changed)
    return {
      ...working,
      catalogueBody: true,
      ...(plenum.model === spec.modelCode ? {} : { model: spec.modelCode }),
      ...(plenum.portCount === spec.portCount
        ? {}
        : { portCount: spec.portCount }),
      ...(plenum.portDiameterMm === spec.portDiameterMm
        ? {}
        : { portDiameterMm: spec.portDiameterMm }),
    };
  // Bocchetta cambiata (modello, moduli o lunghezza): il plenum segue la scheda.
  return {
    ...working,
    ...body,
    model: spec.modelCode,
    portCount: spec.portCount,
    portDiameterMm: spec.portDiameterMm,
    catalogueBody: true,
  };
}

/**
 * Corpo trapezoidale del disegno (EDLS/EDLH con P 240) per la posa scelta.
 * Senza disegno la forma resta quella scritta a mano: `null`.
 */
export function trapezoidalPlenumBodyFor(
  terminal: Project["airTerminals"][number],
  widthMm: number,
): { widthMm: number; heightMm: number; depthMm: number } | null {
  const spec = resolveTerminalAccessorySpecification(terminal)?.plenum;
  if (!spec || !usesTrapezoidalDrawing(terminal.family, spec)) return null;
  return terminal.mounting === "ceiling"
    ? {
        widthMm,
        heightMm: TRAPEZOIDAL_PLENUM_MM.heightMm,
        depthMm: TRAPEZOIDAL_PLENUM_MM.wideMm,
      }
    : {
        widthMm,
        heightMm: TRAPEZOIDAL_PLENUM_MM.wideMm,
        depthMm: TRAPEZOIDAL_PLENUM_MM.heightMm,
      };
}

export function attachedPlenumPorts(project: Project, plenum: Plenum) {
  plenum = withCatalogueBody(project, plenum);
  // Flag reale della bocchetta attaccata: un plenum manuale alto/stretto su
  // bocchetta orizzontale a soffitto distribuisce lungo y, non in quota.
  // Senza bocchetta risolvibile il flag resta undefined (euristica storica).
  const terminal = project.airTerminals.find(
    (item) => item.id === plenum.attachmentId,
  );
  const wallVertical = terminal ? !!terminal.wallVertical : undefined;
  const count = plenum.portCount ?? 1;
  const diameter = plenum.portDiameterMm ?? 160;
  const sides = Array.from({ length: count }, (_, i) =>
    plenumConnectionSide(project, plenum, i),
  );
  const totals: Record<string, number> = {};
  for (const side of sides) totals[side] = (totals[side] ?? 0) + 1;
  const seen: Record<string, number> = {};
  return sides.map((side, index) => {
    const ordinal = seen[side] ?? 0;
    seen[side] = ordinal + 1;
    const local = plenumPortLocal(
      plenum,
      side,
      ordinal,
      totals[side],
      ATTACHED_PLENUM_COLLAR_LENGTH_M,
      wallVertical,
      plenum.portPositions?.[index],
    );
    return {
      x:
        plenum.position.x +
        local.x * Math.cos(plenum.rotation) -
        local.y * Math.sin(plenum.rotation),
      y:
        plenum.position.y +
        local.x * Math.sin(plenum.rotation) +
        local.y * Math.cos(plenum.rotation),
      elevationM: (plenum.elevationM ?? 2) + local.z,
      diameterMm: diameter,
    };
  });
}

/**
 * Plenum rimasti nella posa sbagliata: un progetto salvato prima che il corpo
 * seguisse la bocchetta (o importato da un'altra macchina) si riapre con il
 * plenum staccato. Si riallineano alla posa del titolare quando il progetto
 * viene letto o salvato.
 *
 * Una bocchetta a soffitto ha la posa vincolata: un corpo con le misure ruotate
 * della posa a parete o spostato di lato oltre 2 cm torna sopra la bocchetta,
 * anche se è manual e anche senza una posa precedente. Una bocchetta a parete
 * conserva invece la posa dietro il muro: lì si correggono solo le proposte
 * rimaste con le misure della scheda vecchia.
 *
 * Si paga solo quando c'è davvero qualcosa da correggere: il controllo è un
 * confronto di misure e posizione, il corpo si ricalcola solo per i plenum
 * rimasti indietro.
 */
/**
 * Il materiale di serie è un dato del corpo di catalogo: finché il plenum è
 * ancora in proposta segue il lato (ripresa zincata), senza toccare la scelta
 * fatta dall'operatore su un corpo suo.
 */
function outdatedPlenumMaterial(plenum: Plenum) {
  return (
    plenum.status === "proposed" &&
    plenum.material !== defaultPlenumMaterial(plenum.use)
  );
}

/**
 * Plenum dentro un finto pilastro: il suo vano è il cavedio dei flessibili che
 * scendono dal vuoto. La scatola di catalogo (poco profonda) lascia il tubo
 * fuori dal pannello frontale; qui il corpo si allunga verso il fondo del
 * cavedio (il muro o il pannello di fondo) quel tanto che basta a far passare
 * il flessibile e la sua curva. La faccia frontale resta quella scelta.
 * Esportata per il test.
 */
export function plenumFitsCasing(project: Project, plenum: Plenum): Plenum {
  if (!plenum.attachmentId || plenum.locked || plenum.directTerminalId)
    return plenum;
  const terminal = project.airTerminals.find(
    (item) => item.id === plenum.attachmentId,
  );
  if (!terminal || terminal.mounting === "ceiling") return plenum;
  const casing = casingAt(
    project,
    plenum.floorId,
    plenum.position,
    plenum.elevationM,
    // Nella falsa trave da bocchetta il plenum sta nel vano della fascia:
    // il fit lo allunga come nel finto pilastro.
    true,
  );
  if (!casing) return plenum;
  const cos = Math.cos(plenum.rotation),
    sin = Math.sin(plenum.rotation),
    // Asse locale +y (fronte del corpo) e direzione verso la bocchetta.
    axis = { x: -sin, y: cos },
    toward =
      (terminal.position.x - plenum.position.x) * axis.x +
      (terminal.position.y - plenum.position.y) * axis.y;
  if (Math.abs(toward) < 1e-6) return plenum;
  const u = toward > 0 ? axis : { x: -axis.x, y: -axis.y };
  const along = (point: Point) => point.x * u.x + point.y * u.y;
  const front = along(plenum.position) + plenum.depthMm / 2000;
  const footprint = pillarFootprint(casing);
  // Fondo del cavedio: il pannello di fondo o il muro che ci sta dentro.
  // Un muro vale solo se la sua faccia cade davvero dietro il plenum: il raggio
  // all'indietro deve colpire il suo tratto, non la retta allungata.
  let back = Math.min(...footprint.map(along)) + DRYWALL_PANEL_M;
  const behind = {
    x: plenum.position.x - u.x * 20,
    y: plenum.position.y - u.y * 20,
  };
  for (const wall of project.walls) {
    if (wall.floorId !== plenum.floorId) continue;
    const hit = lineIntersection(plenum.position, behind, wall.start, wall.end);
    if (!hit || !onSegment(hit, wall.start, wall.end)) continue;
    const dx = wall.end.x - wall.start.x,
      dy = wall.end.y - wall.start.y,
      side =
        Math.sign(
          (plenum.position.x - hit.x) * -dy + (plenum.position.y - hit.y) * dx,
        ) || 1;
    const face = along(hit) + (side * wall.thickness) / 2;
    if (face < along(plenum.position) - 0.01 && face > back) back = face;
  }
  const panelInner = Math.max(...footprint.map(along)) - DRYWALL_PANEL_M;
  const radius = flexibleDuctOuterRadiusM(plenum.portDiameterMm ?? 160);
  // Serve spazio per il tubo e per la curva che scende nel cavedio.
  const required = Math.max(
    2 * (front - panelInner + radius + 0.02),
    (plenum.portDiameterMm ?? 160) / 1000 + 0.02,
  );
  const depth = Math.max(
    plenum.depthMm,
    Math.min(required, front - back) * 1000,
  );
  if (Math.abs(depth - plenum.depthMm) < 5) return plenum;
  // Mai oltre il fondo: il corpo resta dentro il cavedio.
  const fitMm = Math.floor(depth / 5) * 5;
  return {
    ...plenum,
    depthMm: fitMm,
    position: {
      x: plenum.position.x - (u.x * (fitMm - plenum.depthMm)) / 2000,
      y: plenum.position.y - (u.y * (fitMm - plenum.depthMm)) / 2000,
    },
    // Corpo più profondo della scheda: non è più il plenum di catalogo.
    catalogueBody: false,
  };
}

/**
 * Riapre i flessibili congelati calcolati dei plenum spostati: i waypoint a
 * mano calcolati valevano per gli stacchi della posa vecchia. Stessa
 * semantica per fit nel cavedio e riallineamento assiale.
 */
function reopenRoutesOfMovedPlenums(
  project: Project,
  movedPlenumIds: ReadonlySet<string>,
): Project["ducts"] {
  if (!movedPlenumIds.size) return project.ducts;
  return (project.ducts ?? []).map((duct) =>
    movedPlenumIds.has(duct.plenumId) &&
    // Bocchetta diretta sul corpo: nessun flessibile da riaprire.
    !(duct.terminalId &&
      project.plenums.some((p) => p.directTerminalId === duct.terminalId)) &&
    duct.kind === "flexible" &&
    duct.routing === "manual" &&
    duct.decisionOrigin === "calculated"
      ? {
          ...duct,
          routing: "orthogonal" as const,
          decisionOrigin: "suggested" as const,
          waypoints: [],
        }
      : duct,
  );
}

/**
 * Applica il cavedio a tutti i plenum e riapre i percorsi congelati che
 * valevano per la posa vecchia (stacchi più avanti). Esportata per la riapertura
 * dei file di schema corrente, che non ricomputa il progetto intero.
 */
export function fitPlenumsToCasings(project: Project): Project {
  const fitted = project.plenums.map((plenum) =>
    plenumFitsCasing(project, plenum),
  );
  const refitted = new Set(
    fitted
      .filter((plenum, i) => plenum !== project.plenums[i])
      .map((plenum) => plenum.id),
  );
  if (!refitted.size) return project;
  return {
    ...project,
    plenums: fitted,
    ducts: reopenRoutesOfMovedPlenums(project, refitted),
  };
}

export function healProposedPlenums(project: Project): Project {
  const machineUnit = (plenum: Plenum) =>
    project.hvacSystems
      .flatMap((system) => system.indoorUnits)
      .find((unit) => unit.id === plenum.attachmentId);
  // Lato fuori catalogo (es. EDLS con "upper"): si riporta al lato pubblicato.
  const connectionStale = (plenum: Plenum) => {
    if (!plenum.attachmentId) return false;
    const terminal = project.airTerminals.find(
      (t) => t.id === plenum.attachmentId,
    );
    if (!terminal) return false;
    const published = publishedPlenumSides(terminal);
    if (!published.length) return false;
    const sides = plenum.connectionPositions?.length
      ? plenum.connectionPositions
      : plenum.connectionPosition
        ? [plenum.connectionPosition]
        : [];
    return sides.some((side) => !published.includes(publishedSideAlias(side)));
  };
  const stale = (plenum: Plenum) => {
    if (!plenum.attachmentId) return false;
    const terminal = project.airTerminals.find(
      (t) => t.id === plenum.attachmentId,
    );
    if (!terminal) {
      // Plenum della macchina: la faccia di aspirazione deve restare a filo
      // della bocca macchina, con la profondità del corpo disegnato.
      const unit = machineUnit(plenum);
      if (!unit) return false;
      const rotation = unit.rotation + (plenum.use === "return" ? Math.PI : 0);
      const gap = (unit.depthMm + plenum.depthMm) / 2000;
      const expected = {
        x: unit.position.x - Math.sin(rotation) * gap,
        y: unit.position.y + Math.cos(rotation) * gap,
      };
      // Solo la proposta segue il centro macchina anche in quota (come in
      // syncAttachedPlenums): lo scostamento del plenum manuale resta suo.
      const system = project.hvacSystems.find((s) =>
        s.indoorUnits.some((u) => u.id === unit.id),
      );
      const fanCoil = system?.fanCoilId
        ? project.fanCoils?.find((item) => item.id === system.fanCoilId)
        : undefined;
      const quotaComputable =
        !!system &&
        (unit.elevationOverrideM != null ||
          !!fanCoil ||
          project.rooms.some((room) => room.id === unit.roomId));
      const quotaStale =
        plenum.status === "proposed" &&
        !!system &&
        quotaComputable &&
        (plenum.elevationM == null ||
          Math.abs(
            plenum.elevationM - ductedMachineElevationM(project, system, unit),
          ) > 0.002);
      return (
        quotaStale ||
        Math.hypot(
          expected.x - plenum.position.x,
          expected.y - plenum.position.y,
        ) > 0.002
      );
    }
    if (
      terminal.mounting === "ceiling" ||
      usesTrapezoidalPlenumBody(plenum, terminal)
    ) {
      const expected = attachedPlenumPose(project, plenum);
      // Quota vincolata a soffitto (posa fissa sopra la bocchetta, come in
      // syncAttachedPlenums) e sul trapezio a parete (la bocca è in alto);
      // il corpo dritto a parete conserva il distacco scelto dall'operatore.
      // Solo la proposta segue la quota in heal: il manuale conserva quella
      // salvata al load (la correzione resta in syncAttachedPlenums).
      const quotaMoved =
        plenum.status === "proposed" &&
        Math.abs((expected?.elevationM ?? 0) - (plenum.elevationM ?? 0)) >
          0.002;
      return (
        !!expected &&
        (expected.widthMm !== plenum.widthMm ||
          expected.heightMm !== plenum.heightMm ||
          expected.depthMm !== plenum.depthMm ||
          quotaMoved ||
          Math.hypot(
            expected.position.x - plenum.position.x,
            expected.position.y - plenum.position.y,
          ) > 0.02)
      );
    }
    if (plenum.status !== "proposed") return false;
    const spec = resolveTerminalAccessorySpecification(terminal)?.plenum;
    if (!spec?.lengthMm || !spec.widthMm || !spec.heightMm) return false;
    const expected = terminalPlenumBody(terminal, {
      lengthMm: spec.lengthMm,
      widthMm: spec.widthMm,
      heightMm: spec.heightMm,
    });
    return (
      plenum.widthMm !== expected.widthMm ||
      plenum.heightMm !== expected.heightMm ||
      plenum.depthMm !== expected.depthMm
    );
  };
  if (
    !project.plenums.some(
      (plenum) =>
        stale(plenum) ||
        connectionStale(plenum) ||
        outdatedPlenumMaterial(plenum),
    )
  )
    return fitPlenumsToCasings(project);
  const healed = project.plenums.map((saved) => {
    let plenum: Plenum = connectionStale(saved)
      ? {
          ...saved,
          connectionPosition: undefined,
          connectionPositions: undefined,
        }
      : saved;
    if (stale(plenum)) {
      const pose = attachedPlenumPose(project, plenum);
      const unit = pose ? machineUnit(plenum) : undefined;
      const system =
        unit &&
        !project.airTerminals.some((t) => t.id === plenum.attachmentId)
          ? project.hvacSystems.find((s) =>
              s.indoorUnits.some((u) => u.id === unit.id),
            )
          : undefined;
      // Come in syncAttachedPlenums (`manualElevation`): lo scostamento di
      // quota salvato dal centro macchina resta dell'operatore; qui la
      // macchina è quella del file, quindi il distacco si riapplica pari pari
      // alla quota della posa e restano riallineati solo x/y e misure.
      const manualOffset =
        pose &&
        plenum.status === "manual" &&
        system &&
        unit &&
        plenum.elevationM != null
          ? plenum.elevationM -
            ductedMachineElevationM(project, system, unit)
          : 0;
      plenum = pose
        ? manualOffset
          ? { ...pose, elevationM: pose.elevationM! + manualOffset }
          : pose
        : plenum;
    }
    return outdatedPlenumMaterial(plenum)
      ? { ...plenum, material: defaultPlenumMaterial(plenum.use) }
      : plenum;
  });
  // Posa, misure o lato degli stacchi cambiati dall'heal: i percorsi calcolati
  // congelati valevano per la posa vecchia e tornano da calcolare, come già
  // fa la fit nel cavedio per i suoi spostamenti.
  const moved = new Set(
    healed
      .filter((plenum, i) => {
        const saved = project.plenums[i];
        return (
          plenum.position.x !== saved.position.x ||
          plenum.position.y !== saved.position.y ||
          plenum.rotation !== saved.rotation ||
          plenum.elevationM !== saved.elevationM ||
          plenum.widthMm !== saved.widthMm ||
          plenum.heightMm !== saved.heightMm ||
          plenum.depthMm !== saved.depthMm ||
          plenum.portCount !== saved.portCount ||
          plenum.portDiameterMm !== saved.portDiameterMm ||
          plenum.connectionPosition !== saved.connectionPosition ||
          JSON.stringify(plenum.connectionPositions ?? null) !==
            JSON.stringify(saved.connectionPositions ?? null)
        );
      })
      .map((plenum) => plenum.id),
  );
  const fitted = fitPlenumsToCasings({ ...project, plenums: healed });
  return moved.size
    ? { ...fitted, ducts: reopenRoutesOfMovedPlenums(fitted, moved) }
    : fitted;
}

/**
 * Un plenum esiste nel modello solo quando è un corpo salvato e collegato:
 * la bocchetta non ha un plenum implicito.
 */
export function terminalPlenum(
  project: Project,
  terminal: Project["airTerminals"][number],
): Plenum | null {
  // Bocchetta applicata direttamente al corpo della macchina: il plenum non è
  // suo, ma è l'attacco che la contiene. Il routing non deve crearle flessibili.
  const direct = project.plenums.find(
    (p) => p.directTerminalId === terminal.id,
  );
  if (direct) return direct;
  const saved = project.plenums.find((p) => p.attachmentId === terminal.id);
  if (!saved) return null;
  // La proposta usa la posa di catalogo calcolata; una volta spostato, il
  // plenum salva il distacco dal titolare e syncAttachedPlenums lo aggiorna.
  return saved.status === "proposed"
    ? (attachedPlenumPose(project, saved) ?? saved)
    : saved;
}

/** Corpo di catalogo usato alla creazione: da lì il plenum conserva il distacco. */
function catalogueTerminalPlenum(
  project: Project,
  terminal: Project["airTerminals"][number],
): Plenum | null {
  const spec =
    resolveTerminalAccessorySpecification(terminal)?.plenum ??
    defaultTerminalPlenumSpecification(terminal);
  if (!spec?.lengthMm || !spec.widthMm || !spec.heightMm) return null;
  return attachedPlenumPose(project, {
    id: `terminal-plenum:${terminal.id}`,
    attachmentId: terminal.id,
    systemId: terminal.systemId,
    floorId: terminal.floorId,
    roomId: terminal.roomId,
    use: terminal.use,
    position: terminal.position,
    rotation: terminal.rotation,
    ...terminalPlenumBody(terminal, {
      lengthMm: spec.lengthMm,
      widthMm: spec.widthMm,
      heightMm: spec.heightMm,
    }),
    elevationM: terminal.elevationM ?? undefined,
    portCount: spec.portCount,
    portDiameterMm: spec.portDiameterMm,
    model: spec.modelCode,
    // La ripresa nasce in lamiera zincata, la mandata isolata.
    material: defaultPlenumMaterial(terminal.use),
    connectionPosition: spec.connectionPosition,
    shape: "rectangular",
    status: "proposed",
    catalogueBody: true,
    locked: terminal.locked,
    designSettings: null,
  });
}

/**
 * Bocca del trapezio: è il collo **H** pubblicato dalla scheda (65 per la FA,
 * 75 per la FB a 1 feritoia), non l'altezza della sezione. Il disegno
 * FMD.00097677 dà collo 75 per la FB a una feritoia, che coincide con la H di
 * tabella. Il terminale salvato non conserva la larghezza trasversale (A),
 * quindi il dato si legge dalla specifica di catalogo e non da `heightMm`,
 * che per i diffusori lineari è l'altezza E di sezione (80 / 90).
 */
export function trapezoidalNeckForTerminal(
  terminal: Project["airTerminals"][number],
) {
  const spec = resolveTerminalAccessorySpecification(terminal)?.plenum;
  return spec?.widthMm ?? trapezoidalNeckMm(terminal.heightMm);
}

/**
 * La bocca del trapezio è affacciata a un bordo del corpo: per averla sopra la
 * bocchetta il corpo si sposta, verso il lato largo, di (larga - bocca) / 2.
 * La scatola dritta ha la bocca centrata e non si sposta.
 */
function trapezoidalMouthShiftM(
  terminal: Project["airTerminals"][number],
  plenum: Plenum,
) {
  const spec = resolveTerminalAccessorySpecification(terminal)?.plenum;
  if (
    !spec ||
    plenum.shape !== "trapezoidal" ||
    plenum.model !== spec.modelCode ||
    !usesTrapezoidalDrawing(terminal.family, spec) ||
    (terminal.mounting === "ceiling" ? plenum.depthMm : plenum.heightMm) !==
      TRAPEZOIDAL_PLENUM_MM.wideMm
  )
    return 0;
  return (
    (TRAPEZOIDAL_PLENUM_MM.wideMm - trapezoidalNeckForTerminal(terminal)) / 2000
  );
}

function attachedPlenumPose(project: Project, plenum: Plenum): Plenum | null {
  plenum = withCatalogueBody(project, plenum);
  const terminal = project.airTerminals.find(
    (t) => t.id === plenum.attachmentId,
  );
  const system = project.hvacSystems.find((s) =>
    s.indoorUnits.some((u) => u.id === plenum.attachmentId),
  );
  const owner =
    terminal ?? system?.indoorUnits.find((u) => u.id === plenum.attachmentId);
  if (!owner) return null;
  const room = project.rooms.find((r) => r.id === owner.roomId);
  if (!room) return null;
  const ceiling = terminal?.mounting === "ceiling";
  if (system) {
    const geometry = placedPlenumGeometry(project, plenum);
    const depthMm = geometry?.totalDepthMm ?? plenum.depthMm;
    const gap = (owner.depthMm! + depthMm) / 2000;
    const rotation = owner.rotation + (plenum.use === "return" ? Math.PI : 0);
    return {
      ...plenum,
      systemId: system.id,
      roomId: owner.roomId,
      floorId: owner.floorId,
      rotation,
      widthMm: geometry?.bodyWidthMm ?? owner.widthMm,
      heightMm: geometry?.bodyHeightMm ?? owner.heightMm,
      depthMm,
      position: {
        x: owner.position.x - Math.sin(rotation) * gap,
        y: owner.position.y + Math.cos(rotation) * gap,
      },
      elevationM: ductedMachineElevationM(
        project,
        system,
        system.indoorUnits.find((u) => u.id === plenum.attachmentId)!,
      ),
    };
  }
  const face = terminal?.elevationM ?? roomCeilingHeightM(room);
  const roof = roofHeightAt(project, room, owner.position);
  const height = plenum.heightMm / 1000;
  // Il corpo può essere girato di 180° rispetto alla bocchetta: il collare
  // passa sull'altra faccia lunga e la bocca del trapezio si sposta in modo
  // simmetrico. L'angolo salvato vive nel plenum, non nella bocchetta.
  const rotation = owner.rotation + (plenum.rotationOffset ?? 0);
  // EDSC-C: il plenum si appoggia al bordo del corpo del diffusore, non sopra
  // tutta la profondità: le tavole danno 49/48/32 mm sopra il controsoffitto
  // (il collo del diffusore entra nel plenum). 50 mm copre i tre modelli.
  const bodyAboveM =
    terminal?.family === "EDSC-C"
      ? 0.05
      : Math.max(
          (terminal?.depthMm ?? 0) / 1000,
          ATTACHED_PLENUM_COLLAR_LENGTH_M,
        );
  const plenumAboveM = bodyAboveM + height;
  const aboveCeiling =
    ceiling && !!terminal && roof - face > 1e-6 && roof - face >= plenumAboveM;
  const gap =
    (ceiling ? (terminal?.heightMm ?? 0) : (owner.depthMm ?? 0)) / 2000 +
    plenum.depthMm / 2000;
  const shift = terminal ? trapezoidalMouthShiftM(terminal, plenum) : 0;
  return {
    ...plenum,
    systemId: terminal ? terminal.systemId : system!.id,
    roomId: owner.roomId,
    floorId: owner.floorId,
    rotation,
    ...(!terminal ? { widthMm: owner.widthMm, heightMm: owner.heightMm } : {}),
    // A soffitto il corpo sta sopra la bocchetta, centrato. Il collo entra nel
    // corpo del diffusore quando è profondo; su una bocchetta senza corpo
    // (EBLS) resta lui a coprire i 60 mm fra plenum e faccia.
    // A soffitto il corpo resta sempre sopra la bocchetta, anche quando il
    // vuoto non basta per tutto l'ingombro: si abbassa fino a stare sotto il
    // solaio e il calcolo delle collisioni segnala l'ingombro. Spostarlo di
    // lato lo lascerebbe appeso nel vuoto, staccato dalla bocchetta.
    position: ceiling
      ? {
          x: owner.position.x - Math.sin(rotation) * shift,
          y: owner.position.y + Math.cos(rotation) * shift,
        }
      : {
          x: owner.position.x + Math.sin(rotation) * gap,
          y: owner.position.y - Math.cos(rotation) * gap,
        },
    elevationM: terminal
      ? ceiling
        ? aboveCeiling
          ? face + bodyAboveM + height / 2
          : // Vuoto insufficiente: il corpo resta sopra la bocchetta (bordo
            // inferiore almeno alla faccia) e si abbassa solo se serve a non
            // sfondare il solaio. Se il vuoto non basta comunque, il corpo
            // attraversa il solaio e il calcolo delle collisioni lo segnala.
            Math.max(face + height / 2, roof - height / 2)
        : face - shift
      : room.heightM - owner.heightMm / 2000 - 0.05,
  };
}
