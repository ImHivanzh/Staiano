import type { Project, Room } from "@/schemas/project";
import {
  fanCoilCatalog,
  fanCoilMaximumPoint,
  fanCoilProductAtVersion,
  type FanCoilCatalog,
  type FanCoilProduct,
  type FanCoilOperatingPoint,
} from "@/domain/catalogs/fan-coils";
import {
  initialFanCoilPose,
  type FanCoilPlacement,
  type FanCoilPose,
} from "./placement";

export function installedFanCoilCapacity(project: Project, roomId: string) {
  let coolingW = 0,
    heatingW = 0,
    unknownCount = 0;
  for (const unit of project.fanCoils ?? []) {
    if (unit.roomId !== roomId) continue;
    // Modello provvisorio di un canalizzato senza taglia: la sua potenza non esiste ancora.
    if (unit.sizePending) {
      unknownCount++;
      continue;
    }
    const product = fanCoilProductAtVersion(
      unit.productId,
      unit.catalogVersion,
    );
    const point = product && fanCoilMaximumPoint(product).point;
    if (!point) {
      unknownCount++;
      continue;
    }
    coolingW += point.coolingW;
    heatingW += point.heatingW;
  }
  return { coolingW, heatingW, unknownCount };
}
export type FanCoilSuggestion = {
  product: FanCoilProduct;
  point: FanCoilOperatingPoint;
  pose: FanCoilPose;
  noiseUnverified: boolean;
};
/** Potenza e rumore sono quelli di massima velocità, come il calcolo del progetto. */
export function sizeFanCoils(
  project: Project,
  room: Room,
  options: {
    manufacturer?: string;
    family?: string;
    mounting?: FanCoilPlacement["mounting"];
    requiredHeatingW?: number;
    /**
     * Quanti ventilconvettori si dividono il carico dell'ambiente, questo
     * compreso. Con più di uno la taglia proposta copre la propria quota e non
     * tutto il residuo: due apparecchi nella stessa stanza non devono nascere
     * entrambi da soli. Assente o 1: resta il residuo (comportamento storico).
     */
    shareUnits?: number;
  } = {},
  catalog: FanCoilCatalog = fanCoilCatalog,
): FanCoilSuggestion[] {
  // All fan coils in the room share its load, even across independent installations.
  const installed = installedFanCoilCapacity(project, room.id);
  const demandW = options.requiredHeatingW ?? room.designLoadW;
  const units = Math.max(1, Math.round(options.shareUnits ?? 1));
  // I consigli seguono solo la potenza in riscaldamento: il freddo non entra nella scelta.
  const heatingW = Math.max(
    0,
    units > 1
      ? Math.max(demandW / units, demandW - installed.heatingW)
      : demandW - installed.heatingW,
  );
  if (!Number.isFinite(heatingW) || heatingW <= 0) return [];
  const suggestions = catalog.products.flatMap((product) => {
    if (
      (options.manufacturer && options.manufacturer !== product.manufacturer) ||
      (options.family && options.family !== product.family) ||
      // FCZ PO/POR a 2 tubi: si consigliano solo le taglie ...50 (250, 350, 750…);
      // le ...00 restano selezionabili a mano.
      ((product.family === "FCZ PO" && /00PO$/i.test(product.model)) ||
        (product.family === "FCZ POR" && /00POR$/i.test(product.model)))
    )
      return [];
    const pose = initialFanCoilPose(
      project,
      room,
      product,
      options.mounting ?? "wall",
    );
    if (!pose) return [];
    const { point } = fanCoilMaximumPoint(product);
    return point.heatingW >= heatingW
      ? [{ product, point, pose, noiseUnverified: point.noiseDbA === null }]
      : [];
  });
  return suggestions.sort(
    (a, b) =>
      Number(a.noiseUnverified) - Number(b.noiseUnverified) ||
      a.point.heatingW - b.point.heatingW ||
      (a.point.noiseDbA ?? Infinity) - (b.point.noiseDbA ?? Infinity) ||
      a.product.id.localeCompare(b.product.id),
  );
}
