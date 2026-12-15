import type { Project } from "@/schemas/project";
import { splitCatalogAtVersion } from "@/domain/catalogs/splits";
import { sizeSplitSystems, usableSplitPlacement } from "./size";
import { splitSystemFromSolution } from "./apply";
import type { SplitCatalog } from "@/domain/catalogs/split-schema";

// hvacSystems è un singolo schema con `type` enum (non union discriminata):
// Extract<..., {type:"split"}> darebbe never. Il chiamante garantisce già
// type==="split"; qui servono solo i campi comuni dello schema.
type SplitSystem = Project["hvacSystems"][number];

/**
 * OPT-RT-4: per un sistema confermato/manuale/bloccato decide se la combinazione
 * scelta è ancora nelle soluzioni senza il sizing completo su tutto il catalogo.
 * `true`/`false` sono verdetti esatti (stesse guardie di `sizeSplitSystems`
 * ristrette alla combinazione scelta); `null` = ricadi sul sizing completo
 * (carichi/geometria cambiati in modo da richiedere una verifica generale).
 */
function directSplitChosenVerdict(
  project: Project,
  system: SplitSystem,
  catalog: SplitCatalog,
): boolean | null {
  const rooms = project.rooms.filter((r) => system.roomIds.includes(r.id));
  if (
    !rooms.length ||
    rooms.length !== new Set(system.roomIds).size ||
    rooms.length > 6 ||
    rooms.some(
      (r) =>
        r.designLoadW <= 0 ||
        r.geometryStatus !== "closed" ||
        !project.floors.find((floor) => floor.id === r.floorId)?.scaleVerified,
    )
  )
    return false;
  const combination = catalog.combinations.find(
    (c) => c.id === system.productId,
  );
  if (!combination) return false;
  const requiredW = rooms.reduce((s, r) => s + r.designLoadW, 0);
  const coolingCapacityW =
      combination.maxCoolingCapacityW ?? combination.coolingCapacityW,
    heatingCapacityW =
      combination.maxHeatingCapacityW ?? combination.heatingCapacityW;
  if (
    !combination.approved ||
    combination.manufacturer !== system.manufacturer ||
    combination.indoorProductIds.length !== rooms.length ||
    coolingCapacityW < requiredW ||
    (heatingCapacityW ?? 0) < requiredW ||
    combination.indoorCoolingW.some((v) => v === null) ||
    combination.indoorHeatingW.some((v) => v === null)
  )
    return false;
  const models = new Map(catalog.indoorUnits.map((u) => [u.id, u]));
  const slots = combination.indoorProductIds.map((id, i) => {
    const indoor = models.get(id);
    return indoor
      ? {
          slotIndex: i,
          indoor,
          coolingW:
            combination.mode === "mono"
              ? coolingCapacityW
              : combination.indoorCoolingW[i]!,
          heatingW:
            combination.mode === "mono"
              ? (heatingCapacityW ?? combination.indoorHeatingW[i]!)
              : combination.indoorHeatingW[i]!,
        }
      : null;
  });
  if (slots.some((s) => !s)) return null;
  const fullSlots = slots as NonNullable<(typeof slots)[number]>[];
  if (
    combination.maxConnectedCapacityW !== null &&
    fullSlots.every((s) => s.indoor.nominalCoolingW !== null) &&
    fullSlots.reduce((sum, s) => sum + (s.indoor.nominalCoolingW ?? 0), 0) >
      combination.maxConnectedCapacityW
  )
    return false;
  const roomById = new Map(rooms.map((r) => [r.id, r] as const));
  const fitCache = new Map<string, boolean>();
  const fits = (roomId: string, indoorId: string) => {
    const key = `${roomId}\0${indoorId}`;
    let hit = fitCache.get(key);
    if (hit === undefined) {
      const room = roomById.get(roomId)!;
      const indoor = models.get(indoorId)!;
      hit = !!usableSplitPlacement(project, room, indoor);
      fitCache.set(key, hit);
    }
    return hit;
  };
  const units = system.indoorUnits;
  const used = new Set<number>();
  const match = (index: number): boolean => {
    if (index === units.length) return true;
    const unit = units[index];
    const room = roomById.get(unit.roomId);
    if (!room) return false;
    for (const slot of fullSlots) {
      if (
        used.has(slot.slotIndex) ||
        slot.indoor.id !== unit.productId ||
        slot.coolingW < room.designLoadW ||
        slot.heatingW < room.designLoadW ||
        !fits(room.id, slot.indoor.id)
      )
        continue;
      used.add(slot.slotIndex);
      if (match(index + 1)) return true;
      used.delete(slot.slotIndex);
    }
    return false;
  };
  // Assegnazione diretta riuscita → verificato; altrimenti sizing completo.
  return match(0) ? true : null;
}
/** Revalidate chosen systems without silently replacing operator models. */
export function refreshSplitBindings(project: Project): Project {
  const hvacSystems = project.hvacSystems.map((original) => {
    const system =
      original.type === "split" && original.indoorUnits.length
        ? {
            ...original,
            roomIds: [...new Set(original.indoorUnits.map((u) => u.roomId))],
          }
        : original;
    if (system.type !== "split") return system;
    const catalog = splitCatalogAtVersion(system.catalogVersion);
    if (!catalog)
      return { ...system, compatibilityStatus: "unverifiable" as const };
    if (
      new Set(system.indoorUnits.map((u) => u.roomId)).size !==
      system.indoorUnits.length
    )
      return { ...system, compatibilityStatus: "invalid" as const };
    if (
      system.decisionOrigin === "confirmed" ||
      system.decisionOrigin === "manual" ||
      system.indoorUnits.some((u) => u.locked)
    ) {
      const verdict = directSplitChosenVerdict(project, system, catalog);
      if (verdict !== null)
        return {
          ...system,
          compatibilityStatus: verdict
            ? ("verified" as const)
            : ("invalid" as const),
        };
    }
    const solutions = sizeSplitSystems(
      project,
      system.roomIds,
      system.manufacturer,
      catalog,
    );
    if (
      system.decisionOrigin === "confirmed" ||
      system.decisionOrigin === "manual" ||
      system.indoorUnits.some((u) => u.locked)
    ) {
      const chosen = solutions.find(
        (s) => s.combination.id === system.productId,
      );
      return {
        ...system,
        compatibilityStatus: chosen
          ? ("verified" as const)
          : ("invalid" as const),
      };
    }
    if (!solutions.length)
      return { ...system, compatibilityStatus: "invalid" as const };
    return splitSystemFromSolution(
      {
        ...project,
        hvacSystems: project.hvacSystems.map((s) =>
          s.id === system.id ? system : s,
        ),
      },
      solutions[0],
      catalog,
      system.id,
    );
  });
  return {
    ...project,
    hvacSystems,
    rooms: project.rooms.map((room) => ({
      ...room,
      systemType: hvacSystems.some(
        (s) => s.type === "ducted" && s.roomIds.includes(room.id),
      )
        ? "ducted"
        : hvacSystems.some(
              (s) => s.type === "split" && s.roomIds.includes(room.id),
            )
          ? "split"
          : room.systemType === "split"
            ? project.radiators.some((d) => d.roomId === room.id)
              ? "radiator"
              : (project.floorHeatingSystems ?? []).some(
                  (row) => row.roomId === room.id,
                )
                ? "floorHeating"
                : "none"
            : room.systemType,
    })),
  };
}
