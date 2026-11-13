import type { Project } from "@/schemas/project";
import { connectTerminalOnPlan } from "../ducted/graphic-installation";
import { syncAttachedPlenums } from "../ducted/attached-plenums";
import { assignInstallationRooms } from "../installations";
import { ensureFanCoilAirSystem } from "./air";

/**
 * Collega una bocchetta di mandata o di ripresa al ventilconvettore; il plenum è
 * facoltativo (vincolo dei soli flessibili).
 * Come la macchina canalizzata, la bocchetta può essere ancora da configurare:
 * resta in pianta agganciata alla distribuzione aeraulica e si configura dopo.
 */
export function connectFanCoilAirOnPlan(
  project: Project,
  terminalId: string,
  fanCoilId: string,
): Project {
  const terminal = project.airTerminals.find((item) => item.id === terminalId);
  const draft = project.ductedDrafts?.find(
    (item) => item.id === terminalId && item.kind === "terminal",
  );
  const fanCoil = project.fanCoils?.find((item) => item.id === fanCoilId);
  if (!terminal && !draft)
    throw new Error("Bocchetta inesistente: inseriscila in pianta.");
  if (!fanCoil) throw new Error("Ventilconvettore inesistente.");
  if (fanCoil.locked)
    throw new Error("Sbloccare il ventilconvettore prima di collegarlo.");
  const vent = terminal ?? draft!;
  if (vent.floorId !== fanCoil.floorId)
    throw new Error(
      "Collega il ventilconvettore a una bocchetta sullo stesso piano.",
    );
  const { project: prepared, systemId } = ensureFanCoilAirSystem(
    project,
    fanCoilId,
    project.installations.find(
      (item) => item.id === vent.installationId && item.type === "ducted",
    )?.id,
  );
  if (!terminal) {
    const system = prepared.hvacSystems.find((item) => item.id === systemId)!;
    return {
      ...assignInstallationRooms(
        prepared,
        system.installationId,
        "ducted",
        [draft!.roomId],
      ),
      ductedDrafts: prepared.ductedDrafts?.map((item) =>
        item.id === draft!.id
          ? {
              ...item,
              machineId: systemId,
              installationId: system.installationId!,
            }
          : item,
      ),
    };
  }
  return syncAttachedPlenums(
    connectTerminalOnPlan(prepared, terminalId, systemId),
    project,
  );
}
