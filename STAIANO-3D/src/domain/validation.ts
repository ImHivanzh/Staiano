import type { Point, Project, Selection } from "@/schemas/project";
import {
  area,
  distance,
  onSegment,
  pointInPolygon,
  selfIntersects,
  projection,
} from "./geometry/primitives";

/** Dentro o appoggiato al bordo: il contorno disegnato tocca la faccia del muro. */
function insideOrOn(point: Point, polygon: Point[]) {
  return (
    pointInPolygon(point, polygon) ||
    polygon.some((p, i) =>
      onSegment(point, p, polygon[(i + 1) % polygon.length]),
    )
  );
}
import { overlappingPolygons } from "./geometry/rooms";
import { roomWallSpan } from "./geometry/placement";
import {
  validateCeilingBand,
  minimumCeilingHeightM,
  roofHeightAt,
} from "./geometry/ceilings";
import {
  fanCoilCeilingRange,
  fanCoilRecessedWallValid,
} from "./fan-coils/placement";
import { radiatorProductAtVersion } from "./catalogs/radiators";
import { elementOutputAtDeltaT, radiatorWidth } from "./radiators/size";
import { airTerminalFamilyAtVersion } from "./catalogs/air-terminals";
import { hvacProductAtVersion } from "./catalogs/hvac";
import { maximumAirflowOption } from "./catalogs/hvac-airflow";
import { ductedRoomAllocation } from "./ducted/apply";
import { terminalMachineCollision } from "./ducted/graphic-installation";
import { ductedMaximumAirflow, machineLoadDivisor } from "./ducted/machine";
import { footprintInsideRoom } from "./geometry/footprint";
import {
  legacyTerminalCheck,
  needsTerminalReconfiguration,
} from "./air-terminals/legacy";
import { validateSplitSystem } from "./air-conditioning/validate";
import { validateVrvSystem } from "./air-conditioning/vrv-validate";
import {
  hvacOutdoorDimensions,
  outdoorNotPlacedMessage,
} from "./air-conditioning/outdoor";
import {
  projectDeviceEnvelopes,
  deviceEnvelopeInsideRoom,
  deviceEnvelopesOverlap,
} from "./geometry/device-envelope";
import { deviceCodes } from "@/services/export/device-codes";
import { systemLinearBalances } from "./air-terminals/linear-meters";
import { wallTerminalExtentMm } from "./air-terminals/wall-level";
import { calculatePlenum } from "./ducted/plenum";
import {
  placedPlenumGeometry,
  machinePlenum,
  machinePlenums,
  missingMachinePlenums,
  plenumMachineUnit,
} from "./ducted/placement";
import {
  beamRecessedIds,
  isBeam,
  isCasing,
  isPanelled,
  pillarFootprint,
  pillarFootprintContains,
  pillarNoun,
  pillarPlural,
  pillarSpanM,
} from "./geometry/pillars";
import {
  convexFootprintsOverlap,
  footprintCorners,
} from "./geometry/footprint";
import { ductRoute } from "./ducted/routes";
import { refrigerantRoute } from "./air-conditioning/outdoor";
import { hydronicPipeRoute } from "./hydronic/routes";
import {
  attachedPlenumPorts,
  plenumConnectionSide,
  terminalPlenum,
  withCatalogueBody,
} from "./ducted/attached-plenums";
import { flexibleDuctCurve } from "./ducted/flexible-curve";
import {
  flexibleDuctMinimumRadiusFactor,
  flexibleDuctProducts,
} from "./catalogs/flexible-ducts";
import { ductAirVelocityMs } from "./ducted/airflow";
import { formatNumber } from "@/utils/format";
import {
  wallCavityGeometry,
  wallCavityPolygons,
} from "./ducted/wall-cavity";
import { ductScenePaths, findDuctCollisions } from "./ducted/collisions";
import { validateHydronicSystem } from "./hydronic/validation";
import { designRadiantFloor } from "./thermal/radiant-floor";
import { scenarioProject } from "./scenarios";
import {
  fanCoilDefaultPanelType,
  fanCoilMaximumPoint,
  fanCoilProductAtVersion,
  fanCoilControlAtVersion,
  fanCoilPanelDimensions,
  controllerBoardFor,
  isRecessedFanCoil,
} from "./catalogs/fan-coils";
export type Check = {
  code: string;
  status: "valid" | "warning" | "invalid";
  message: string;
  entityId?: string;
  openingId?: string;
};
export type CheckFilterStatus = "problems" | "invalid" | "warning" | "all";

export function filterProjectChecks(
  project: Project,
  checks: Check[],
  filter: { status: CheckFilterStatus; floorId: string; roomId: string },
): Check[] {
  const generalCodes = ["walls", "closure", "rooms", "overlap"];
  const rank = { invalid: 0, warning: 1, valid: 2 };
  return checks
    .filter((check) => {
      if (filter.status === "problems" && check.status === "valid")
        return false;
      if (
        !["all", "problems"].includes(filter.status) &&
        check.status !== filter.status
      )
        return false;
      if (
        (!filter.floorId && !filter.roomId) ||
        generalCodes.includes(check.code)
      )
        return true;
      const target = resolveCheckTarget(project, check.entityId);
      if (!target) return true;
      const duct = project.ducts?.find((item) => item.id === check.entityId);
      const system =
        project.hvacSystems.find(
          (item) => item.id === check.entityId || item.id === duct?.systemId,
        ) ??
        project.hydronicSystems?.find(
          (item) =>
            item.id === check.entityId ||
            item.outdoorUnit.id === check.entityId,
        );
      const device = [
        ...project.radiators,
        ...project.airTerminals,
        ...(project.fanCoils ?? []),
        ...project.plenums,
        ...(project.pillars ?? []),
        ...project.hvacSystems.flatMap((item) => item.indoorUnits),
      ].find((item) => item.id === target.selection?.id);
      const relatedRooms = project.rooms.filter((room) =>
        system
          ? system.roomIds.includes(room.id)
          : target.selection?.kind === "room"
            ? room.id === target.selection.id
            : target.selection?.kind === "wall"
              ? room.wallIds.includes(target.selection.id)
              : device && "roomId" in device && device.roomId
                ? device.roomId === room.id
                : room.floorId === target.floorId,
      );
      if (
        filter.floorId &&
        target.floorId !== filter.floorId &&
        !relatedRooms.some((room) => room.floorId === filter.floorId)
      )
        return false;
      return (
        !filter.roomId || relatedRooms.some((room) => room.id === filter.roomId)
      );
    })
    .toSorted((a, b) => rank[a.status] - rank[b.status]);
}
/**
 * Perché un canale non ha percorso, seguendo i rami di `computeDuctRoute`:
 * prima le cause strutturali (riferimenti orfani, stacchi mancanti, raccordi
 * manuali impossibili), poi il mancato passaggio geometrico. La sola
 * "rigenerazione" non risolve i casi di geometria o di stacchi.
 */
function ductMissingRouteReason(
  p: Project,
  duct: NonNullable<Project["ducts"]>[number],
) {
  const terminal = p.airTerminals.find((t) => t.id === duct.terminalId);
  const plenum = p.plenums.find((pl) => pl.id === duct.plenumId);
  if (!plenum)
    return "il plenum collegato non esiste nel progetto (riferimento orfano): ricollega il canale con lo strumento Canale (K) o rigenerane la proposta.";
  if (duct.terminalId && !terminal)
    return "la bocchetta collegata non esiste nel progetto: ricollega il canale alla bocchetta esistente.";
  const machine = p.hvacSystems.find((s) => s.id === duct.systemId)
    ?.indoorUnits[0];
  if (!machine)
    return "la macchina collegata non esiste nel progetto: ricollega il canale a una macchina presente.";
  if (!p.rooms.some((r) => r.id === machine.roomId))
    return "la stanza della macchina non è risolvibile (stanza eliminata o macchina fuori dalle stanze): sposta la macchina in una stanza valida, poi rigenera i percorsi.";
  const source = terminal && machinePlenum(p, duct.systemId, terminal.use);
  const branch = Number(duct.branchId?.split(":").at(-1) ?? 0);
  if (source?.attachmentId && branch >= (source.portCount ?? 1))
    return `il plenum della macchina ha ${source.portCount ?? 1} stacchi ma il ramo ${branch + 1} ne richiede uno in più: aumenta il numero stacchi del plenum macchina.`;
  if (p.walls.some((w) => w.floorId === plenum.floorId && w.drillable === false))
    return "nessun passaggio senza forare un muro dichiarato non forabile: rendi forabile il muro sul tragitto, sposta il terminale o disegna il percorso a mano.";
  if (terminal?.mounting === "wall" && terminal.wallId) {
    const wall = p.walls.find(
      (w) => w.id === terminal.wallId && w.floorId === terminal.floorId,
    );
    if (wall?.drywall && !wallCavityGeometry(p, terminal))
      return "controparete dichiarata ma non associata alla stanza della bocchetta: associa il cartongesso alla stanza del terminale, così il flessibile può scendere nell'intercapedine.";
  }
  const manualLeadsMissing =
    "il raccordo del percorso manuale non si può costruire: manca il plenum della macchina da cui partire; posizionalo con lo strumento Plenum e rigenera i percorsi.";
  const machinePlenumMissing =
    "manca il plenum della macchina davanti alla macchina: posizionalo con lo strumento Plenum, poi rigenera i percorsi.";
  // Ramo A: il plenum del canale è agganciato alla bocchetta, si parte dalla
  // macchina (`machineDuctStart`): stacco d'arrivo e partenza sono qui.
  if (
    plenum.attachmentId &&
    p.airTerminals.some((t) => t.id === plenum.attachmentId)
  ) {
    if (terminal && !attachedPlenumPorts(p, plenum)[branch])
      return "lo stacco del plenum della bocchetta non esiste per questo ramo (numero stacchi ridotto): aumenta gli stacchi del plenum della bocchetta o rigenera i percorsi.";
    if (!source)
      return duct.routing === "manual" && duct.kind === "flexible"
        ? manualLeadsMissing
        : machinePlenumMissing;
    if (terminal) {
      const geometry = placedPlenumGeometry(p, source);
      // Senza geometria piazzata (plenum macchina senza `attachmentId` in un
      // sistema multi-unità: il provvisorio non indovina la macchina) gli
      // stacchi complete di `calculatePlenum`, indipendenti dal resolver,
      // contano comunque verso la bocchetta: niente falso "nessuno stacco".
      // Copre anche un `attachmentId` stale non risolvibile (oggi irraggiungibile via `machinePlenum`).
      const starts = geometry
        ? geometry.ports.filter((port) =>
            port.branch.terminalIds.includes(terminal.id),
          ).length
        : source.attachmentId && plenumMachineUnit(p, source)
          ? attachedPlenumPorts(p, source).length
          : source.systemId
            ? (calculatePlenum(p, source.systemId, source.use)
                .machineGeometry?.ports.filter((port) =>
                  port.branch.terminalIds.includes(terminal.id),
                ).length ?? 0)
            : 0;
      if (!starts)
        return "nessuno stacco del plenum macchina parte verso questa bocchetta (stacchi sbilanciati): rigenera gli stacchi del plenum macchina, poi i percorsi.";
      if (branch >= starts)
        return "lo stacco di partenza sul plenum macchina manca per questo ramo (stacchi sbilanciati): allinea numero e assegnazione degli stacchi del plenum macchina.";
    }
  } else if (terminal && !terminalPlenum(p, terminal)) {
    return "la bocchetta non ha un plenum collegato: crealo con lo strumento Plenum e collegalo, poi rigenera i percorsi.";
  } else if (terminal) {
    // Ramo B: partenza da uno stacco della geometria piazzata del plenum.
    const port = placedPlenumGeometry(p, plenum)?.ports.find(
      (candidate) => candidate.branch.id === duct.branchId,
    );
    if (!port)
      return "lo stacco di questo ramo non è presente nella geometria piazzata del plenum (plenum non piazzato o stacchi rigenerati): piazza il plenum e rigenera gli stacchi, poi i percorsi.";
    const targetIndex = port.branch.terminalPortIndex ?? 0;
    const targetBody = terminalPlenum(p, terminal);
    if (targetBody && !attachedPlenumPorts(p, targetBody)[targetIndex])
      return "lo stacco del plenum della bocchetta non esiste per questo ramo (numero stacchi ridotto): aumenta gli stacchi del plenum della bocchetta o rigenera i percorsi.";
    if (
      duct.kind === "flexible" &&
      duct.routing === "manual" &&
      !source
    )
      return manualLeadsMissing;
  }
  if (terminal?.mounting === "wall" && terminal.wallId) {
    const wall = p.walls.find(
      (w) => w.id === terminal.wallId && w.floorId === terminal.floorId,
    );
    const body = terminalPlenum(p, terminal);
    if (wall && body && !wallCavityGeometry(p, terminal)) {
      const dx = wall.end.x - wall.start.x,
        dy = wall.end.y - wall.start.y,
        length = Math.hypot(dx, dy);
      if (length > 1e-6) {
        const nx = -dy / length,
          ny = dx / length,
          mid = {
            x: (wall.start.x + wall.end.x) / 2,
            y: (wall.start.y + wall.end.y) / 2,
          },
          side = Math.sign(
            (terminal.position.x - mid.x) * nx +
              (terminal.position.y - mid.y) * ny,
          );
        if (side) {
          const towardRoom = { x: nx * side, y: ny * side },
            plenumDistance =
              (body.position.x - mid.x) * towardRoom.x +
              (body.position.y - mid.y) * towardRoom.y;
          if (plenumDistance < wall.thickness / 2 - 0.02)
            return "il plenum della bocchetta sta dietro il muro pieno senza intercapedine modellata: dichiara il cartongesso (controparete) dietro la bocchetta, sposta il plenum dalla parte della stanza o cambia la faccia dello stacco, poi rigenera i percorsi.";
        }
      }
    }
  }
  if (
    terminal &&
    p.plenums.some(
      (pl) =>
        pl.attachmentId === terminal.id || pl.directTerminalId === terminal.id,
    )
  )
    return "nessun percorso flessibile possibile fra i due plenum (poco spazio sopra il controsoffitto o curve troppo strette): cambia il lato dello stacco, sposta un plenum o traccia il percorso a mano.";
  return "attacco o collegamento non disponibile; rigenerare la proposta.";
}

// Gli esiti restano legati all'identità dell'oggetto progetto e alla firma del
// suo contenuto: più schermate verificano lo stesso progetto a ogni render
// senza ripetere il calcolo, ma una mutazione sul posto invalida la cache.
const projectChecks = new WeakMap<
  Project,
  { signature: string | null; revision: number | null; checks: Check[] }
>();

/** Firma del contenuto, senza lo sfondo del piano (fino a 28 MB di data URL). */
const projectSignature = (p: Project) =>
  JSON.stringify(p, (key, value) => (key === "dataUrl" ? undefined : value));

/**
 * Verifica il progetto. L'esito è riusato fra chiamate sullo stesso oggetto
 * finché la firma non cambia; l'array restituito è una copia, gli elementi
 * sono condivisi fra i chiamanti.
 *
 * Con `revision` (quella dello store, valida solo se il chiamante passa lo
 * stesso oggetto progetto che la revision descrive) la firma è la revision
 * stessa: niente `JSON.stringify` intero. Senza revision resta la firma sul
 * contenuto, che intercetta anche le mutazioni sul posto.
 */
export function validateProject(p: Project, revision?: number): Check[] {
  // Scenario attivo: i controlli vedono solo gli impianti di quello scenario.
  const view = scenarioProject(p, p.activeScenarioId ?? null);
  const cached = projectChecks.get(p);
  if (revision !== undefined) {
    if (cached?.revision === revision) return cached.checks.slice();
    const checks = collectChecks(view);
    projectChecks.set(p, { signature: null, revision, checks });
    return checks.slice();
  }
  const signature = projectSignature(p);
  if (cached?.signature === signature) return cached.checks.slice();
  const checks = collectChecks(view);
  projectChecks.set(p, { signature, revision: null, checks });
  return checks.slice();
}

function collectChecks(p: Project): Check[] {
  const checks: Check[] = [];
  const codes = deviceCodes(p);
  for (const room of p.rooms)
    for (const band of room.ceilingBands ?? []) {
      try {
        validateCeilingBand(p, room, band);
      } catch (e) {
        checks.push({
          code: "ceilingBand",
          status: "invalid",
          entityId: room.id,
          message: `${band.name}: ${e instanceof Error ? e.message : "geometria da verificare"}`,
        });
      }
    }
  for (const draft of p.equipmentDrafts ?? [])
    checks.push({
      code: "equipment-incomplete",
      status: "warning",
      entityId: draft.roomId,
      message: `${draft.type === "radiator" ? "Radiatore" : draft.type === "fanCoil" ? "Ventilconvettore" : "Split"} da configurare: escluso da calcoli e computi.`,
    });
  for (const draft of p.heatPumpDrafts ?? [])
    checks.push({
      code: "heat-pump-incomplete",
      status: "warning",
      entityId: draft.id,
      message: "Pompa di calore da configurare: esclusa da calcoli e computi.",
    });
  for (const draft of p.ductedDrafts ?? [])
    checks.push({
      code: "ducted-incomplete",
      status: "warning",
      entityId: draft.roomId,
      message: `${draft.kind === "machine" ? "Macchina canalizzata" : "Bocchetta"} da configurare: esclusa da calcoli e computi.`,
    });
  for (const system of p.hydronicSystems ?? []) {
    const result = validateHydronicSystem(p, system);
    checks.push({
      code: "hydronicCapacity",
      status: result.capacityCovered ? "valid" : "warning",
      entityId: system.outdoorUnit.id,
      message: `${codes.get(system.id)}: pompa caldo ${Math.round(result.heatingW)} W / freddo ${Math.round(result.coolingW)} W; fabbisogno ${Math.round(result.designLoadW)} W alle condizioni selezionate.`,
    });
    checks.push(
      ...result.warnings.map((message) => ({
        code: "hydronicCheck",
        status: "warning" as const,
        entityId: system.outdoorUnit.id,
        message: `${codes.get(system.id)}: ${message}`,
      })),
    );
  }
  // Un muro non forabile può lasciare una linea senza percorso: va detto.
  if (p.walls.some((w) => w.drillable === false)) {
    const lines = [
      ...p.hvacSystems.flatMap((system) =>
        system.outdoorUnit && system.type !== "ducted"
          ? system.indoorUnits.map((unit) => ({
              id: unit.id,
              floorId: unit.floorId,
              route: refrigerantRoute(p, system, unit.id),
            }))
          : [],
      ),
      ...(p.hydronicSystems ?? []).flatMap((system) =>
        system.fanCoilIds.map((id) => ({
          id,
          floorId: system.outdoorUnit.floorId,
          route: hydronicPipeRoute(p, system, id),
        })),
      ),
    ];
    for (const line of lines)
      if (!line.route.length)
        checks.push({
          code: "solidWallRoute",
          status: "warning",
          entityId: line.id,
          message: `${codes.get(line.id) ?? "Unità"}: nessun percorso delle linee senza forare un muro non forabile. Rendi forabile un muro sul tragitto o sposta le unità.`,
        });
  }
  for (const control of p.wallControls ?? []) {
    const installation = p.installations.find(
      (item) => item.id === control.installationId,
    );
    if (control.on && (!installation || !installation.roomIds.length))
      checks.push({
        code: "wallControl",
        status: "warning",
        entityId: control.id,
        message:
          "Comando a parete acceso ma senza impianto collegato: associa un impianto con stanze servite.",
      });
    if (
      (control.systemIds ?? []).some(
        (systemId) =>
          !p.hvacSystems.some((s) => s.id === systemId) &&
          !p.hydronicSystems?.some((s) => s.id === systemId),
      )
    )
      checks.push({
        code: "wallControl",
        status: "warning",
        entityId: control.id,
        message:
          "Comando a parete: una macchina collegata non esiste più. Ricontrolla i collegamenti del comando.",
      });
  }
  for (const unit of p.fanCoils ?? []) {
    const product = fanCoilProductAtVersion(
      unit.productId,
      unit.catalogVersion,
    );
    const point = product && fanCoilMaximumPoint(product).point;
    if (unit.sizePending)
      checks.push({
        code: "fanCoilSizePending",
        status: "invalid",
        entityId: unit.id,
        message: `${codes.get(unit.id)}: ventilconvettore canalizzato NON VALIDO, senza taglia. Collega le bocchette, poi scegli la taglia.`,
      });
    checks.push({
      code: "fanCoilCatalog",
      status: point ? "valid" : "warning",
      entityId: unit.id,
      message: `${codes.get(unit.id)}: ${product?.manufacturer ?? ""} ${product?.model ?? unit.productId}, punto ${point?.label ?? "da verificare"}.`,
    });
    {
      const room = p.rooms.find((item) => item.id === unit.roomId);
      const panel = product
        ? fanCoilPanelDimensions(
            product,
            unit.panelType ?? fanCoilDefaultPanelType(product, unit.mounting),
          )
        : null;
      const range =
        room && product
          ? fanCoilCeilingRange(
              p,
              room,
              {
                ...unit,
                family: product.family,
                model: product.model,
                pipes: product.pipes,
                widthMm: panel?.widthMm ?? product.widthMm,
                heightMm: panel?.heightMm ?? product.heightMm,
                features: product.features,
                ceilingInstallation: product.ceilingInstallation,
              },
              unit.position,
              unit.rotation,
              unit.mounting,
              unit.panelType,
            )
          : null;
      const bottom =
        unit.mounting === "ceiling"
          ? unit.elevationM
          : unit.elevationM - (panel?.heightMm ?? unit.heightMm) / 2000;
      checks.push({
        code: "fanCoilCeiling",
        entityId: unit.id,
        status: !product
          ? "warning"
          : range?.ranges.some(
                (zone) =>
                  bottom >= zone.minM - 1e-7 && bottom <= zone.maxM + 1e-7,
              )
            ? "valid"
            : "invalid",
        message: `${codes.get(unit.id)}: verifica quota del corpo, soffitto e vuoto tecnico${unit.mounting === "ceiling" && product?.ceilingInstallation ? `; quota minima ${product.ceilingInstallation.minFaceHeightM} m, versione orizzontale da verificare sulla targa` : ""}.`,
      });
    }
    if (!point || point.noiseDbA === null || point.noiseDbA > 37)
      checks.push({
        code: "fanCoilNoise",
        status: "warning",
        entityId: unit.id,
        message: `${codes.get(unit.id)}: ${point?.noiseDbA == null ? "rumore non disponibile" : `rumore ${point.noiseDbA} dB(A), oltre il limite 37`}.`,
      });
    if (unit.controllerId) {
      const control = fanCoilControlAtVersion(
        unit.controllerId,
        unit.catalogVersion,
      );
      if (
        !control ||
        !product ||
        controllerBoardFor(product, control) !== unit.controllerBoard
      )
        checks.push({
          code: "fanCoilControl",
          status: "warning",
          entityId: unit.id,
          message: `${codes.get(unit.id)}: comando e scheda non abbinabili secondo la fonte originale.`,
        });
    }
  }
  for (const f of p.floors)
    checks.push({
      code: "scale",
      status: f.scaleVerified ? "valid" : "invalid",
      message: `${f.name}: scala ${f.scaleVerified ? "verificata" : "da calibrare"}`,
      entityId: f.id,
    });
  for (const f of p.floors) {
    if (f.importAnalysis?.candidates?.some((c) => c.status === "pending"))
      checks.push({
        code: "recognitionPending",
        status: "warning",
        entityId: f.id,
        message: `${f.name}: elementi geometrici ancora da confermare.`,
      });
  }
  const badWalls = p.walls.filter(
    (w) => distance(w.start, w.end) < 0.05 || w.thickness <= 0,
  );
  checks.push({
    code: "walls",
    status: badWalls.length ? "invalid" : "valid",
    entityId: badWalls[0]?.id,
    message: badWalls.length
      ? `${badWalls.length} muri non validi`
      : `${p.walls.length} muri validi`,
  });
  const used = new Set(
    p.rooms
      .filter((r) => r.geometryStatus !== "unresolved")
      .flatMap((r) => r.wallIds),
  );
  const open = p.walls.filter((w) => !used.has(w.id));
  if (open.length)
    checks.push({
      code: "closure",
      status: "warning",
      entityId: open[0].id,
      message: `${open.length} muri senza stanza chiusa. Verificare contorni e intersezioni.`,
    });
  if (!p.rooms.length)
    checks.push({
      code: "rooms",
      status: "warning",
      entityId: p.floors[0]?.id,
      message:
        "Nessuna stanza chiusa. Disegnare un contorno o creare un rettangolo.",
    });
  for (const r of p.rooms) {
    const valid =
      r.geometryStatus !== "unresolved" &&
      r.wallIds.length >= 3 &&
      area(r.polygon) > 0 &&
      !selfIntersects(r.polygon) &&
      r.heightM > 0;
    checks.push({
      code: "geometry",
      status: valid ? "valid" : "invalid",
      message: `${r.name || "Senza nome"}: geometria ${valid ? "valida" : r.geometryStatus === "unresolved" ? "da richiudere; ultimo contorno e apparecchi conservati" : "non valida"}`,
      entityId: r.id,
    });
    const betaMethod = p.projectSettings.thermalMethod === "uni12831-beta";
    const betaLoadOk =
      Number.isFinite(r.designLoadW) && r.designLoadW >= 0;
    checks.push({
      code: "thermal",
      status: betaMethod
        ? !betaLoadOk
          ? "invalid"
          : r.conditioningExclusion || r.designLoadW > 0 || r.volumeM3 <= 0
            ? "valid"
            : "warning"
        : valid &&
            Math.abs(
              r.designLoadW -
                (r.conditioningExclusion
                  ? 0
                  : r.volumeM3 * p.projectSettings.coefficientWm3),
            ) < 1e-5
          ? "valid"
          : "invalid",
      message: `${r.name}: ${r.conditioningExclusion ? "ambiente non climatizzato: " + r.conditioningExclusion.reason : betaMethod ? betaLoadOk && r.designLoadW === 0 && r.volumeM3 > 0 ? "fabbisogno UNI 12831 (beta) azzerato con geometria degenere: verificare contorno e altezze" : "fabbisogno UNI 12831 (beta)" : "fabbisogno convenzionale"}`,
      entityId: r.id,
    });
    if (!r.name.trim())
      checks.push({
        code: "name",
        status: "warning",
        message: "Stanza senza nome",
        entityId: r.id,
      });
    const radiators = p.radiators.filter((d) => d.roomId === r.id);
    const configured =
      r.systemType === "floorHeating"
        ? (p.floorHeatingSystems ?? []).some((row) => row.roomId === r.id)
        : r.systemType === "radiator"
          ? radiators.length > 0
          : r.systemType === "fanCoil"
            ? !!p.fanCoils?.some((unit) => unit.roomId === r.id) ||
              // Stanza servita dalla rete aeraulica di un ventilconvettore canalizzato posto altrove.
              p.hvacSystems.some(
                (system) =>
                  system.type === "ducted" &&
                  system.roomIds.includes(r.id) &&
                  system.indoorUnits.length > 0,
              )
            : p.hvacSystems.some(
                (system) =>
                  system.type === r.systemType &&
                  system.roomIds.includes(r.id) &&
                  system.indoorUnits.some(
                    (unit) => system.type === "ducted" || unit.roomId === r.id,
                  ),
              );
    checks.push({
      code: "systemConfiguration",
      status: configured || r.conditioningExclusion ? "valid" : "warning",
      entityId: r.id,
      message: `${r.name || "Senza nome"}: ${r.conditioningExclusion ? "escluso dalla climatizzazione — " + r.conditioningExclusion.reason : configured ? "impianto configurato; verificare potenze e posa nei controlli dedicati" : "impianto da completare: scegliere e inserire gli apparecchi"}.`,
    });
    if (
      r.conditioningExclusion &&
      (radiators.length ||
        p.airTerminals.some((unit) => unit.roomId === r.id) ||
        p.fanCoils?.some((unit) => unit.roomId === r.id) ||
        p.hvacSystems.some((system) => system.roomIds.includes(r.id)) ||
        (p.floorHeatingSystems ?? []).some((row) => row.roomId === r.id) ||
        p.hydronicSystems?.some((system) => system.roomIds.includes(r.id)))
    )
      checks.push({
        code: "excludedRoomEquipment",
        status: "warning",
        entityId: r.id,
        message: `${r.name}: ambiente non climatizzato con apparecchi o impianti ancora associati; verificare e scollegare quelli non previsti. I dati sono conservati.`,
      });
    const systemKinds = new Set<string>(
      p.hvacSystems.filter((s) => s.roomIds.includes(r.id)).map((s) => s.type),
    );
    if (radiators.length) systemKinds.add("radiator");
    if (
      systemKinds.size > 1 ||
      p.hvacSystems.filter((system) => system.roomIds.includes(r.id)).length > 1
    )
      checks.push({
        code: "multipleSystems",
        status: "valid",
        entityId: r.id,
        message: `${r.name}: impianti distinti presenti nella vista complessiva.`,
      });
    if (r.systemType === "radiator") {
      const outputW = radiators.reduce((sum, d) => sum + d.outputW, 0);
      checks.push({
        code: "power",
        status: outputW >= r.designLoadW ? "valid" : "invalid",
        message: `${r.name}: radiatori ${Math.round(outputW)} W / richiesti ${Math.round(r.designLoadW)} W`,
        entityId: r.id,
      });
    }
    if (r.netAreaM2 > 0 && r.designLoadW > 0 && !r.conditioningExclusion)
      for (const row of (p.floorHeatingSystems ?? []).filter(
        (item) => item.roomId === r.id,
      )) {
        try {
          const design = designRadiantFloor({
            areaM2: r.netAreaM2,
            requiredPowerW: r.designLoadW,
            supplyTempC: row.supplyTempC,
            returnTempC: row.returnTempC,
            indoorTempC: row.indoorTempC,
            pipeToSurfaceResistanceM2KperW:
              row.pipeToSurfaceResistanceM2KperW,
            activeAreaFraction: row.activeAreaFraction,
            pipeSpacingMm: row.pipeSpacingMm,
            maxCircuitLengthM: row.maxCircuitLengthM,
            connectionLengthPerCircuitM: row.connectionLengthPerCircuitM,
            maxSurfaceTempC: row.maxSurfaceTempC,
          });
          if (!design.feasible)
            checks.push({
              code: "floorHeating",
              status: "warning",
              entityId: r.id,
              message: `${r.name}: pavimento radiante non fattibile alle temperature impostate: ${design.warnings.join(" ")}`,
            });
        } catch (error) {
          checks.push({
            code: "floorHeating",
            status: "invalid",
            entityId: r.id,
            message: `${r.name}: pavimento radiante con parametri non validi: ${error instanceof Error ? error.message : "valori fuori intervallo supportato"}`,
          });
        }
      }
  }
  let overlap = 0;
  for (const opening of p.openings) {
    const wall = p.walls.find((w) => w.id === opening.wallId);
    const height =
      wall?.height ??
      (Math.max(
        0,
        ...p.rooms
          .filter((r) => r.wallIds.includes(opening.wallId))
          .map((r) => r.heightM),
      ) ||
        p.projectSettings.defaultHeightM);
    const valid =
      wall &&
      opening.offsetM + opening.widthM <=
        distance(wall.start, wall.end) + 1e-7 &&
      opening.heightM +
        (opening.type === "window" ? (opening.sillHeightM ?? 0) : 0) <=
        height + 1e-7;
    checks.push({
      code: "openingDimensions",
      status: valid ? "valid" : "invalid",
      entityId: opening.id,
      message: `${opening.type === "door" ? "Porta" : "Finestra"}: apertura ${valid ? "entro lunghezza e altezza della parete" : "fuori dall’ingombro della parete; correggere le quote"}.`,
    });
    if (opening.type === "window" && opening.sillHeightM === null)
      checks.push({
        code: "openingElevation",
        status: "warning",
        entityId: opening.id,
        message:
          "Finestra: quota davanzale da verificare; il 3D non inventa l’altezza della posa.",
      });
  }
  let overlapRoomId: string | undefined;
  for (let i = 0; i < p.rooms.length; i++)
    for (let j = i + 1; j < p.rooms.length; j++)
      if (
        p.rooms[i].floorId === p.rooms[j].floorId &&
        overlappingPolygons(p.rooms[i].polygon, p.rooms[j].polygon)
      ) {
        overlap++;
        overlapRoomId ??= p.rooms[i].id;
      }
  checks.push({
    code: "overlap",
    status: overlap ? "invalid" : "valid",
    entityId: overlapRoomId,
    message: overlap
      ? `${overlap} sovrapposizioni tra stanze`
      : "Nessuna sovrapposizione tra stanze",
  });
  for (const d of [
    ...p.radiators,
    ...(p.fanCoils ?? []),
    ...p.airTerminals,
    ...p.hvacSystems.flatMap((s) => s.indoorUnits),
  ]) {
    const room = p.rooms.find((r) => r.id === d.roomId);
    const fanUnit = p.fanCoils?.find((unit) => unit.id === d.id);
    const fanProduct = fanUnit
      ? fanCoilProductAtVersion(fanUnit.productId, fanUnit.catalogVersion)
      : null;
    const recessedWall =
      fanUnit?.mounting === "wall" && isRecessedFanCoil(fanProduct);
    checks.push({
      code: "placement",
      status:
        room &&
        (recessedWall && fanUnit && fanProduct
          ? fanCoilRecessedWallValid(p, room, fanUnit, fanProduct)
          : pointInPolygon(d.position, room.polygon))
          ? "valid"
          : "invalid",
      message: `${d.productId}: posizione in stanza`,
      entityId: d.id,
    });
    const wall = p.walls.find((w) => w.id === d.wallId);
    if (wall)
      checks.push({
        code: "dimensions",
        status:
          room && d.widthMm / 1000 <= (roomWallSpan(room, wall)?.lengthM ?? 0)
            ? "valid"
            : "invalid",
        message: `${d.productId}: ingombro su parete`,
        entityId: d.id,
      });
  }
  const envelopes = projectDeviceEnvelopes(p);
  const radiatorIds = new Set(p.radiators.map((unit) => unit.id));
  for (const envelope of envelopes) {
    const room = p.rooms.find((r) => r.id === envelope.roomId);
    const ceiling = p.airTerminals.some(
      (t) => t.id === envelope.deviceId && t.mounting === "ceiling",
    );
    const fanUnit = p.fanCoils?.find((unit) => unit.id === envelope.deviceId);
    const fanProduct = fanUnit
      ? fanCoilProductAtVersion(fanUnit.productId, fanUnit.catalogVersion)
      : null;
    const recessedWall =
      fanUnit?.mounting === "wall" && isRecessedFanCoil(fanProduct);
    checks.push({
      code: "deviceEnvelope",
      status:
        room &&
        (recessedWall && fanUnit && fanProduct
          ? fanCoilRecessedWallValid(p, room, fanUnit, fanProduct)
          : deviceEnvelopeInsideRoom(envelope, room, ceiling, p)) &&
        (!radiatorIds.has(envelope.deviceId) ||
          envelope.maxZ <=
            minimumCeilingHeightM(p, room, envelope.cornersXY) + 1e-7)
          ? "valid"
          : "invalid",
      entityId: envelope.deviceId,
      message: `${codes.get(envelope.deviceId)}: ingombro completo entro la stanza e quota di installazione`,
    });
  }
  const collisions = new Map<string, { count: number; peers: string[] }>();
  for (let i = 0; i < envelopes.length; i++)
    for (let j = i + 1; j < envelopes.length; j++) {
      if (!deviceEnvelopesOverlap(envelopes[i], envelopes[j])) continue;
      for (const [current, other] of [
        [envelopes[i], envelopes[j]],
        [envelopes[j], envelopes[i]],
      ]) {
        const hit = collisions.get(current.deviceId) ?? { count: 0, peers: [] };
        hit.count++;
        if (hit.peers.length < 3) hit.peers.push(codes.get(other.deviceId)!);
        collisions.set(current.deviceId, hit);
      }
    }
  for (const [id, hit] of collisions)
    checks.push({
      code: "deviceCollision",
      status: "invalid",
      entityId: id,
      message: `${codes.get(id)}: ${hit.count} sovrapposizioni fisiche con ${hit.peers.join(", ")}${hit.count > hit.peers.length ? ` e altri ${hit.count - hit.peers.length} apparecchi` : ""}.`,
    });
  // Macchine ducted e plenum macchina sono fuori dagli envelope generici:
  // check dedicato solo bocchette↔(macchina|plenum macchina), stesse
  // esenzioni del collegamento (plenum proprio / diretto sul suo plenum).
  for (const terminal of p.airTerminals) {
    const collision = terminalMachineCollision(p, terminal);
    if (!collision) continue;
    const room = p.rooms.find((item) => item.id === terminal.roomId);
    checks.push({
      code: "terminalMachineCollision",
      status: "invalid",
      entityId: terminal.id,
      message: `${room?.name ?? codes.get(terminal.id)}: bocchetta sovrapposta ${collision === "machine" ? "alla macchina canalizzata" : "al plenum della macchina"}`,
    });
  }
  for (const system of p.hvacSystems.filter((s) => s.type === "split"))
    checks.push(...validateSplitSystem(p, system));
  for (const system of p.hvacSystems.filter((s) => s.type === "vrv"))
    checks.push(...validateVrvSystem(p, system));
  for (const system of p.hvacSystems.filter((s) => s.type === "ducted")) {
    const outdoor = hvacOutdoorDimensions(system);
    if (outdoor && !system.outdoorUnit)
      checks.push({
        code: "ducted-outdoor-unit",
        status: "warning",
        entityId: system.id,
        message: outdoorNotPlacedMessage(outdoor.model),
      });
    for (const balance of systemLinearBalances(p, system.id))
      checks.push({
        code: "linearMeters",
        status: balance.status === "deficit" ? "warning" : "valid",
        entityId: system.id,
        message: `${system.name || codes.get(system.id)} ${balance.use === "supply" ? "mandata" : "ripresa"}: richiesti ${balance.requiredM.toFixed(2)} m, installati ${balance.installedM.toFixed(2)} m, margine ${balance.marginM >= 0 ? "+" : ""}${balance.marginM.toFixed(2)} m.${
          balance.use === "supply" &&
          balance.rooms.some((room) => room.status === "deficit")
            ? ` Mandata da completare in: ${balance.rooms
                .filter((room) => room.status === "deficit")
                .map((room) => room.roomName)
                .join(", ")}.`
            : ""
        }${balance.mixedModels ? ` Modelli misti: capacità ${balance.availableAirflowM3h.toFixed(1)} / ${balance.airflowM3h.toFixed(1)} m³/h; metri riferiti a ${balance.familyCode}.` : ""}`,
      });
    const product = hvacProductAtVersion(
        system.productId,
        system.catalogVersion,
      ),
      load = p.rooms
        .filter((r) => system.roomIds.includes(r.id))
        .reduce((n, r) => n + r.designLoadW, 0),
      // Più macchine sugli stessi ambienti si dividono il carico.
      machineLoad =
        load /
        machineLoadDivisor(
          p,
          system.roomIds,
          system.plannedMachines,
          system.id,
        );
    if (system.fanCoilId) {
      const machine = system.genericMachine;
      checks.push({
        code: "machineCatalog",
        status: machine ? "warning" : "invalid",
        entityId: system.id,
        message: `${system.manufacturer} ${machine?.model ?? system.productId}: ventilconvettore canalizzabile, portata e potenza della massima velocità; prevalenza utile, motore e accessori di canalizzazione da verificare sul catalogo del costruttore.`,
      });
      checks.push({
        code: "machinePower",
        entityId: system.id,
        status:
          machine?.coolingCapacityW === undefined ||
          machine?.heatingCapacityW === undefined
            ? "warning"
            : machine.coolingCapacityW < machineLoad ||
                machine.heatingCapacityW < machineLoad
              ? "warning"
              : "valid",
        message: `${machine?.model ?? system.productId}: potenze del punto di funzionamento; carico per macchina ${Math.round(machineLoad)} W da verificare alle condizioni dell’acqua.`,
      });
      checks.push({
        code: "machineAirflow",
        entityId: system.id,
        status:
          machine &&
          machine.maxAirflowM3h === system.airflowM3h &&
          ductedMaximumAirflow(system) === system.airflowM3h
            ? "warning"
            : "invalid",
        message: `${machine?.model ?? system.productId}: portata del punto di funzionamento ${machine?.maxAirflowM3h ?? "non dichiarata"} m³/h.`,
      });
    } else if (system.genericMachine) {
      const manual = system.genericMachine;
      checks.push({
        code: "machineCatalog",
        status: "warning",
        entityId: system.id,
        message: `${manual.manufacturer} ${manual.model}: macchina inserita manualmente; dati dichiarati dall’operatore.`,
      });
      checks.push({
        code: "machinePower",
        entityId: system.id,
        status:
          manual.coolingCapacityW === undefined ||
          manual.heatingCapacityW === undefined
            ? "warning"
            : manual.coolingCapacityW >= machineLoad &&
                manual.heatingCapacityW >= machineLoad
              ? "warning"
              : "invalid",
        message:
          manual.coolingCapacityW === undefined ||
          manual.heatingCapacityW === undefined
            ? "Macchina inserita manualmente; potenza non dichiarata. Verificare copertura del carico termico."
            : `${manual.model}: potenze dichiarate dall’operatore, copertura del carico per macchina ${Math.round(machineLoad)} W da verificare.`,
      });
      checks.push({
        code: "machineAirflow",
        entityId: system.id,
        status:
          ductedMaximumAirflow(system) === system.airflowM3h
            ? "warning"
            : "invalid",
        message: `${manual.model}: portata massima dichiarata dall’operatore ${manual.maxAirflowM3h} m³/h.`,
      });
    } else {
      checks.push({
        code: "machineCatalog",
        status: product?.pairingVerified ? "valid" : "invalid",
        message: `${product?.indoorModel ?? system.productId}: abbinamento da catalogo`,
        entityId: system.id,
      });
      checks.push({
        code: "machinePower",
        status:
          product &&
          product.coolingCapacityW >= machineLoad &&
          (product.heatingCapacityW ?? 0) >= machineLoad
            ? "valid"
            : "invalid",
        message: `${product?.indoorModel ?? system.productId}: capacità per carico ${Math.round(machineLoad)}W`,
        entityId: system.id,
      });
      checks.push({
        code: "machineAirflow",
        status:
          maximumAirflowOption(product)?.airflowM3h === system.airflowM3h
            ? "valid"
            : "invalid",
        message: `${system.productId}: portata massima da produttore`,
        entityId: system.id,
      });
    }
    for (const roomId of system.roomIds) {
      const allocation = ductedRoomAllocation(p, roomId, system.installationId);
      if (!allocation) continue;
      for (const use of ["supply"] as const) {
        const terms = p.airTerminals.filter(
            (t) =>
              t.roomId === roomId &&
              t.systemId === system.id &&
              t.use === use &&
              !needsTerminalReconfiguration(t),
          ),
          available = terms.reduce((n, t) => n + t.availableAirflowM3h, 0),
          required = terms.reduce((n, t) => n + t.requiredAirflowM3h, 0);
        checks.push({
          code: `${use}Airflow`,
          status:
            terms.length &&
            available >= allocation.airflowM3h &&
            Math.abs(required - allocation.airflowM3h) < 1e-6
              ? "valid"
              : "invalid",
          message: `${p.rooms.find((r) => r.id === roomId)?.name}: ${use === "supply" ? "mandata" : "ripresa"} ${Math.round(available)}m³/h / ${Math.round(allocation.airflowM3h)}m³/h`,
          entityId: roomId,
        });
      }
    }
    const returnCapacity = p.airTerminals
      .filter(
        (terminal) =>
          terminal.systemId === system.id &&
          terminal.use === "return" &&
          !needsTerminalReconfiguration(terminal),
      )
      .reduce((sum, terminal) => sum + terminal.availableAirflowM3h, 0);
    const machineAirflow = ductedMaximumAirflow(system);
    checks.push({
      code: "returnAirflow",
      status:
        machineAirflow !== null && returnCapacity >= machineAirflow
          ? "valid"
          : "invalid",
      message: `${system.name || codes.get(system.id)}: ripresa totale ${Math.round(returnCapacity)} m³/h / ${machineAirflow === null ? "portata macchina da verificare" : `${Math.round(machineAirflow)} m³/h macchina`}`,
      entityId: system.id,
    });
  }
  for (const r of p.radiators) {
    const product = radiatorProductAtVersion(r.productId, r.catalogVersion);
    let expected: number | null = null;
    if (product)
      try {
        expected = elementOutputAtDeltaT(product, r.deltaTK) * r.elements;
      } catch {
        /* Unavailable data stays unverified. */
      }
    checks.push({
      code: "catalog",
      status:
        product && product.commercialElementCounts.includes(r.elements)
          ? "valid"
          : "invalid",
      message: `${r.productId}: configurazione a catalogo`,
      entityId: r.id,
    });
    checks.push({
      code: "output",
      status:
        expected !== null && Math.abs(expected - r.outputW) < 1e-5
          ? "valid"
          : "invalid",
      message: `${r.productId}: resa da formula produttore`,
      entityId: r.id,
    });
    checks.push({
      code: "deltaT",
      status:
        r.deltaTK ===
        (p.installations.find((item) => item.id === r.installationId)
          ?.radiatorDeltaTK ?? p.projectSettings.radiatorDeltaTK)
          ? "valid"
          : "invalid",
      message: `${r.productId}: ΔT impianto ${p.installations.find((item) => item.id === r.installationId)?.radiatorDeltaTK ?? p.projectSettings.radiatorDeltaTK} K`,
      entityId: r.id,
    });
    checks.push({
      code: "productDimensions",
      status:
        product &&
        Math.abs(r.widthMm - radiatorWidth(product, r.elements)) < 1e-5 &&
        r.heightMm === product.heightMm &&
        r.depthMm === product.depthMm
          ? "valid"
          : "invalid",
      message: `${r.productId}: dimensioni originali`,
      entityId: r.id,
    });
  }
  for (const t of p.airTerminals) {
    if (t.manualDimensions)
      checks.push({
        code: "terminalManualDimensions",
        status: "warning",
        entityId: t.id,
        message: `${codes.get(t.id)}: ingombro dichiarato dall’operatore; dimensioni frontali non disponibili nella fonte di catalogo.`,
      });
    if (!t.systemId || !t.plenumId)
      checks.push({
        code: "terminalConnection",
        status: "warning",
        entityId: t.id,
        message: `${codes.get(t.id)}: ${!t.systemId ? "macchina" : "plenum"} non collegato.`,
      });
    if (t.mounting === "wall" && t.wallId) {
      const wall = p.walls.find((w) => w.id === t.wallId);
      if (wall) {
        const angle = Math.atan2(
          wall.end.y - wall.start.y,
          wall.end.x - wall.start.x,
        );
        const along =
          (t.position.x - wall.start.x) * Math.cos(angle) +
          (t.position.y - wall.start.y) * Math.sin(angle);
        const half =
          (t.widthMm / 2000) * Math.abs(Math.cos(t.rotation - angle)) +
          ((t.depthMm ?? 0) / 2000) * Math.abs(Math.sin(t.rotation - angle));
        if (along - half < 0 || along + half > distance(wall.start, wall.end))
          checks.push({
            code: "terminalCorner",
            status: "warning",
            entityId: t.id,
            message: `${codes.get(t.id)}: bocchetta oltre un angolo o la parete disponibile.`,
          });
        const perpendicular = distance(
          t.position,
          projection(t.position, wall.start, wall.end),
        );
        if (
          Math.abs(
            perpendicular -
              (wall.thickness / 2 + (t.depthMm ?? 0) / 2000 + 0.02),
          ) > 0.04 ||
          Math.abs(Math.sin(t.rotation - angle)) > 0.02
        )
          checks.push({
            code: "terminalWall",
            status: "warning",
            entityId: t.id,
            message: `${codes.get(t.id)}: posa fuori dalla faccia interna o orientamento non allineato alla parete.`,
          });
        for (const opening of p.openings.filter((o) => o.wallId === wall.id)) {
          if (
            along + half <= opening.offsetM ||
            along - half >= opening.offsetM + opening.widthM
          )
            continue;
          const bottom = opening.type === "door" ? 0 : opening.sillHeightM;
          const extentMm = wallTerminalExtentMm(t);
          const low = (t.elevationM ?? 0) - extentMm / 2000,
            high = (t.elevationM ?? 0) + extentMm / 2000;
          if (
            bottom === null ||
            Math.min(high, bottom + opening.heightM) > Math.max(low, bottom)
          )
            checks.push({
              code: "terminalOpening",
              status: "warning",
              entityId: t.id,
              openingId: opening.id,
              message: `${codes.get(t.id)}: ${bottom === null ? "possibile " : ""}sovrapposizione con ${opening.type === "door" ? "porta" : "finestra"}${bottom === null ? "; quota davanzale mancante" : ""}.`,
            });
        }
      }
    }
    const legacyCheck = legacyTerminalCheck(t);
    if (legacyCheck) {
      checks.push(legacyCheck);
      continue;
    }
    const family = airTerminalFamilyAtVersion(t.family, t.catalogVersion),
      variant = family?.variants.find((v) => v.id === t.productId),
      op =
        t.operatingPointIndex === null
          ? undefined
          : variant?.operatingPoints[t.operatingPointIndex],
      noise = t.noiseDbA ?? t.noiseUpperBoundDbA;
    checks.push({
      code: "noise",
      status:
        noise === null
          ? "warning"
          : t.use === "return" || noise <= 37
            ? "valid"
            : "invalid",
      message: `${t.productId}: ${noise === null ? "rumore non disponibile" : `${t.noiseLabel} dB(A)`}`,
      entityId: t.id,
    });
    checks.push({
      code: "terminalCatalog",
      status:
        op &&
        op.quality === "valid" &&
        op.noiseDbA === t.noiseDbA &&
        op.noiseUpperBoundDbA === t.noiseUpperBoundDbA &&
        op.pressureDropPa === t.pressureDropPa
          ? "valid"
          : "invalid",
      message: `${t.productId}: dati originali del punto selezionato`,
      entityId: t.id,
    });
    const expected = op
      ? family?.isLinearPerMeter
        ? ((op.airflowPerMeterM3h ?? 0) * t.widthMm) / 1000
        : op.airflowM3h
      : null;
    checks.push({
      code: "terminalCapacity",
      status:
        expected !== null &&
        Math.abs(expected - t.availableAirflowM3h) < 1e-5 &&
        t.availableAirflowM3h >= t.requiredAirflowM3h
          ? "valid"
          : "invalid",
      message: `${t.productId}: portata sufficiente e verificata`,
      entityId: t.id,
    });
    const room = p.rooms.find((r) => r.id === t.roomId);
    if (t.mounting === "ceiling" && room)
      checks.push({
        code: "terminalFootprint",
        status: footprintInsideRoom(
          room,
          t.position,
          t.widthMm / 1000,
          t.heightMm / 1000,
          t.rotation,
        )
          ? "valid"
          : "invalid",
        message: `${t.productId}: ingombro entro il contorno stanza`,
        entityId: t.id,
      });
    if (t.depthMm === null)
      checks.push({
        code: "terminalDepth",
        status: "warning",
        message: `${t.productId}: ingombro assiale completo non disponibile`,
        entityId: t.id,
      });
    if (
      op?.referenceLengthM &&
      Math.abs(t.widthMm / 1000 - op.referenceLengthM) > 1e-7
    )
      checks.push({
        code: "acousticReference",
        status: "warning",
        message: `${t.productId}: rumore riferito a ${op.referenceLengthM}m; linea reale ${t.widthMm / 1000}m da verificare`,
        entityId: t.id,
      });
  }
  for (const system of p.hvacSystems.filter((item) => item.type === "ducted")) {
    // Mandata e ripresa: due plenum al massimo, la ripresa è facoltativa.
    const owned = machinePlenums(p, system.id);
    const uses = owned.map((plenum) => plenum.use);
    if (owned.length > 2 || new Set(uses).size !== uses.length)
      checks.push({
        code: "machinePlenums",
        status: "invalid",
        entityId: owned[0]?.id ?? system.id,
        message: `${codes.get(system.id)}: massimo due plenums per macchina, uno di mandata e uno di ripresa.`,
      });
  }
  for (const plenum of p.plenums) {
    if (!plenum.systemId || plenum.attachmentId !== undefined) continue;
    const result = calculatePlenum(p, plenum.systemId, plenum.use);
    const geometry = placedPlenumGeometry(p, plenum);
    const footprint = footprintCorners(
      plenum.position,
      plenum.widthMm / 1000,
      plenum.depthMm / 1000,
      plenum.rotation,
    );
    const room = p.rooms.find((r) => r.id === plenum.roomId);
    if (
      !room ||
      !footprint.every((point) => pointInPolygon(point, room.polygon)) ||
      (plenum.elevationM ?? 0) - plenum.heightMm / 2000 < 0 ||
      (plenum.elevationM ?? 0) + plenum.heightMm / 2000 > room.heightM
    )
      checks.push({
        code: "plenumEnvelope",
        status: "warning",
        entityId: plenum.id,
        message: `${codes.get(plenum.id)}: ingombro plenum da verificare rispetto alla stanza.`,
      });
    if (
      !geometry?.ports.length ||
      geometry.ports.length !== result.branches.length
    )
      checks.push({
        code: "plenumConnections",
        status: "warning",
        entityId: plenum.id,
        message: `${codes.get(plenum.id)}: ${result.branches.length} attacchi richiesti, ${geometry?.ports.length ?? 0} con geometria verificata.`,
      });
    if (
      geometry?.ports.some(
        (port) =>
          (port.face && port.face !== "front"
            ? Math.abs(
                port.centerMm[2] -
                  (geometry.transitionDepthMm ?? 0) -
                  (geometry.boxDepthMm ?? 0) / 2,
              ) +
                port.diameterMm / 2 >
              (geometry.boxDepthMm ?? 0) / 2
            : Math.abs(port.centerMm[0]) + port.diameterMm / 2 >
              plenum.widthMm / 2) ||
          Math.abs(port.centerMm[1]) + port.diameterMm / 2 >
            plenum.heightMm / 2,
      ) ||
      plenum.depthMm <
        (result.machineGeometry?.transitionDepthMm ?? 0) +
          (result.machineGeometry?.settings.collarLengthMm ?? 0)
    )
      checks.push({
        code: "plenumDimensions",
        status: "warning",
        entityId: plenum.id,
        message: `${codes.get(plenum.id)}: dimensioni incompatibili con transizione o attacchi del plenum.`,
      });
  }
  // Foro impossibile: lo stacco non entra nella faccia risolta del plenum
  // della bocchetta (la shell 3D scarterebbe il foro in silenzio). Vale per
  // il corpo di catalogo risolto, stessa risoluzione dei percorsi.
  for (const plenum of p.plenums) {
    if (!plenum.attachmentId) continue;
    const terminal = p.airTerminals.find((t) => t.id === plenum.attachmentId);
    if (!terminal) continue;
    const body = withCatalogueBody(p, plenum);
    const side = plenumConnectionSide(p, body, 0);
    const diameter = body.portDiameterMm ?? 160;
    const face =
      side === "top" || side === "bottom"
        ? { along: body.widthMm, across: body.depthMm }
        : side === "left" || side === "right"
          ? { along: body.heightMm, across: body.depthMm }
          : { along: body.widthMm, across: body.heightMm };
    if (diameter > Math.min(face.along, face.across))
      checks.push({
        code: "plenumDimensions",
        status: "warning",
        entityId: plenum.id,
        message: `${codes.get(plenum.id)}: stacco Ø${diameter} non entra nella faccia ${side} del plenum (foro impossibile): faccia ${face.along}×${face.across} mm troppo piccola per il diametro; cambia la faccia dello stacco o il plenum.`,
      });
  }
  for (const pillar of p.pillars ?? []) {
    const footprint = pillarFootprint(pillar);
    const noun = pillarNoun(pillar);
    const [low, high] = pillarSpanM(p, pillar);
    const recessed = beamRecessedIds(p, pillar);
    if (
      !p.rooms.some(
        (r) =>
          r.floorId === pillar.floorId &&
          footprint.every((point) => insideOrOn(point, r.polygon)),
      )
    )
      checks.push({
        code: "pillarEnvelope",
        status: "warning",
        entityId: pillar.id,
        message: `${codes.get(pillar.id)}: ${noun} esterno alla geometria utile; verificare posizione e misure.`,
      });
    // L'interno dell'elemento cavo (finto pilastro o falsa trave) è un vuoto:
    // gli apparecchi al suo interno non sono interferenze. I flessibili restano
    // verificati dai corpi dei pannelli.
    if (!isPanelled(pillar))
      for (const e of envelopes.filter((e) => e.floorId === pillar.floorId))
        if (
          e.minZ < high &&
          e.maxZ > low &&
          !recessed.includes(e.deviceId) &&
          convexFootprintsOverlap(footprint, e.cornersXY)
        )
          checks.push({
            code: "pillarCollision",
            status: "warning",
            entityId: e.deviceId,
            message: `${codes.get(e.deviceId)}: interferenza con ${codes.get(pillar.id)}.`,
          });
    if (
      (p.pillars ?? []).some(
        (other) =>
          other.id !== pillar.id &&
          other.floorId === pillar.floorId &&
          isBeam(other) === isBeam(pillar) &&
          convexFootprintsOverlap(footprint, pillarFootprint(other)) &&
          // Il rivestimento che contiene (o è contenuto in) un pilastro non è una sovrapposizione.
          !(
            isCasing(pillar) !== isCasing(other) &&
            (pillarFootprintContains(pillar, other) ||
              pillarFootprintContains(other, pillar))
          ),
      )
    )
      checks.push({
        code: "pillarOverlap",
        status: "invalid",
        entityId: pillar.id,
        message: `${codes.get(pillar.id)}: ${pillarPlural(pillar)} si sovrappongono; correggere prima di usare area e calcoli.`,
      });
  }
  for (const system of p.hvacSystems.filter((s) => s.type === "ducted"))
    for (const use of missingMachinePlenums(p, system.id))
      checks.push({
        code: "machinePlenumMissing",
        status: "warning",
        entityId: system.indoorUnits[0]?.id ?? system.id,
        message: `${system.name}${(() => {
          const room = p.rooms.find(
            (r) => r.id === system.indoorUnits[0]?.roomId,
          );
          return room ? " (" + room.name + ")" : "";
        })()}: manca il plenum di ${use === "supply" ? "mandata" : "ripresa"} davanti alla macchina; i flessibili risultano agganciati in aria. Usa lo strumento Plenum sulla macchina.`,
      });
  for (const duct of p.ducts ?? []) {
    if (duct.kind === "flexible") {
      const product = flexibleDuctProducts.find(
        (item) => item.id === duct.flexibleProductId,
      );
      const velocity = ductAirVelocityMs(p, duct);
      if (
        product &&
        duct.diameterMm &&
        product.diametersMm.includes(duct.diameterMm)
      )
        checks.push({
          code: "ductAirVelocity",
          status:
            velocity === null
              ? "warning"
              : velocity > product.maxAirVelocityMs
                ? "invalid"
                : "valid",
          entityId: duct.id,
          message:
            velocity === null
              ? `${codes.get(duct.id)}: velocità non determinata; manca una portata di ramo univoca. Nessuna ripartizione implicita fra tubi.`
              : `${codes.get(duct.id)}: velocità media ${formatNumber(velocity)} m/s; limite ${product.familyCode} ${product.maxAirVelocityMs} m/s.`,
        });
    }
    const route = ductRoute(p, duct);
    if (
      duct.kind === "flexible" &&
      route.length > 1 &&
      !flexibleDuctCurve(route, duct.diameterMm ?? 160, duct.flexibleProductId)
    )
      checks.push({
        code: "ductBendRadius",
        status: "invalid",
        entityId: duct.id,
        message: `${codes.get(duct.id)}: curva troppo stretta per Ø ${duct.diameterMm ?? 160} mm; spostare i punti del percorso per avere un raggio minimo di ${formatNumber((duct.diameterMm ?? 160) * flexibleDuctMinimumRadiusFactor(duct.flexibleProductId, duct.diameterMm ?? 160))} mm.`,
      });
    if (route.length < 2)
      checks.push({
        code: "ductConnection",
        status: "warning",
        entityId: duct.id,
        message: `${codes.get(duct.id)}: ${ductMissingRouteReason(p, duct)}`,
      });
    const floorId = p.plenums.find((pl) => pl.id === duct.plenumId)?.floorId;
    const terminal = p.airTerminals.find((t) => t.id === duct.terminalId);
    const cavities = floorId ? wallCavityPolygons(p, floorId) : [];
    if (
      route.some(
        (point) =>
          point.elevationM < 0 ||
          !p.rooms.some(
            (r) =>
              r.floorId === floorId &&
              (pointInPolygon(point, r.polygon) ||
                (r.id === terminal?.roomId &&
                  cavities.some((cavity) => pointInPolygon(point, cavity)))) &&
              point.elevationM <= roofHeightAt(p, r, point),
          ),
      )
    )
      checks.push({
        code: "ductEnvelope",
        status: "warning",
        entityId: duct.id,
        message: `${codes.get(duct.id)}: percorso fuori dalla geometria interna o sopra la quota disponibile.`,
      });
  }
  for (const collision of findDuctCollisions(p, ductScenePaths(p)).values())
    checks.push({
      code: "ductCollision",
      status: "invalid",
      entityId: collision.entityId,
      message: `${codes.get(collision.entityId) ?? "Flessibile"}: ${collision.message}`,
    });
  return checks;
}

export function projectProgress(project: Project, checks: Check[]) {
  const geometryCodes = [
    "scale",
    "walls",
    "closure",
    "rooms",
    "geometry",
    "overlap",
    "openingDimensions",
    "openingElevation",
    "recognitionPending",
  ];
  const geometryVerified =
    project.rooms.length > 0 &&
    checks
      .filter((check) => geometryCodes.includes(check.code))
      .every((check) => check.status === "valid");
  const errors = checks.filter((check) => check.status === "invalid").length;
  const warnings = checks.filter((check) => check.status === "warning").length;
  const missingSystems = checks.filter(
    (check) => check.code === "systemConfiguration" && check.status !== "valid",
  ).length;
  return {
    geometryVerified,
    status: errors ? "invalid" : warnings ? "warning" : "valid",
    label: errors
      ? "Errori da correggere"
      : !project.rooms.length
        ? "Ambienti da definire"
        : missingSystems
          ? `Impianti da completare: ${missingSystems}`
          : warnings
            ? "Revisione tecnica richiesta"
            : "Pronto per dossier preliminare",
  };
}

export function resolveCheckTarget(
  project: Project,
  entityId: string | undefined,
): { floorId: string; selection: Selection | null } | null {
  if (!entityId) return null;
  const floor = project.floors.find((item) => item.id === entityId);
  if (floor) return { floorId: floor.id, selection: null };
  const room = project.rooms.find((item) => item.id === entityId);
  if (room)
    return { floorId: room.floorId, selection: { kind: "room", id: room.id } };
  const opening = project.openings.find((item) => item.id === entityId);
  const wall = project.walls.find(
    (item) => item.id === (opening?.wallId ?? entityId),
  );
  if (wall)
    return { floorId: wall.floorId, selection: { kind: "wall", id: wall.id } };
  const duct = project.ducts?.find((item) => item.id === entityId);
  if (duct) {
    const floorId =
      project.plenums.find((item) => item.id === duct.plenumId)?.floorId ??
      project.hvacSystems.find((item) => item.id === duct.systemId)
        ?.indoorUnits[0]?.floorId;
    if (floorId) return { floorId, selection: { kind: "device", id: duct.id } };
  }
  const system = project.hvacSystems.find(
    (item) => item.id === entityId || item.id === duct?.systemId,
  );
  const deviceId =
    (duct && project.plenums.some((plenum) => plenum.id === duct.plenumId)
      ? duct.plenumId
      : system?.indoorUnits[0]?.id) ?? entityId;
  const device = [
    ...project.radiators,
    ...project.airTerminals,
    ...(project.fanCoils ?? []),
    ...project.plenums,
    ...(project.pillars ?? []),
    ...project.hvacSystems.flatMap((item) => item.indoorUnits),
    ...project.hvacSystems.flatMap((item) =>
      item.outdoorUnit ? [item.outdoorUnit] : [],
    ),
    ...(project.hydronicSystems ?? []).map((item) => item.outdoorUnit),
  ].find((item) => item.id === deviceId);
  if (device)
    return {
      floorId: device.floorId,
      selection: { kind: "device", id: device.id },
    };
  const servedRoom = project.rooms.find((item) =>
    system?.roomIds.includes(item.id),
  );
  if (servedRoom)
    return {
      floorId: servedRoom.floorId,
      selection: { kind: "room", id: servedRoom.id },
    };
  return null;
}
