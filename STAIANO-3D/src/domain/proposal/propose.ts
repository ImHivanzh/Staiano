import type { Project, Room } from "@/schemas/project";
import { placeEquipmentDraft } from "@/domain/geometry/equipment-draft";
import { placeHeatPumpDraft } from "@/domain/hydronic/apply";
import { sizeSplitSystems } from "@/domain/air-conditioning/size";
import {
  sizeVrvSystems,
  usableVrvWall,
} from "@/domain/air-conditioning/vrv-size";
import { splitCatalog } from "@/domain/catalogs/splits";
import { vrvCatalog } from "@/domain/catalogs/vrv";
import { hvacCatalog } from "@/domain/catalogs/hvac";
import { sizeRadiatorsAcrossFamilies } from "@/domain/radiators/auto";
import { radiatorProducts } from "@/domain/catalogs/radiators";
import { fanCoilCatalog } from "@/domain/catalogs/fan-coils";
import {
  heatPumpCatalog,
  heatPumpCapacity,
} from "@/domain/catalogs/heat-pumps";
import { heatPumpPreference } from "@/domain/hydronic/size";
import {
  assignInstallationRooms,
  createInstallation,
} from "@/domain/installations";
import { placeDuctedDraft } from "@/domain/ducted/graphic-installation";
import { footprintCorners } from "@/domain/geometry/footprint";
import { pointInPolygon } from "@/domain/geometry/primitives";

/**
 * Proposta impianto (beta, opt-in): solo lettura sul progetto.
 * `buildProposal` non muta il progetto e non viene mai chiamata al
 * caricamento: la bozza in pianta nasce solo da `applyProposal`, invocata
 * dall'interfaccia al secondo click esplicito.
 */
export type ProposalTypology =
  | "split"
  | "vrv"
  | "ducted"
  | "radiatori-pdc"
  | "fan-coil-pdc";

export type ProposalOptions = {
  typology: ProposalTypology;
  /** Piani inclusi; `undefined` = tutti i piani. */
  floorIds?: string[];
};

export type ProposalItem = {
  roomId: string;
  label: string;
  floorId: string;
  loadW: number;
  kind: "split" | "vrv" | "radiator" | "fanCoil" | "ductedTerminal";
  productLabel: string;
  nominalW: number;
  note: string;
};

export type ProposalDuctedMachine = {
  floorId: string;
  roomId: string;
  label: string;
  productLabel: string;
  capacityW: number;
  heatingW: number;
  coolingW: number;
  loadW: number;
  note: string;
  /** Ingombro indoor di catalogo (null se non pubblicato): serve a non nascere macchina/bocchetta sovrapposte. */
  widthMm: number | null;
  depthMm: number | null;
};

export type ProposalHeatPump = {
  floorId: string;
  label: string;
  capacityW: number;
  heatingW: number;
  coolingW: number;
  loadW: number;
  note: string;
};

export type Proposal = {
  typology: ProposalTypology;
  items: ProposalItem[];
  /** Solo typology ducted: una macchina per piano coperto. */
  ductedMachines: ProposalDuctedMachine[];
  /** Max 1 (edificio) per le idroniche, [] altrimenti. */
  heatPumps: ProposalHeatPump[];
  warnings: string[];
  skipped: { roomLabel: string; reason: string }[];
  coveredLoadW: number;
};

export type ProposalApplyResult = {
  project: Project;
  created: number;
  createdLabels: string[];
  failures: { label: string; reason: string }[];
  heatPumpsPlaced: number;
  ductedMachinesPlaced: number;
  notes: string[];
};

const SPLIT_NOTE =
  "Unità esterna/abbinamento da configurare nel pannello Split.";
const ONLY_HEATING_WARNING = "Solo riscaldamento: raffrescamento non coperto.";
/** Limite stanze per sistema del dimensionatore VRV (`sizeVrvSystems`). */
const VRV_MAX_ROOMS_PER_SYSTEM = 6;

function ineligibilityReason(project: Project, room: Room): string | null {
  if (room.conditioningExclusion)
    return "Stanza esclusa dal condizionamento";
  if (room.geometryStatus !== "closed") return "Stanza non chiusa";
  if (
    !project.floors.some(
      (floor) => floor.id === room.floorId && floor.scaleVerified,
    )
  )
    return "Scala del piano non verificata";
  if (!(room.designLoadW > 0)) return "Carico termico non disponibile";
  return null;
}

/** Stanze proponibili: chiuse, scala verificata, carico noto, non escluse. */
export function proposalEligibleRooms(project: Project): Room[] {
  return project.rooms.filter((room) => !ineligibilityReason(project, room));
}

function floorName(project: Project, floorId: string): string {
  return project.floors.find((f) => f.id === floorId)?.name ?? floorId;
}

/** Stanze eleggibili raggruppate per piano, nell'ordine di `project.floors`. */
function eligibleByFloor(
  project: Project,
  rooms: Room[],
): Map<string, Room[]> {
  const byFloor = new Map<string, Room[]>();
  const orderedIds = [
    ...project.floors.map((f) => f.id),
    ...rooms.map((r) => r.floorId),
  ];
  for (const floorId of orderedIds) {
    if (!byFloor.has(floorId)) {
      const floorRooms = rooms.filter((r) => r.floorId === floorId);
      if (floorRooms.length) byFloor.set(floorId, floorRooms);
    }
  }
  return byFloor;
}

const TYPOLOGY_TEXT: Record<
  ProposalTypology,
  { description: string; services: string }
> = {
  split: {
    description:
      "Unità interne split per ambiente, con unità esterne singole o multisplit.",
    services:
      "Riscaldamento e raffrescamento per ambiente, con controllo indipendente.",
  },
  vrv: {
    description:
      "Sistemi VRV/VRF con unità interne per ambiente e unità esterne di gruppo.",
    services:
      "Riscaldamento e raffrescamento per ambiente, con unità esterna condivisa per gruppo.",
  },
  ducted: {
    description:
      "Una macchina canalizzata per piano con bocchette terminali per ambiente.",
    services:
      "Riscaldamento e raffrescamento centralizzati per piano, bocchette per ambiente.",
  },
  "radiatori-pdc": {
    description:
      "Radiatori per ambiente alimentati da una pompa di calore aria-acqua per l'edificio.",
    services: "Solo riscaldamento.",
  },
  "fan-coil-pdc": {
    description:
      "Ventilconvettori per ambiente alimentati da una pompa di calore aria-acqua per l'edificio.",
    services:
      "Riscaldamento e raffrescamento per ambiente, secondo il tipo di unità (2 tubi o 4 tubi).",
  },
};

/**
 * Testo statico per tipologia più cautions calcolate sul progetto
 * (campi di catalogo letti a runtime, mai inventati).
 */
export function assessTypology(
  project: Project,
  typology: ProposalTypology,
  floorIds?: string[],
): { description: string; services: string; cautions: string[] } {
  const eligible = proposalEligibleRooms(project).filter(
    (room) => !floorIds || floorIds.includes(room.floorId),
  );
  const cautions: string[] = [];
  if (typology === "split") {
    const maxSplitW = Math.max(
      0,
      ...splitCatalog.indoorUnits
        .filter(
          (u) => u.nominalCoolingW !== null && u.nominalHeatingW !== null,
        )
        .map((u) => Math.min(u.nominalCoolingW!, u.nominalHeatingW!)),
    );
    const over = eligible.filter((r) => r.designLoadW > maxSplitW).length;
    if (over > 0)
      cautions.push(
        `${over} stanze sopra il campo split: saltate con motivo nella proposta.`,
      );
  } else if (typology === "vrv") {
    cautions.push(
      `Gruppi da max ${VRV_MAX_ROOMS_PER_SYSTEM} stanze per sistema (limite del dimensionatore VRV): oltre, più sistemi.`,
    );
    const maxIndoorW = Math.max(
      0,
      ...vrvCatalog.indoorUnits.map((u) =>
        Math.min(u.nominalCoolingW, u.nominalHeatingW),
      ),
    );
    const over = eligible.filter((r) => r.designLoadW > maxIndoorW).length;
    if (over > 0)
      cautions.push(
        `${over} stanze sopra il campo unità interne VRV: saltate con motivo nella proposta.`,
      );
  } else if (typology === "ducted") {
    cautions.push(
      "Serve spazio tecnico a controsoffitto per macchina e canali: l'app non lo verifica.",
    );
    const ducted = hvacCatalog.products.filter(
      (p) => p.kind === "ducted" && p.heatingCapacityW !== null,
    );
    if (ducted.length) {
      const maxMachineW = Math.max(
        ...ducted.map((p) =>
          Math.min(p.coolingCapacityW, p.heatingCapacityW!),
        ),
      );
      for (const [floorId, rooms] of eligibleByFloor(project, eligible)) {
        const sum = rooms.reduce((s, r) => s + r.designLoadW, 0);
        if (sum > maxMachineW)
          cautions.push(
            `Il piano ${floorName(project, floorId)} supera il campo canalizzato di catalogo.`,
          );
      }
    }
  } else if (typology === "radiatori-pdc") {
    cautions.push(ONLY_HEATING_WARNING);
  } else {
    cautions.push(
      "Con unità 2 tubi il funzionamento è caldo OPPURE freddo per tutto l'edificio; il 4 tubi consente entrambi.",
    );
  }
  return { ...TYPOLOGY_TEXT[typology], cautions };
}

function splitItem(project: Project, room: Room): ProposalItem | null {
  const load = room.designLoadW;
  const manufacturers = [
    ...new Set(splitCatalog.indoorUnits.map((u) => u.manufacturer)),
  ];
  let best: ProposalItem | null = null;
  for (const manufacturer of manufacturers) {
    let solution;
    try {
      solution = sizeSplitSystems(project, [room.id], manufacturer, splitCatalog)[0];
    } catch {
      solution = undefined;
    }
    const assignment = solution?.assignments[0];
    if (!assignment) continue;
    const nominalW = Math.min(assignment.coolingW, assignment.heatingW);
    if (
      assignment.coolingW < load ||
      assignment.heatingW < load ||
      (best && nominalW >= best.nominalW)
    )
      continue;
    best = {
      roomId: room.id,
      label: room.name,
      floorId: room.floorId,
      loadW: load,
      kind: "split",
      productLabel: `${assignment.indoor.manufacturer} ${assignment.indoor.family} ${assignment.indoor.model}`,
      nominalW,
      note: `${SPLIT_NOTE} Soluzione solver: ${assignment.coolingW} W freddo / ${assignment.heatingW} W caldo.`,
    };
  }
  if (best) return best;
  // La bozza nasce al centroide, non a parete: se il solver (che ragiona
  // sulle pareti utilizzabili) non trova nulla, ripiega sulla scelta di
  // catalogo per sola capacità nominale, senza inventare prodotti.
  const candidates = splitCatalog.indoorUnits
    .filter(
      (unit) =>
        unit.nominalCoolingW !== null &&
        unit.nominalHeatingW !== null &&
        unit.nominalCoolingW >= load &&
        unit.nominalHeatingW >= load,
    )
    .sort(
      (a, b) =>
        Math.min(a.nominalCoolingW!, a.nominalHeatingW!) -
          Math.min(b.nominalCoolingW!, b.nominalHeatingW!) ||
        a.id.localeCompare(b.id),
    );
  const unit = candidates[0];
  if (!unit) return null;
  return {
    roomId: room.id,
    label: room.name,
    floorId: room.floorId,
    loadW: load,
    kind: "split",
    productLabel: `${unit.manufacturer} ${unit.family} ${unit.model}`,
    nominalW: Math.min(unit.nominalCoolingW!, unit.nominalHeatingW!),
    note: `${SPLIT_NOTE} Scelta di catalogo per capacità nominale (freddo ${unit.nominalCoolingW} W, caldo ${unit.nominalHeatingW} W); la verifica a parete resta al pannello Split.`,
  };
}

function radiatorItem(project: Project, room: Room): ProposalItem | null {
  const deltaTK = project.projectSettings.radiatorDeltaTK;
  let solution;
  try {
    solution = sizeRadiatorsAcrossFamilies(
      room.designLoadW,
      radiatorProducts,
      deltaTK,
      {},
    )[0];
  } catch {
    return null;
  }
  if (!solution) return null;
  const variant = solution.variant;
  return {
    roomId: room.id,
    label: room.name,
    floorId: room.floorId,
    loadW: room.designLoadW,
    kind: "radiator",
    productLabel: `${variant.manufacturer} ${variant.family} ${variant.model}`,
    nominalW: solution.totalPowerW,
    note: `${solution.elements.join("+")} elementi, ${solution.totalPowerW} W a ΔT ${deltaTK} K (eccesso ${solution.excessW} W).`,
  };
}

function fanCoilItem(room: Room): ProposalItem | null {
  const load = room.designLoadW;
  // Convenzione app: capacità caldo E freddo >= carico (unico designLoadW).
  const candidates = fanCoilCatalog.products.flatMap((product) =>
    product.operatingPoints
      .filter((point) => point.heatingW >= load && point.coolingW >= load)
      .map((point) => ({ product, point })),
  );
  // Tier rumore come in fan-coils/size: quieto certo, poi non pubblicato, poi rumoroso.
  const noiseTier = (noiseDbA: number | null) =>
    noiseDbA === null ? 1 : noiseDbA <= 45 ? 0 : 2;
  candidates.sort((a, b) => {
    const excessA =
      a.point.heatingW - load + (a.point.coolingW - load);
    const excessB =
      b.point.heatingW - load + (b.point.coolingW - load);
    return (
      noiseTier(a.point.noiseDbA) - noiseTier(b.point.noiseDbA) ||
      excessA - excessB ||
      a.product.id.localeCompare(b.product.id) ||
      a.point.label.localeCompare(b.point.label)
    );
  });
  const best = candidates[0];
  if (!best) return null;
  const { product, point } = best;
  return {
    roomId: room.id,
    label: room.name,
    floorId: room.floorId,
    loadW: load,
    kind: "fanCoil",
    productLabel: `${product.manufacturer} ${product.family} ${product.model}`,
    nominalW: Math.min(point.heatingW, point.coolingW),
    note: `Punto ${point.label}: ${point.heatingW} W caldo / ${point.coolingW} W freddo${
      point.noiseDbA !== null
        ? `, rumorosità ${point.noiseDbA} dB(A)`
        : ", rumorosità non pubblicata"
    }. ${
      product.pipes === "2"
        ? "2 tubi: caldo o freddo per tutto l'edificio."
        : "4 tubi: caldo e freddo simultanei possibili."
    }`,
  };
}

/**
 * Una PdC aria-acqua per edificio sulla somma dei carichi coperti.
 * `floorId` proposto: piano coperto più basso (a parità, primo in floors).
 */
function buildingHeatPump(
  project: Project,
  items: ProposalItem[],
  totalW: number,
): ProposalHeatPump | null {
  const floorIndex = new Map(project.floors.map((f, i) => [f.id, i]));
  const floorElevation = (floorId: string) =>
    project.floors.find((f) => f.id === floorId)?.elevationM ?? Infinity;
  const coveredFloorIds = [...new Set(items.map((i) => i.floorId))].sort(
    (a, b) =>
      floorElevation(a) - floorElevation(b) ||
      (floorIndex.get(a) ?? Infinity) - (floorIndex.get(b) ?? Infinity),
  );
  const candidates = heatPumpCatalog.products
    .map((product) => {
      const point =
        product.operatingPoints[1] ?? product.operatingPoints[0];
      return { product, point, capacity: heatPumpCapacity(point) };
    })
    .filter(
      (c) => c.capacity.heatingW >= totalW && c.capacity.coolingW >= totalW,
    )
    .sort(
      (a, b) =>
        heatPumpPreference(a.product) - heatPumpPreference(b.product) ||
        Math.min(a.capacity.heatingW, a.capacity.coolingW) -
          Math.min(b.capacity.heatingW, b.capacity.coolingW) ||
        a.product.widthMm * a.product.depthMm -
          b.product.widthMm * b.product.depthMm ||
        a.product.id.localeCompare(b.product.id),
    );
  const best = candidates[0];
  if (!best) return null;
  const label = `${best.product.manufacturer} ${best.product.family} ${best.product.model}`;
  return {
    floorId: coveredFloorIds[0] ?? items[0].floorId,
    label,
    capacityW: Math.min(best.capacity.heatingW, best.capacity.coolingW),
    heatingW: best.capacity.heatingW,
    coolingW: best.capacity.coolingW,
    loadW: totalW,
    note: `${label} (caldo ${best.capacity.heatingW} W / freddo ${best.capacity.coolingW} W per ${totalW} W totali; punto ${best.point.label}, ${best.capacity.basis})`,
  };
}

export function buildProposal(
  project: Project,
  options: ProposalOptions,
): Proposal {
  const { typology } = options;
  const floorScope = options.floorIds ? new Set(options.floorIds) : null;
  const items: ProposalItem[] = [];
  const ductedMachines: ProposalDuctedMachine[] = [];
  const heatPumps: ProposalHeatPump[] = [];
  const warnings: string[] = [];
  const skipped: Proposal["skipped"] = [];
  const eligible: Room[] = [];

  for (const room of project.rooms) {
    // Fuori ambito: la stanza non è né proposta né saltata.
    if (floorScope && !floorScope.has(room.floorId)) continue;
    const reason = ineligibilityReason(project, room);
    if (reason) {
      skipped.push({ roomLabel: room.name, reason });
      continue;
    }
    eligible.push(room);
  }

  if (typology === "split") {
    for (const room of eligible) {
      const item = splitItem(project, room);
      if (!item) {
        skipped.push({
          roomLabel: room.name,
          reason: "Nessuna unità interna split copre il carico",
        });
        continue;
      }
      items.push(item);
    }
  } else if (typology === "vrv") {
    let groups = 0;
    const maxIndoorW = Math.max(
      0,
      ...vrvCatalog.indoorUnits.map((u) =>
        Math.min(u.nominalCoolingW, u.nominalHeatingW),
      ),
    );
    const pushSolution = (
      solution: ReturnType<typeof sizeVrvSystems>[number],
      groupNote: boolean,
    ) => {
      groups++;
      const outdoor = solution.outdoor;
      const outdoorLabel = `${outdoor.manufacturer} ${outdoor.family} ${outdoor.model}`;
      for (const assignment of solution.assignments) {
        const room = project.rooms.find((r) => r.id === assignment.roomId)!;
        items.push({
          roomId: room.id,
          label: room.name,
          floorId: room.floorId,
          loadW: room.designLoadW,
          kind: "vrv",
          productLabel: `${assignment.indoor.manufacturer} ${assignment.indoor.family} ${assignment.indoor.model}`,
          nominalW: Math.min(assignment.coolingW, assignment.heatingW),
          note: `Sistema VRV — unità esterna ${outdoorLabel} (${outdoor.coolingW} W freddo / ${outdoor.heatingW} W caldo). Soluzione solver: ${assignment.coolingW} W freddo / ${assignment.heatingW} W caldo.${
            groupNote ? " Sistema VRV di gruppo (max 6)." : ""
          }`,
        });
      }
    };
    const solve = (rooms: Room[]) =>
      sizeVrvSystems(
        project,
        rooms.map((r) => r.id),
        vrvCatalog,
      )[0] ?? null;
    for (const [, rooms] of eligibleByFloor(project, eligible)) {
      for (
        let start = 0;
        start < rooms.length;
        start += VRV_MAX_ROOMS_PER_SYSTEM
      ) {
        const chunk = rooms.slice(start, start + VRV_MAX_ROOMS_PER_SYSTEM);
        const solution = solve(chunk);
        if (solution) {
          pushSolution(solution, chunk.length > 1);
          continue;
        }
        // Chunk senza soluzione: isola le stanze che nessun indoor copre
        // (capacità o parete) e ritenta il resto, poi le singole stanze.
        const culprits = chunk.filter(
          (room) =>
            !vrvCatalog.indoorUnits.some(
              (unit) =>
                unit.nominalCoolingW >= room.designLoadW &&
                unit.nominalHeatingW >= room.designLoadW &&
                usableVrvWall(project, room, unit),
            ),
        );
        const culpritIds = new Set(culprits.map((r) => r.id));
        for (const room of culprits)
          skipped.push({
            roomLabel: room.name,
            reason:
              room.designLoadW > maxIndoorW
                ? "Nessuna unità interna VRV copre il carico"
                : "Nessuna parete utilizzabile per un'unità interna VRV",
          });
        const rest = chunk.filter((r) => !culpritIds.has(r.id));
        if (!rest.length) continue;
        if (rest.length !== chunk.length) {
          const retry = solve(rest);
          if (retry) {
            pushSolution(retry, rest.length > 1);
            continue;
          }
        }
        for (const room of rest) {
          const single = solve([room]);
          if (single) pushSolution(single, chunk.length > 1);
          else
            skipped.push({
              roomLabel: room.name,
              reason:
                "Nessuna combinazione VRV copre questo ambiente (rapporto di connessione fuori campo)",
            });
        }
      }
    }
    if (groups > 1)
      warnings.push(
        `Sistemi VRV: ${groups} gruppi da altrettante unità esterne.`,
      );
  } else if (typology === "ducted") {
    for (const [floorId, rooms] of eligibleByFloor(project, eligible)) {
      const sumW = rooms.reduce((s, r) => s + r.designLoadW, 0);
      const candidates = hvacCatalog.products
        .filter(
          (p) =>
            p.kind === "ducted" &&
            p.heatingCapacityW !== null &&
            p.coolingCapacityW >= sumW &&
            p.heatingCapacityW >= sumW,
        )
        .sort(
          (a, b) =>
            Math.min(a.coolingCapacityW, a.heatingCapacityW!) -
              Math.min(b.coolingCapacityW, b.heatingCapacityW!) ||
            a.id.localeCompare(b.id),
        );
      const machine = candidates[0];
      if (!machine) {
        warnings.push(
          `${floorName(project, floorId)}: nessuna macchina canalizzata di catalogo copre ${Math.round(sumW)} W — piano saltato.`,
        );
        continue;
      }
      const largest = rooms.reduce((a, b) =>
        b.designLoadW > a.designLoadW ? b : a,
      );
      const productLabel = `${machine.manufacturer} ${machine.family} ${machine.indoorModel}`;
      ductedMachines.push({
        floorId,
        roomId: largest.id,
        label: largest.name,
        productLabel,
        capacityW: Math.min(
          machine.coolingCapacityW,
          machine.heatingCapacityW!,
        ),
        heatingW: machine.heatingCapacityW!,
        coolingW: machine.coolingCapacityW,
        loadW: sumW,
        note: `Somma carico piano ${Math.round(sumW)} W; macchina ${productLabel} (${machine.coolingCapacityW} W freddo / ${machine.heatingCapacityW} W caldo). Locale macchina proposto: ${largest.name}.`,
        widthMm: machine.widthMm ?? null,
        depthMm: machine.depthMm ?? null,
      });
      for (const room of rooms)
        items.push({
          roomId: room.id,
          label: room.name,
          floorId: room.floorId,
          loadW: room.designLoadW,
          kind: "ductedTerminal",
          productLabel: "Bocchetta da configurare nel pannello Canalizzato",
          nominalW: room.designLoadW,
          note: `Quota del carico del piano (somma ${Math.round(sumW)} W) servita dalla macchina ${productLabel}.`,
        });
    }
  } else if (typology === "radiatori-pdc") {
    warnings.push(ONLY_HEATING_WARNING);
    for (const room of eligible) {
      const item = radiatorItem(project, room);
      if (!item) {
        skipped.push({
          roomLabel: room.name,
          reason: "Nessun radiatore di catalogo copre il carico",
        });
        continue;
      }
      items.push(item);
    }
  } else {
    for (const room of eligible) {
      const item = fanCoilItem(room);
      if (!item) {
        skipped.push({
          roomLabel: room.name,
          reason: "Nessun ventilconvettore copre il carico",
        });
        continue;
      }
      items.push(item);
    }
  }

  const coveredLoadW = items.reduce((s, i) => s + i.loadW, 0);

  if (
    (typology === "radiatori-pdc" || typology === "fan-coil-pdc") &&
    items.length
  ) {
    const pump = buildingHeatPump(project, items, coveredLoadW);
    if (pump) heatPumps.push(pump);
    else
      warnings.push(
        `Nessuna pompa di calore aria-acqua di catalogo copre ${Math.round(coveredLoadW)} W di carico totale: genera/posiziona il generatore a mano.`,
      );
  }

  return {
    typology,
    items,
    ductedMachines,
    heatPumps,
    warnings,
    skipped,
    coveredLoadW,
  };
}

/**
 * Applica la proposta come bozze in pianta: un fallimento singolo non
 * blocca gli altri. Ritorna il progetto nuovo; l'originale non è mutato.
 */
export function applyProposal(
  project: Project,
  proposal: Proposal,
): ProposalApplyResult {
  const failures: ProposalApplyResult["failures"] = [];
  const createdLabels: string[] = [];
  const notes: string[] = [];
  const beforeDrafts = new Set(
    (project.equipmentDrafts ?? []).map((d) => d.id),
  );
  const beforePumps = new Set(
    (project.heatPumpDrafts ?? []).map((d) => d.id),
  );
  let current = project;

  for (const item of proposal.items) {
    if (item.kind === "ductedTerminal") continue;
    const room = current.rooms.find((r) => r.id === item.roomId);
    if (!room) {
      failures.push({ label: item.label, reason: "Stanza non più presente" });
      continue;
    }
    try {
      current = placeEquipmentDraft(
        current,
        room.id,
        room.centroid,
        item.kind,
      );
      createdLabels.push(item.label);
    } catch (error) {
      failures.push({
        label: item.label,
        reason:
          error instanceof Error ? error.message : "Posizione non valida",
      });
    }
  }

  const activeScenarioId =
    project.activeScenarioId &&
    project.scenarios.some((s) => s.id === project.activeScenarioId)
      ? project.activeScenarioId
      : undefined;
  // placeEquipmentDraft eredita già lo scenario attivo: questa rimappatura
  // è innocua e copre eventuali draft creati senza scenario a monte.
  if (activeScenarioId)
    current = {
      ...current,
      equipmentDrafts: current.equipmentDrafts?.map((draft) =>
        beforeDrafts.has(draft.id)
          ? draft
          : { ...draft, scenarioId: activeScenarioId },
      ),
    };

  // Canalizzato: per piano l'installazione si crea sempre; macchina e
  // bocchette si piazzano ciascuna con un try/catch proprio, così un
  // singolo fallimento non scarta il resto del piano.
  let ductedMachinesPlaced = 0;
  for (const machine of proposal.ductedMachines ?? []) {
    const label =
      current.floors.find((f) => f.id === machine.floorId)?.name ??
      machine.label;
    const terminalItems = proposal.items.filter(
      (i) => i.kind === "ductedTerminal" && i.floorId === machine.floorId,
    );
    let installationId: string;
    try {
      const beforeInstallations = new Set(
        current.installations.map((inst) => inst.id),
      );
      current = createInstallation(current, "ducted", machine.roomId);
      const installation = current.installations.find(
        (inst) => !beforeInstallations.has(inst.id),
      );
      if (!installation)
        throw new Error("Impianto canalizzato non creato.");
      installationId = installation.id;
      // Solo stanze ancora presenti: una stanza sparita fallisce al suo
      // terminale (sotto), non deve bloccare l'intero piano alla assign.
      current = assignInstallationRooms(
        current,
        installationId,
        "ducted",
        terminalItems
          .filter((i) => current.rooms.some((r) => r.id === i.roomId))
          .map((i) => i.roomId),
      );
    } catch (error) {
      failures.push({
        label,
        reason:
          error instanceof Error ? error.message : "Creazione non riuscita",
      });
      continue;
    }

    // Macchina: candidati verso polygon[0]; con ingombro noto si sceglie il
    // primo la cui footprint non contiene il centroide (punto bocchetta
    // della stessa stanza), ripiego centroide. Senza ingombro: 25% poi
    // centroide, come prima.
    const machineWidthMm =
      typeof machine.widthMm === "number" && machine.widthMm > 0
        ? machine.widthMm
        : null;
    const machineDepthMm =
      typeof machine.depthMm === "number" && machine.depthMm > 0
        ? machine.depthMm
        : null;
    const hasMachineDims = machineWidthMm !== null && machineDepthMm !== null;
    let machinePosition: { x: number; y: number } | null = null;
    try {
      const machineRoom = current.rooms.find((r) => r.id === machine.roomId);
      if (!machineRoom) throw new Error("Stanza non più presente");
      const { centroid } = machineRoom;
      const towards = (fraction: number) =>
        machineRoom.polygon[0]
          ? {
              x:
                centroid.x +
                (machineRoom.polygon[0].x - centroid.x) * fraction,
              y:
                centroid.y +
                (machineRoom.polygon[0].y - centroid.y) * fraction,
            }
          : centroid;
      const candidates: { x: number; y: number }[] = [];
      if (hasMachineDims) {
        for (const fraction of [0.25, 0.5, 0.75]) {
          const candidate = towards(fraction);
          const footprint = footprintCorners(
            candidate,
            machineWidthMm / 1000,
            machineDepthMm / 1000,
            0,
          );
          if (!pointInPolygon(centroid, footprint))
            candidates.push(candidate);
        }
        candidates.push(centroid);
      } else candidates.push(towards(0.25), centroid);
      let placedMachine = false;
      let lastError: unknown = null;
      for (const candidate of candidates) {
        try {
          current = placeDuctedDraft(
            current,
            installationId,
            machineRoom.id,
            candidate,
            "machine",
            "supply",
          );
          machinePosition = candidate;
          placedMachine = true;
          break;
        } catch (error) {
          lastError = error;
        }
      }
      if (!placedMachine)
        throw lastError instanceof Error
          ? lastError
          : new Error("Posizione macchina non valida");
      ductedMachinesPlaced++;
      createdLabels.push(`${machine.label} (macchina canalizzata)`);
    } catch (error) {
      failures.push({
        label,
        reason:
          error instanceof Error ? error.message : "Creazione non riuscita",
      });
    }

    for (const item of terminalItems) {
      try {
        const room = current.rooms.find((r) => r.id === item.roomId);
        if (!room) throw new Error("Stanza non più presente");
        let point = room.centroid;
        if (
          hasMachineDims &&
          machineWidthMm !== null &&
          machineDepthMm !== null &&
          machinePosition &&
          item.roomId === machine.roomId
        ) {
          const footprint = footprintCorners(
            machinePosition,
            machineWidthMm / 1000,
            machineDepthMm / 1000,
            0,
          );
          if (pointInPolygon(point, footprint)) {
            // Nessun candidato macchina libero il centroide: lungo il
            // segmento vertice-più-lontano→centroide il primo punto fuori
            // dalla footprint macchina; se nessuno, failure per questo
            // terminale (mai piazzarlo sovrapposto alla macchina).
            const farthest = room.polygon.reduce((a, b) =>
              Math.hypot(b.x - machinePosition!.x, b.y - machinePosition!.y) >
              Math.hypot(a.x - machinePosition!.x, a.y - machinePosition!.y)
                ? b
                : a,
            );
            let free: { x: number; y: number } | null = null;
            if (farthest)
              for (const fraction of [0.25, 0.5, 0.75, 1.0]) {
                const candidate = {
                  x: farthest.x + (room.centroid.x - farthest.x) * fraction,
                  y: farthest.y + (room.centroid.y - farthest.y) * fraction,
                };
                if (!pointInPolygon(candidate, footprint)) {
                  free = candidate;
                  break;
                }
              }
            if (!free)
              throw new Error(
                "Nessuna posizione libera per la bocchetta fuori dalla macchina canalizzata.",
              );
            point = free;
          }
        }
        current = placeDuctedDraft(
          current,
          installationId,
          room.id,
          point,
          "terminal",
          "supply",
        );
        createdLabels.push(item.label);
      } catch (error) {
        failures.push({
          label: item.label,
          reason:
            error instanceof Error ? error.message : "Creazione non riuscita",
        });
      }
    }
  }

  // Una bozza PdC per edificio sui corner intorno alle stanze coperte
  // del piano proposto (`floorId`), come in precedenza per piano.
  let heatPumpsPlaced = 0;
  const pumpEntry = proposal.heatPumps?.[0];
  if (pumpEntry) {
    const floorLabel = floorName(current, pumpEntry.floorId);
    const coveredRooms = proposal.items
      .filter((i) => i.kind !== "ductedTerminal")
      .map((i) => current.rooms.find((r) => r.id === i.roomId))
      .filter(
        (r): r is Room => !!r && r.floorId === pumpEntry.floorId,
      );
    const points = coveredRooms.flatMap((r) => r.polygon);
    let placed = false;
    if (points.length) {
      const minX = Math.min(...points.map((p) => p.x));
      const maxX = Math.max(...points.map((p) => p.x));
      const minY = Math.min(...points.map((p) => p.y));
      const maxY = Math.max(...points.map((p) => p.y));
      const corners: { x: number; y: number }[] = [];
      for (const d of [2, 4, 6, 8])
        corners.push(
          { x: maxX + d, y: minY - d },
          { x: minX - d, y: minY - d },
          { x: maxX + d, y: maxY + d },
          { x: minX - d, y: maxY + d },
        );
      for (const candidate of corners) {
        try {
          current = placeHeatPumpDraft(
            current,
            pumpEntry.floorId,
            candidate,
          );
          placed = true;
          break;
        } catch {
          // prova il punto successivo, sempre sullo stesso piano
        }
      }
    }
    if (placed) {
      heatPumpsPlaced = 1;
      createdLabels.push(`Pompa di calore (${floorLabel})`);
      if (activeScenarioId)
        current = {
          ...current,
          heatPumpDrafts: current.heatPumpDrafts?.map((draft) =>
            beforePumps.has(draft.id)
              ? draft
              : { ...draft, scenarioId: activeScenarioId },
          ),
        };
    } else {
      notes.push(
        `Pompa di calore ${pumpEntry.label} non posizionata in automatico: posiziona tu la PdC sul piano ${floorLabel}.`,
      );
    }
  }

  return {
    project: current,
    created: createdLabels.length,
    createdLabels,
    failures,
    heatPumpsPlaced,
    ductedMachinesPlaced,
    notes,
  };
}
