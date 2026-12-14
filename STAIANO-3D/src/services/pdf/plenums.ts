import type { Project } from "@/schemas/project";
import { calculatePlenum, type SupplyPlenum } from "@/domain/ducted/plenum";
import {
  machinePlenum,
  machinePlenums,
  placedPlenumGeometry,
} from "@/domain/ducted/placement";
import { resolveDuctedMachine } from "@/domain/ducted/machine";
import type { MachinePlenumGeometry } from "@/domain/ducted/machine-plenum";

export type PlenumSheet = {
  systemId: string;
  manufacturer: string;
  machineModel: string;
  machineKind: "ducted" | "fanCoil";
  use: "supply" | "return";
  model: string | null;
  placed: boolean;
  body: { widthMm: number; heightMm: number; depthMm: number } | null;
  elevationM: number | null;
  rotationDeg: number;
  geometry: MachinePlenumGeometry | null;
  result: SupplyPlenum;
  directTerminal: Project["airTerminals"][number] | null;
};

/**
 * Un foglio per ogni plenum macchina da fabbricare. La ripresa compare solo se
 * esiste un corpo o almeno uno stacco: niente corpi inventati per macchine che
 * prendono l'aria da una griglia diretta.
 */
export function plenumSheets(project: Project): PlenumSheet[] {
  const sheets: PlenumSheet[] = [];
  for (const system of project.hvacSystems) {
    if (system.type !== "ducted") continue;
    const saved = machinePlenums(project, system.id);
    const resolved = resolveDuctedMachine(system);
    for (const use of ["supply", "return"] as const) {
      const result = calculatePlenum(project, system.id, use);
      const placed = saved.find((candidate) => candidate.use === use) ?? null;
      if (use === "return" && !placed && result.branches.length === 0) continue;
      const effective = placed ?? machinePlenum(project, system.id, use);
      const geometry = placed
        ? placedPlenumGeometry(project, placed)
        : (result.machineGeometry ?? null);
      sheets.push({
        systemId: system.id,
        manufacturer: system.manufacturer,
        machineModel: resolved?.model ?? system.productId,
        machineKind: system.fanCoilId ? "fanCoil" : "ducted",
        use,
        model: effective?.model ?? null,
        placed: !!placed,
        body: effective
          ? {
              widthMm: effective.widthMm,
              heightMm: effective.heightMm,
              depthMm: effective.depthMm,
            }
          : geometry?.bodyWidthMm &&
              geometry.bodyHeightMm &&
              geometry.totalDepthMm
            ? {
                widthMm: geometry.bodyWidthMm,
                heightMm: geometry.bodyHeightMm,
                depthMm: geometry.totalDepthMm,
              }
            : null,
        elevationM: effective?.elevationM ?? null,
        rotationDeg: effective ? (effective.rotation * 180) / Math.PI : 0,
        geometry,
        result,
        directTerminal: placed?.directTerminalId
          ? project.airTerminals.find((terminal) => terminal.id === placed.directTerminalId) ?? null
          : null,
      });
    }
  }
  return sheets;
}
