import type { Project } from "@/schemas/project";
import { vrvCatalogAtVersion } from "@/domain/catalogs/vrv";
import { sizeVrvSystems, usableVrvWall } from "./vrv-size";
import { vrvSystemFromSolution } from "./vrv-apply";
import type { VrvCatalog } from "@/domain/catalogs/vrv-schema";

// hvacSystems è un singolo schema con `type` enum (non union discriminata):
// Extract<..., {type:"vrv"}> darebbe never. Il chiamante garantisce già
// type==="vrv"; qui servono solo i campi comuni dello schema.
type VrvSystem = Project["hvacSystems"][number];

/**
 * OPT-RT-4: come per gli split, per un sistema confermato/manuale/bloccato si
 * verifica direttamente l'esterna scelta con l'assegnazione interna attuale.
 * `true`/`false` esatti rispetto a `sizeVrvSystems`; `null` = sizing completo.
 */
function directVrvChosenVerdict(
  project: Project,
  system: VrvSystem,
  catalog: VrvCatalog,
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
  const outdoor = catalog.outdoorUnits.find((o) => o.id === system.productId);
  if (!outdoor) return false;
  const requiredW = rooms.reduce((s, r) => s + r.designLoadW, 0);
  if (outdoor.coolingW < requiredW || outdoor.heatingW < requiredW) return false;
  const roomById = new Map(rooms.map((r) => [r.id, r] as const));
  const indoorById = new Map(catalog.indoorUnits.map((u) => [u.id, u] as const));
  let cooling = 0;
  for (const unit of system.indoorUnits) {
    const room = roomById.get(unit.roomId);
    const indoor = indoorById.get(unit.productId);
    if (!room || !indoor) return null;
    if (
      indoor.nominalCoolingW < room.designLoadW ||
      indoor.nominalHeatingW < room.designLoadW ||
      !usableVrvWall(project, room, indoor)
    )
      return null;
    cooling += indoor.nominalCoolingW;
  }
  if (system.indoorUnits.length !== rooms.length) return null;
  const minConnected = (outdoor.coolingW * outdoor.minConnectionRatio) / 100,
    maxConnected = (outdoor.coolingW * outdoor.maxConnectionRatio) / 100;
  if (cooling < minConnected || cooling > maxConnected) return null;
  return true;
}

/** Revalidate chosen VRV systems without silently replacing operator models. */
export function refreshVrvBindings(project: Project): Project {
  const hvacSystems = project.hvacSystems.map((original) => {
    if (original.type !== "vrv") return original;
    const system = original.indoorUnits.length
      ? {
          ...original,
          roomIds: [...new Set(original.indoorUnits.map((u) => u.roomId))],
        }
      : original;
    const catalog = vrvCatalogAtVersion(system.catalogVersion);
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
      const verdict = directVrvChosenVerdict(project, system, catalog);
      if (verdict !== null)
        return {
          ...system,
          compatibilityStatus: verdict
            ? ("verified" as const)
            : ("invalid" as const),
        };
    }
    const solutions = sizeVrvSystems(project, system.roomIds, catalog);
    if (
      system.decisionOrigin === "confirmed" ||
      system.decisionOrigin === "manual" ||
      system.indoorUnits.some((u) => u.locked)
    ) {
      const chosen = solutions.find(
        (solution) => solution.outdoor.id === system.productId,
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
    return vrvSystemFromSolution(
      {
        ...project,
        hvacSystems: project.hvacSystems.map((item) =>
          item.id === system.id ? system : item,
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
        (system) => system.type === "ducted" && system.roomIds.includes(room.id),
      )
        ? "ducted"
        : hvacSystems.some(
              (system) =>
                system.type === "vrv" && system.roomIds.includes(room.id),
            )
          ? "vrv"
          : hvacSystems.some(
                (system) =>
                  system.type === "split" && system.roomIds.includes(room.id),
              )
            ? "split"
            : room.systemType === "vrv" || room.systemType === "split"
              ? project.radiators.some((item) => item.roomId === room.id)
                ? "radiator"
                : (project.floorHeatingSystems ?? []).some(
                    (row) => row.roomId === room.id,
                  )
                  ? "floorHeating"
                  : project.fanCoils?.some((item) => item.roomId === room.id)
                  ? "fanCoil"
                  : "none"
              : room.systemType,
    })),
  };
}
