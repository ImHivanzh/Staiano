import type { Project, Room } from "@/schemas/project";
import { placeEquipmentDraft } from "@/domain/geometry/equipment-draft";
import { placeHeatPumpDraft } from "@/domain/hydronic/apply";
import { sizeSplitSystems } from "@/domain/air-conditioning/size";
import { splitCatalog } from "@/domain/catalogs/splits";
import { sizeRadiatorsAcrossFamilies } from "@/domain/radiators/auto";
import { radiatorProducts } from "@/domain/catalogs/radiators";
import { fanCoilCatalog } from "@/domain/catalogs/fan-coils";
import {
  heatPumpCatalog,
  heatPumpCapacity,
} from "@/domain/catalogs/heat-pumps";
import { recommendedHeatPump } from "@/domain/hydronic/size";

/**
 * Proposta impianto (beta, opt-in): solo lettura sul progetto.
 * `buildProposal` non muta il progetto e non viene mai chiamata al
 * caricamento: la bozza in pianta nasce solo da `applyProposal`, invocata
 * dall'interfaccia al secondo click esplicito.
 */
export type ProposalStrategy =
  | "split"
  | "radiatori-pdc"
  | "fan-coil-pdc"
  | "automatica";

export type ProposalItem = {
  roomId: string;
  label: string;
  loadW: number;
  kind: "split" | "radiator" | "fanCoil";
  productLabel: string;
  nominalW: number;
  note: string;
};

/** PdC trovata per un piano: `label` è il prodotto, il piano è `floorId`. */
export type ProposalHeatPump = {
  floorId: string;
  label: string;
  capacityW: number;
  note: string;
};

/** Piano idronico senza PdC di catalogo che copre il carico. */
export type ProposalUncoveredFloor = {
  floorId: string;
  label: string;
  loadW: number;
};

export type Proposal = {
  items: ProposalItem[];
  /** Una PdC per ogni piano coperto dalla proposta idronica. */
  heatPumps: ProposalHeatPump[];
  /** Piani idronici scoperti (nessuna PdC di catalogo copre il carico). */
  uncoveredHeatPumpFloors: ProposalUncoveredFloor[];
  /** Compatibilità UI esistente: PdC principale (carico maggiore), se esiste. */
  heatPump?: { productLabel: string; capacityW: number; note: string } | null;
  skipped: { roomLabel: string; reason: string }[];
};

export type ProposalApplyResult = {
  project: Project;
  created: number;
  createdLabels: string[];
  failures: { label: string; reason: string }[];
  heatPumpPlaced: boolean;
  heatPumpsPlaced: number;
  heatPumpNote?: string;
};

const SPLIT_NOTE =
  "Unità esterna/abbinamento da configurare nel pannello Split.";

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
    loadW: room.designLoadW,
    kind: "radiator",
    productLabel: `${variant.manufacturer} ${variant.family} ${variant.model}`,
    nominalW: solution.totalPowerW,
    note: `${solution.elements.join("+")} elementi, ${solution.totalPowerW} W a ΔT ${deltaTK} K (eccesso ${solution.excessW} W).`,
  };
}

function fanCoilItem(room: Room): ProposalItem | null {
  const load = room.designLoadW;
  let best: (ProposalItem & { noisy: number }) | null = null;
  for (const product of fanCoilCatalog.products) {
    for (const point of product.operatingPoints) {
      if (point.heatingW < load) continue;
      const noisy =
        point.noiseDbA !== null && point.noiseDbA > 45 ? 1 : 0;
      const excess = point.heatingW - load;
      if (
        best &&
        (noisy > best.noisy ||
          (noisy === best.noisy && excess >= best.nominalW - load))
      )
        continue;
      best = {
        roomId: room.id,
        label: room.name,
        loadW: load,
        kind: "fanCoil",
        productLabel: `${product.manufacturer} ${product.family} ${product.model}`,
        nominalW: point.heatingW,
        noisy,
        note: `Punto ${point.label}: ${point.heatingW} W caldo${point.noiseDbA !== null ? `, rumorosità ${point.noiseDbA} dB(A)` : ", rumorosità non pubblicata"}.`,
      };
    }
  }
  if (!best) return null;
  const { noisy: _noisy, ...item } = best;
  return item;
}

function heatPumpProposal(
  project: Project,
  items: ProposalItem[],
): {
  heatPumps: ProposalHeatPump[];
  uncoveredHeatPumpFloors: ProposalUncoveredFloor[];
  main: Proposal["heatPump"];
} {
  const hydronic = items.filter((i) => i.kind !== "split");
  if (!hydronic.length)
    return { heatPumps: [], uncoveredHeatPumpFloors: [], main: null };
  const manufacturers = [
    ...new Set(heatPumpCatalog.products.map((p) => p.manufacturer)),
  ];
  const byFloor = new Map<string, ProposalItem[]>();
  for (const item of hydronic) {
    const room = project.rooms.find((r) => r.id === item.roomId);
    if (!room) continue;
    byFloor.set(room.floorId, [...(byFloor.get(room.floorId) ?? []), item]);
  }
  const entries: (ProposalHeatPump & { floorName: string; loadW: number })[] =
    [];
  const uncoveredHeatPumpFloors: ProposalUncoveredFloor[] = [];
  const notes: string[] = [];
  for (const [floorId, floorItems] of byFloor) {
    const floorName =
      project.floors.find((f) => f.id === floorId)?.name ?? floorId;
    const loadW = floorItems.reduce((sum, i) => sum + i.loadW, 0);
    let product = null;
    for (const manufacturer of manufacturers) {
      product = recommendedHeatPump(project, floorId, {
        roomIds: floorItems.map((i) => i.roomId),
        manufacturer,
        operatingPointIndex: 1,
      });
      if (product) break;
    }
    if (!product) {
      uncoveredHeatPumpFloors.push({ floorId, label: floorName, loadW });
      notes.push(
        `${floorName}: nessuna pompa di calore di catalogo copre ${loadW} W`,
      );
      continue;
    }
    const point =
      product.operatingPoints[1] ?? product.operatingPoints[0];
    const capacity = heatPumpCapacity(point);
    const capacityW = Math.min(capacity.heatingW, capacity.coolingW);
    const label = `${product.manufacturer} ${product.family} ${product.model}`;
    entries.push({
      floorId,
      floorName,
      label,
      capacityW,
      loadW,
      note: `${floorName}: ${label} (${capacityW} W per ${loadW} W di carico)`,
    });
    notes.push(
      `${floorName}: ${label} (${capacityW} W per ${loadW} W di carico)`,
    );
  }
  const heatPumps: ProposalHeatPump[] = entries.map(
    ({ floorId, label, capacityW, note }) => ({
      floorId,
      label,
      capacityW,
      note,
    }),
  );
  if (!entries.length)
    return { heatPumps, uncoveredHeatPumpFloors, main: null };
  const main = entries.reduce((a, b) => (b.loadW > a.loadW ? b : a));
  return {
    heatPumps,
    uncoveredHeatPumpFloors,
    main: {
      productLabel: main.label,
      capacityW: main.capacityW,
      note: notes.join("; "),
    },
  };
}

export function buildProposal(
  project: Project,
  options: { strategy: ProposalStrategy },
): Proposal {
  const items: ProposalItem[] = [];
  const skipped: Proposal["skipped"] = [];
  for (const room of project.rooms) {
    const reason = ineligibilityReason(project, room);
    if (reason) {
      skipped.push({ roomLabel: room.name, reason });
      continue;
    }
    const strategy: Exclude<ProposalStrategy, "automatica"> =
      options.strategy === "automatica"
        ? room.designLoadW <= 4000
          ? "split"
          : "fan-coil-pdc"
        : options.strategy;
    const item =
      strategy === "split"
        ? splitItem(project, room)
        : strategy === "radiatori-pdc"
          ? radiatorItem(project, room)
          : fanCoilItem(room);
    if (!item) {
      skipped.push({
        roomLabel: room.name,
        reason:
          strategy === "split"
            ? "Nessuna unità interna split copre il carico"
            : strategy === "radiatori-pdc"
              ? "Nessun radiatore di catalogo copre il carico"
              : "Nessun ventilconvettore copre il carico",
      });
      continue;
    }
    items.push(item);
  }
  const pumps =
    options.strategy === "split"
      ? { heatPumps: [], uncoveredHeatPumpFloors: [], main: null }
      : heatPumpProposal(project, items);
  return {
    items,
    heatPumps: pumps.heatPumps,
    uncoveredHeatPumpFloors: pumps.uncoveredHeatPumpFloors,
    heatPump: pumps.main,
    skipped,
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
  const beforeDrafts = new Set(
    (project.equipmentDrafts ?? []).map((d) => d.id),
  );
  const beforePumps = new Set(
    (project.heatPumpDrafts ?? []).map((d) => d.id),
  );
  let current = project;
  for (const item of proposal.items) {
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
  if (activeScenarioId)
    current = {
      ...current,
      equipmentDrafts: current.equipmentDrafts?.map((draft) =>
        beforeDrafts.has(draft.id)
          ? draft
          : { ...draft, scenarioId: activeScenarioId },
      ),
    };

  // Una bozza PdC per piano: candidati sul bbox delle stanze di quel piano,
  // provati su quel floorId. Un fallimento non blocca gli altri piani.
  const coveredRooms = proposal.items
    .filter((i) => i.kind !== "split")
    .map((i) => current.rooms.find((r) => r.id === i.roomId))
    .filter((r): r is Room => !!r);
  const pumpEntries: ProposalHeatPump[] = proposal.heatPumps?.length
    ? proposal.heatPumps
    : proposal.heatPump
      ? [...new Set(coveredRooms.map((r) => r.floorId))].map((floorId) => ({
          floorId,
          label: proposal.heatPump!.productLabel,
          capacityW: proposal.heatPump!.capacityW,
          note: proposal.heatPump!.note,
        }))
      : [];
  let heatPumpsPlaced = 0;
  const pumpNotes: string[] = [];
  for (const uncovered of proposal.uncoveredHeatPumpFloors ?? [])
    pumpNotes.push(
      `${uncovered.label}: nessuna PdC a catalogo copre il carico — salta.`,
    );
  for (const entry of pumpEntries) {
    const floorName =
      current.floors.find((f) => f.id === entry.floorId)?.name ?? entry.floorId;
    const floorRooms = coveredRooms.filter((r) => r.floorId === entry.floorId);
    const points = floorRooms.flatMap((r) => r.polygon);
    if (!points.length) {
      pumpNotes.push(
        `Pompa di calore ${entry.label} (${floorName}) non posizionata: nessuna stanza coperta sul piano.`,
      );
      continue;
    }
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
    let placed = false;
    for (const candidate of corners) {
      try {
        current = placeHeatPumpDraft(current, entry.floorId, candidate);
        placed = true;
        break;
      } catch {
        // prova il punto successivo, sempre sullo stesso piano
      }
    }
    if (placed) heatPumpsPlaced++;
    else
      pumpNotes.push(
        `Pompa di calore ${entry.label} (${floorName}) non posizionata in automatico: posiziona tu la PdC.`,
      );
  }
  const heatPumpPlaced = heatPumpsPlaced > 0;
  if (heatPumpPlaced && activeScenarioId)
    current = {
      ...current,
      heatPumpDrafts: current.heatPumpDrafts?.map((draft) =>
        beforePumps.has(draft.id)
          ? draft
          : { ...draft, scenarioId: activeScenarioId },
      ),
    };
  const heatPumpNote = pumpNotes.length ? pumpNotes.join(" ") : undefined;
  return {
    project: current,
    created: createdLabels.length,
    createdLabels,
    failures,
    heatPumpPlaced,
    heatPumpsPlaced,
    heatPumpNote,
  };
}
