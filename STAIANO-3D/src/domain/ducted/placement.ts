import type {
  ManualDuctedMachine,
  Plenum,
  Point,
  Project,
} from "@/schemas/project";
import { newId } from "@/domain/project";
import { hvacProductAtVersion } from "@/domain/catalogs/hvac";
import { airTerminalFamilyAtVersion } from "@/domain/catalogs/air-terminals";
import { pointInPolygon } from "@/domain/geometry/primitives";
import { calculatePlenum } from "./plenum";
import {
  DEFAULT_MACHINE_PLENUM_DESIGN,
  machinePlenumGeometry,
  type MachinePlenumGeometry,
} from "./machine-plenum";
import type { PlenumBranch } from "./plenum";
import { defaultPlenumMaterial } from "./plenum-material";
import { ductedMachineElevationM, ductedMachineForDevice } from "./machine";

export function placeDuctedMachine(
  project: Project,
  systemId: string,
  roomId?: string,
): Project {
  const system = project.hvacSystems.find(
    (s) => s.id === systemId && s.type === "ducted",
  );
  const room = project.rooms.find(
    (r) => r.id === (roomId ?? system?.roomIds[0]),
  );
  // La macchina può stare in una stanza che non climatizza (locale tecnico,
  // ripostiglio): conta solo che il contorno sia chiuso e la scala verificata.
  if (
    !system ||
    !room ||
    room.geometryStatus !== "closed" ||
    !project.floors.find((floor) => floor.id === room.floorId)?.scaleVerified
  )
    throw new Error("Stanza valida con scala verificata necessaria.");
  const product = hvacProductAtVersion(system.productId, system.catalogVersion);
  const dims = system.genericMachine ?? product;
  if (!dims?.widthMm || !dims.heightMm || !dims.depthMm)
    throw new Error(
      "Ingombro macchina non disponibile: inserire le dimensioni reali della macchina manuale.",
    );
  const existing = system.indoorUnits[0];
  const machine = {
    id: existing?.id ?? newId(),
    roomId: room.id,
    floorId: room.floorId,
    wallId: null,
    position: existing?.roomId === room.id ? existing.position : room.centroid,
    rotation: existing?.rotation ?? 0,
    widthMm: dims.widthMm,
    heightMm: dims.heightMm,
    depthMm: dims.depthMm,
    productId: system.productId,
    catalogVersion: system.catalogVersion,
    locked: existing?.locked ?? false,
  };
  return {
    ...project,
    hvacSystems: project.hvacSystems.map((s) =>
      s.id === systemId ? { ...s, indoorUnits: [machine] } : s,
    ),
  };
}

/**
 * Plenum della macchina: al massimo uno di mandata e uno di ripresa, anche se
 * storici (senza attachmentId) o collegati direttamente all'unità interna.
 */
export function machinePlenums(project: Project, systemId: string): Plenum[] {
  const system = project.hvacSystems.find(
    (item) => item.id === systemId && item.type === "ducted",
  );
  if (!system) return [];
  return project.plenums.filter(
    (plenum) =>
      plenum.systemId === systemId &&
      (plenum.attachmentId === undefined ||
        plenum.attachmentId === null ||
        system.indoorUnits.some((unit) => unit.id === plenum.attachmentId)),
  );
}

/** Lati con bocchette collegate ma senza plenum salvato davanti alla macchina: i flessibili restano agganciati in aria. */
export function missingMachinePlenums(
  project: Project,
  systemId: string,
): Array<"supply" | "return"> {
  const saved = machinePlenums(project, systemId);
  return (["supply", "return"] as const).filter(
    (use) =>
      !saved.some((plenum) => plenum.use === use) &&
      project.airTerminals.some(
        (terminal) =>
          terminal.systemId === systemId &&
          terminal.use === use &&
          (terminal.plenumId ||
            (project.ducts ?? []).some(
              (duct) => duct.terminalId === terminal.id,
            )),
      ),
  );
}

/** Create a dedicated saved plenum, never shared with a second autonomous machine. */
export function placePlenum(
  project: Project,
  systemId: string,
  use: "supply" | "return" = "supply",
): Project {
  const existing = machinePlenums(project, systemId);
  if (existing.some((plenum) => plenum.use === use)) return project;
  if (existing.length >= 2)
    throw new Error("La macchina ha già i plenum di mandata e di ripresa.");
  const system = project.hvacSystems.find(
    (s) => s.id === systemId && s.type === "ducted",
  );
  if (!system) throw new Error("Macchina inesistente.");
  const next = system.indoorUnits.length
    ? project
    : placeDuctedMachine(project, systemId);
  const proposed = machinePlenum(next, systemId, use);
  if (!proposed)
    throw new Error(
      use === "supply"
        ? "Attacco di mandata della macchina non disponibile: dichiaralo nella scheda macchina prima di creare il plenum."
        : "Raccordo di ripresa della macchina non dichiarato e nessun attacco di mandata da cui partire: inserisci larghezza e altezza dell’attacco.",
    );
  const plenum = { ...proposed, id: newId() };
  // Il plenum macchina è un corpo a sé: non riassegna la bocchetta.
  return {
    ...next,
    plenums: [...next.plenums, plenum],
  };
}

export function placeSupplyPlenum(project: Project, systemId: string) {
  return placePlenum(project, systemId, "supply");
}

/** The insertion tool accepts a configured machine, never an arbitrary plan point. */
export function addMachinePlenum(project: Project, machineId: string): Project {
  const resolved = ductedMachineForDevice(project, machineId);
  if (!resolved)
    throw new Error(
      "Clicca una macchina configurata per aggiungere il suo plenum.",
    );
  const { system } = resolved;
  if (resolved.locked)
    throw new Error("Sblocca la macchina prima di aggiungere il plenum.");
  const existing = machinePlenums(project, system.id);
  if (existing.length >= 2)
    throw new Error("La macchina ha già i plenum di mandata e di ripresa.");
  return placePlenum(
    project,
    system.id,
    existing.some((p) => p.use === "supply") ? "return" : "supply",
  );
}

export function moveSystemObject(
  project: Project,
  id: string,
  position: Point,
): Project {
  if (![position.x, position.y].every(Number.isFinite))
    throw new Error("Posizione non valida.");
  const plenum = project.plenums.find((pl) => pl.id === id);
  const system = project.hvacSystems.find(
    (s) => s.type === "ducted" && s.indoorUnits.some((u) => u.id === id),
  );
  const item = plenum ?? system?.indoorUnits.find((u) => u.id === id);
  if (!item) return project;
  if (item.locked) throw new Error("Sbloccare l’elemento prima di spostarlo.");
  if (plenum)
    return {
      ...project,
      plenums: project.plenums.map((pl) =>
        pl.id === id ? { ...pl, position, status: "manual" } : pl,
      ),
    };
  const room = project.rooms.find(
    (r) => r.floorId === item.floorId && pointInPolygon(position, r.polygon),
  );
  return {
    ...project,
    hvacSystems: project.hvacSystems.map((s) =>
      s.id === system!.id
        ? {
            ...s,
            indoorUnits: s.indoorUnits.map((u) =>
              u.id === id
                ? { ...u, position, roomId: room?.id ?? u.roomId }
                : u,
            ),
          }
        : s,
    ),
  };
}

/**
 * Unità interna di un plenum macchina: match diretto su `attachmentId`. Con
 * `attachmentId` assente o vuoto (plenum storico o creato dal click sulla
 * macchina, senza `connectPlenum`) l'unità è determinabile solo se il sistema
 * ne ha una sola: con più unità interne non si indovina la prima.
 */
export function plenumMachineUnit(project: Project, plenum: Plenum) {
  const system = project.hvacSystems.find(
    (s) => s.id === plenum.systemId && s.type === "ducted",
  );
  if (!system) return undefined;
  if (plenum.attachmentId)
    return system.indoorUnits.find((unit) => unit.id === plenum.attachmentId);
  return system.indoorUnits.length === 1 ? system.indoorUnits[0] : undefined;
}

/**
 * Geometria di massima quando il calcolo completo non è disponibile (scala o
 * portate ancora da verificare): il corpo si allarga comunque per ospitare gli
 * stacchi dichiarati, invece di schiacciarli sulla sola bocca della macchina.
 */
function provisionalMachineGeometry(
  project: Project,
  plenum: Plenum,
  sides: readonly ("front" | "left" | "right" | undefined)[],
  branches: readonly PlenumBranch[],
  /** Corpo salvato intoccabile: la scatola resta quella, senza transizione. */
  preserveSavedBody = false,
): MachinePlenumGeometry | null {
  if (!plenum.systemId) return null;
  const system = project.hvacSystems.find(
    (s) => s.id === plenum.systemId && s.type === "ducted",
  );
  const machineUnit = system ? plenumMachineUnit(project, plenum) : undefined;
  if (!system || !machineUnit) return null;
  const count = plenum.directTerminalId
    ? Math.max(0, plenum.portCount ?? 1)
    : Math.max(1, plenum.portCount ?? 1);
  const diameterMm = plenum.portDiameterMm ?? 160;
  // Un numero di stacchi per indice: i rami veri del calcolo portano gli id dei
  // terminali ai percorsi, quelli che mancano restano col diametro dichiarato.
  const packed: PlenumBranch[] = Array.from({ length: count }, (_, index) => {
    const branch = branches[index];
    return branch
      ? {
          ...branch,
          diameterMm: branch.diameterMm ?? diameterMm,
          geometryVerified: true,
        }
      : {
          id: `${plenum.id}:${index}`,
          roomId: plenum.roomId ?? "",
          roomName: "",
          pointIndex: null,
          terminalIds: [],
          terminalModels: [],
          airflowM3h: 0,
          minimumDiameterMm: null,
          diameterMm,
          velocityMs: null,
          verified: true,
          geometryVerified: true,
        };
  });
  const product = hvacProductAtVersion(system.productId, system.catalogVersion);
  // Corpo salvato: la scatola resta larga e alta come il plenum e profonda
  // quanto basta a contenere il collare, senza transizione inventata.
  const collar =
    plenum.designSettings?.collarLengthMm ??
    DEFAULT_MACHINE_PLENUM_DESIGN.collarLengthMm;
  // Corpo salvato: margini ridotti al minimo di fabbrica solo quanto basta a
  // far stare il collare nella faccia, senza gonfiare il corpo oltre la macchina.
  const maxPort = Math.max(0, ...packed.map((port) => port.diameterMm ?? 0));
  const savedEdge = (Math.min(plenum.widthMm, plenum.heightMm) - maxPort) / 2;
  const settings = preserveSavedBody
    ? {
        ...DEFAULT_MACHINE_PLENUM_DESIGN,
        ...plenum.designSettings,
        edgeClearanceMm: Math.max(
          10,
          Math.min(
            DEFAULT_MACHINE_PLENUM_DESIGN.edgeClearanceMm,
            Number.isFinite(savedEdge) ? savedEdge : 10,
          ),
        ),
        minimumBoxDepthMm: Math.min(
          2000,
          Math.max(100, plenum.depthMm - collar),
        ),
      }
    : plenum.designSettings;
  const build = (manual?: ManualDuctedMachine) =>
    machinePlenumGeometry(
      packed,
      product,
      settings ?? undefined,
      manual ?? system.genericMachine,
      plenum.use,
      system.returnConnection,
      true,
      sides,
    );
  // Con il raccordo macchina quotato vale quello; altrimenti la bocca è il corpo
  // già salvato, così la scatola si quota comunque sugli stacchi.
  let geometry = preserveSavedBody ? null : build();
  if (!geometry?.bodyWidthMm) {
    // L'attacco provvisorio è la faccia della macchina, non il corpo salvato:
    // con le quote del corpo la transizione sparisce (transition=0) e la
    // scatola si appoggia alla faccia sporgendo oltre i bordi.
    // (`machineUnit` è risolta in testa: match diretto o unica interna.)
    // L'attacco non supera mai la faccia della macchina: un corpo salvato più
    // grande resta corpo, ma l'inlet si ferma alla faccia e nasce la transizione.
    const faceWidthMm = Math.min(
      plenum.widthMm,
      system.genericMachine?.widthMm ?? machineUnit?.widthMm ?? plenum.widthMm,
    );
    const faceHeightMm = Math.min(
      plenum.heightMm,
      system.genericMachine?.heightMm ??
        machineUnit?.heightMm ??
        plenum.heightMm,
    );
    geometry = build({
      manufacturer: system.genericMachine?.manufacturer ?? "Plenum su misura",
      model: system.genericMachine?.model ?? plenum.model ?? "Plenum su misura",
      maxAirflowM3h: system.genericMachine?.maxAirflowM3h ?? 1,
      widthMm: preserveSavedBody ? plenum.widthMm : faceWidthMm,
      heightMm: preserveSavedBody ? plenum.heightMm : faceHeightMm,
      depthMm: system.genericMachine?.depthMm ?? plenum.depthMm,
      dischargeConnection: {
        connectionWidthMm: preserveSavedBody ? plenum.widthMm : faceWidthMm,
        connectionHeightMm: preserveSavedBody ? plenum.heightMm : faceHeightMm,
        dimensionBasis: "ductOpening",
      },
      returnConnection: system.returnConnection,
    });
  }
  return geometry?.inlet && geometry.bodyWidthMm ? geometry : null;
}

/** Faccia salvata per ogni stacco, nell'ordine dei numeri di stacco. */
function savedPortSides(
  plenum: Plenum,
  count: number,
): ("front" | "left" | "right" | undefined)[] {
  return Array.from({ length: count }, (_, index) => {
    const side =
      plenum.connectionPositions?.[index] ?? plenum.connectionPosition;
    return side === "front" || side === "left" || side === "right"
      ? side
      : undefined;
  });
}

/**
 * Facce che la geometria del plenum macchina sa rappresentare: alto, basso e
 * retro restano al corpo salvato con la vecchia disposizione degli stacchi,
 * perché il corpo macchina non li modella.
 */
function representableSides(plenum: Plenum) {
  return (plenum.connectionPositions ?? [plenum.connectionPosition]).every(
    (side) =>
      side === undefined ||
      side === "front" ||
      side === "left" ||
      side === "right",
  );
}

/** The same saved dimensions and real outlet list feed 3D and dossier views. */
export function placedPlenumGeometry(project: Project, plenum: Plenum) {
  if (
    !plenum.systemId ||
    // `attachmentId` vuoto conta come assente ovunque (resolver incluso):
    // solo una stringa non vuota deve corrispondere a un'unità del sistema.
    (plenum.attachmentId &&
      !project.hvacSystems.some(
        (s) =>
          s.id === plenum.systemId &&
          s.indoorUnits.some((u) => u.id === plenum.attachmentId),
      ))
  )
    return null;
  const result = calculatePlenum(project, plenum.systemId, plenum.use);
  const complete = result.machineGeometry;
  // Faccia che il corpo macchina non sa modellare: valgono corpo salvato e
  // stacchi dichiarati, come prima di questa geometria.
  if (!representableSides(plenum)) return null;
  // Il calcolo copre gli stacchi salvati? Con meno rami di quelli dichiarati
  // (terminali non ancora configurati) si quota sui portCount del plenum.
  const declared = Math.max(1, plenum.portCount ?? 1);
  // Sfilo: la diretta non è uno stacco. Un progetto salvato prima della
  // correzione può avere `portCount` stantio che la include: si sottrae qui,
  // con pavimento ai branch reali (idempotente rispetto ad attachDirectTerminal).
  let declaredEff = declared;
  if (plenum.directTerminalId && declared > result.branches.length) {
    const withoutDirect = {
      ...project,
      plenums: project.plenums.map((p) =>
        p.id === plenum.id ? { ...p, directTerminalId: null } : p,
      ),
    };
    let nDirect = calculatePlenum(
      withoutDirect,
      plenum.systemId,
      plenum.use,
    ).branches.filter((b) =>
      b.terminalIds.includes(plenum.directTerminalId!),
    ).length;
    if (!nDirect) {
      // Clone "unavailable" (branches vuoti per early-return): i porti della
      // diretta si ricavano dalla famiglia di catalogo come in calculatePlenum.
      const direct = project.airTerminals.find(
        (t) => t.id === plenum.directTerminalId,
      );
      if (direct) {
        const variant = airTerminalFamilyAtVersion(
          direct.family,
          direct.catalogVersion,
        )?.variants.find((v) => v.id === direct.productId);
        nDirect = variant?.connectionDiametersMm?.length || 1;
      }
    }
    declaredEff = Math.max(result.branches.length, declared - nDirect);
  }
  const effectivePlenum = plenum.directTerminalId
    ? { ...plenum, portCount: declaredEff }
    : plenum;
  // La lunghezza copre ogni indice di ramo: `machinePlenumGeometry` legge la
  // faccia da `sides[branchIndex]`, e i rami invalidi tengono il loro indice
  // anche se non producono un porto in `complete.ports`.
  const sides = savedPortSides(
    plenum,
    Math.max(
      complete?.ports.length ?? 0,
      result.branches.length,
      declared,
      plenum.connectionPositions?.length ?? 0,
    ),
  );
  const completeCovers =
    !!complete &&
    (complete.ports.length
      ? complete.ports.length >= declaredEff
      : declaredEff <= 1);
  // La geometria completa si ricalcola sulle facce chieste: gli stacchi laterali
  // si impacchettano lungo la profondità, non restano tutti sullo stesso punto.
  const system = project.hvacSystems.find(
    (s) => s.id === plenum.systemId && s.type === "ducted",
  );
  const calculated =
    complete && completeCovers
      ? sides.every((side) => side === undefined)
        ? complete
        : machinePlenumGeometry(
            result.branches,
            system
              ? hvacProductAtVersion(system.productId, system.catalogVersion)
              : null,
            plenum.designSettings ?? complete.settings,
            system?.genericMachine,
            plenum.use,
            system?.returnConnection,
            true,
            sides,
          )
      : // Senza stacchi calcolati la scatola si quota su quelli dichiarati.
        provisionalMachineGeometry(project, effectivePlenum, sides, result.branches);
  // Macchina senza raccordo dichiarato e un solo stacco: il ricalcolo non ha
  // bocca d'ingresso, quindi vale il corpo salvato come ingresso (stessa via
  // dei plenum con più stacchi dichiarati) invece del box solo in filo.
  const withBody = calculated?.bodyWidthMm
    ? calculated
    : provisionalMachineGeometry(project, effectivePlenum, sides, result.branches, true);
  if (
    !withBody?.inlet ||
    !withBody.bodyWidthMm ||
    !withBody.bodyHeightMm ||
    !withBody.totalDepthMm
  )
    return null;
  return placePorts(withBody, plenum.portPositions);
}

/** Posizioni scelte dall'operatore: spostano il collare sulla sua faccia. */
function placePorts(
  geometry: MachinePlenumGeometry,
  positions: Plenum["portPositions"],
): MachinePlenumGeometry {
  if (!positions?.some(Boolean)) return geometry;
  const width = geometry.bodyWidthMm!,
    height = geometry.bodyHeightMm!,
    depth = geometry.boxDepthMm!,
    transition = geometry.transitionDepthMm!;
  return {
    ...geometry,
    ports: geometry.ports.map((port) => {
      const at = positions[port.number - 1];
      if (!at) return port;
      return {
        ...port,
        centerMm: port.face && port.face !== "front"
          ? [port.centerMm[0], at.v * height, transition + (at.u + 0.5) * depth]
          : [at.u * width, at.v * height, port.centerMm[2]],
      };
    }),
  };
}

/**
 * Posa stantia del plenum macchina salvato: la rotazione non è una scelta
 * dell'operatore (il ribaltamento a 180° la rifiuta), quindi si riallinea
 * sempre alla posa sintetica; la posizione si corregge solo se il corpo sta
 * dalla parte sbagliata della macchina. Un plenum bloccato resta com'è.
 */
function correctMachinePlenumPose(project: Project, saved: Plenum): Plenum {
  if (saved.locked) return saved;
  const unit = plenumMachineUnit(project, saved);
  if (!unit) return saved;
  const rotation =
    saved.use === "return" ? unit.rotation + Math.PI : unit.rotation;
  const forward =
    saved.use === "return"
      ? { x: Math.sin(unit.rotation), y: -Math.cos(unit.rotation) }
      : { x: -Math.sin(unit.rotation), y: Math.cos(unit.rotation) };
  const dx = saved.position.x - unit.position.x;
  const dy = saved.position.y - unit.position.y;
  const wrongSide = dx * forward.x + dy * forward.y < 0;
  const turned =
    Math.abs(
      Math.atan2(
        Math.sin(rotation - saved.rotation),
        Math.cos(rotation - saved.rotation),
      ),
    ) > 1e-6;
  if (!wrongSide && !turned) return saved;
  const gap = (unit.depthMm + saved.depthMm) / 2000;
  return {
    ...saved,
    rotation,
    ...(wrongSide
      ? {
          position: {
            x: unit.position.x + forward.x * gap,
            y: unit.position.y + forward.y * gap,
          },
        }
      : {}),
  };
}

/** Saved or catalogue-sized body, shared by the channel view and its endpoints. */
export function machinePlenum(
  project: Project,
  systemId: string,
  use: "supply" | "return",
): Plenum | null {
  const saved = project.plenums.find(
    (p) =>
      p.systemId === systemId &&
      p.use === use &&
      (p.attachmentId === undefined ||
        project.hvacSystems
          .find((s) => s.id === systemId)
          ?.indoorUnits.some((u) => u.id === p.attachmentId)),
  );
  const system = project.hvacSystems.find(
    (s) => s.id === systemId && s.type === "ducted",
  );
  const machine = system?.indoorUnits[0];
  if (!machine) return null;
  const result = calculatePlenum(project, systemId, use);
  const geometry = result.machineGeometry;
  if (
    !geometry?.bodyWidthMm ||
    !geometry.bodyHeightMm ||
    !geometry.totalDepthMm
  ) {
    if (!saved || saved.status !== "proposed")
      return saved ? correctMachinePlenumPose(project, saved) : null;
    // Geometria completa assente (macchina bare senza raccordo di catalogo):
    // posa e profondità dalla stessa geometria provvisoria della shell 3D,
    // altrimenti transizione e corpo divergono e il plenum si sfilà.
    const placed = placedPlenumGeometry(project, saved);
    if (!placed?.totalDepthMm) return saved;
    const forward =
      use === "supply"
        ? { x: -Math.sin(machine.rotation), y: Math.cos(machine.rotation) }
        : { x: Math.sin(machine.rotation), y: -Math.cos(machine.rotation) };
    const gap = (machine.depthMm + placed.totalDepthMm) / 2000;
    return {
      ...saved,
      position: {
        x: machine.position.x + forward.x * gap,
        y: machine.position.y + forward.y * gap,
      },
      rotation:
        use === "supply" ? machine.rotation : machine.rotation + Math.PI,
      widthMm: placed.bodyWidthMm ?? saved.widthMm,
      heightMm: placed.bodyHeightMm ?? saved.heightMm,
      depthMm: placed.totalDepthMm,
      elevationM: ductedMachineElevationM(project, system, machine),
    };
  }
  // La mandata esce davanti alla macchina; la ripresa sta dietro, con la
  // transizione rivolta verso l'attacco della macchina.
  const forward =
    use === "supply"
      ? { x: -Math.sin(machine.rotation), y: Math.cos(machine.rotation) }
      : { x: Math.sin(machine.rotation), y: -Math.cos(machine.rotation) };
  const gap = (machine.depthMm + geometry.totalDepthMm) / 2000;
  const plenum: Plenum = {
    id: `machine-plenum:${systemId}:${use}`,
    systemId,
    use,
    floorId: machine.floorId,
    roomId: machine.roomId,
    position: {
      x: machine.position.x + forward.x * gap,
      y: machine.position.y + forward.y * gap,
    },
    rotation: use === "supply" ? machine.rotation : machine.rotation + Math.PI,
    widthMm: geometry.bodyWidthMm,
    heightMm: geometry.bodyHeightMm,
    depthMm: geometry.totalDepthMm,
    elevationM: ductedMachineElevationM(project, system!, machine),
    model: `${use === "supply" ? "Mandata" : "Ripresa"} su misura / ${result.machineModel ?? system.productId}`,
    material: defaultPlenumMaterial(use),
    status: "proposed",
    locked: false,
    designSettings: geometry.settings,
  };
  return saved
    ? saved.status === "proposed"
      ? { ...saved, ...plenum, id: saved.id, locked: saved.locked }
      : correctMachinePlenumPose(project, saved)
    : plenum;
}
