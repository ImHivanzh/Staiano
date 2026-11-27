import type { Project } from "@/schemas/project";
import {
  heatPumpProductAtVersion,
  heatPumpCapacity,
} from "@/domain/catalogs/heat-pumps";
import { fanCoilProductAtVersion } from "@/domain/catalogs/fan-coils";
import { hydronicOutdoorValid, type HydronicSystem } from "./placement";
import { hydronicTargets, hydronicRoomIds } from "../ducted/plan-connections";

export function validateHydronicSystem(
  project: Project,
  system: HydronicSystem,
) {
  const model = heatPumpProductAtVersion(
      system.productId,
      system.catalogVersion,
    ),
    point = model?.operatingPoints[system.operatingPointIndex];
  const rooms = project.rooms.filter((r) => system.roomIds.includes(r.id));
  const designLoadW = rooms.reduce((n, r) => n + r.designLoadW, 0);
  const warnings: string[] = [];
  let fanCoilHeatingW = 0,
    fanCoilCoolingW = 0,
    unknownCoils = 0;
  if (!point)
    warnings.push(
      "Modello o punto originale della pompa non verificabile: capacità esclusa dal confronto.",
    );
  if (!hydronicOutdoorValid(project, system.outdoorUnit))
    warnings.push(
      "Posizione esterna non valida: verificare muri, ambienti e ostacoli.",
    );
  const connectedTargets = hydronicTargets(project, system.outdoorUnit.id);
  // Serviti per stanza: prima ogni stanza ricalcolava i terminali idronici e i ventilconvettori.
  const connectedRoomIds = new Set(
    hydronicRoomIds(project, system.outdoorUnit.id),
  );
  const servedRooms = new Set(
    (project.fanCoils ?? [])
      .filter((u) => system.fanCoilIds.includes(u.id))
      .map((u) => u.roomId),
  );
  const ductedUnits = project.hvacSystems.filter(
    (s) =>
      s.type === "ducted" &&
      s.indoorUnits.some((u) => system.terminalIds?.includes(u.id)),
  );
  if (!system.fanCoilIds.length && !connectedTargets.length)
    warnings.push(
      "Nessun ventilconvettore collegato: aggiungere e associare i terminali agli ambienti.",
    );
  if (ductedUnits.length)
    warnings.push(
      "Unità canalizzate ad acqua con dati manuali: verificare potenze e portate idrauliche alle temperature della PdC; escluse dal totale dei ventilconvettori con temperature verificate.",
    );
  const sameTemperature = (conditions: string, water: number) => {
    const match = conditions.match(/acqua\s+(\d+(?:[.,]\d+)?)\s*\/\s*\d+/i);
    return !!match && Number(match[1].replace(",", ".")) === water;
  };
  for (const id of system.fanCoilIds) {
    const unit = project.fanCoils?.find((u) => u.id === id),
      product =
        unit && fanCoilProductAtVersion(unit.productId, unit.catalogVersion),
      op = unit && product?.operatingPoints[unit.operatingPointIndex];
    // Il canalizzato senza taglia ha solo un modello provvisorio: potenza non ancora nota.
    if (
      !unit ||
      unit.sizePending ||
      !op ||
      !point ||
      !sameTemperature(op.heatingConditions, point.heatingWaterSupplyC) ||
      !sameTemperature(op.coolingConditions, point.coolingWaterSupplyC)
    ) {
      unknownCoils++;
      if (op && point)
        warnings.push(
          `${product!.model}: condizioni acqua terminale diverse o non documentate rispetto alla pompa; capacità esclusa dal totale compatibile.`,
        );
      continue;
    }
    fanCoilHeatingW += op.heatingW;
    fanCoilCoolingW += op.coolingW;
  }
  const capacity = point ? heatPumpCapacity(point) : null;
  const heatingW = capacity?.heatingW ?? 0,
    coolingW = capacity?.coolingW ?? 0;
  if (capacity?.basis === "dichiarate (massimi non disponibili)")
    warnings.push(
      "Massimi della pompa non disponibili nella revisione di catalogo: confronto sulle capacità dichiarate alle condizioni selezionate.",
    );
  if (point && heatingW < designLoadW)
    warnings.push(
      "Potenza della pompa in riscaldamento inferiore al fabbisogno degli ambienti serviti.",
    );
  if (point && coolingW < designLoadW)
    warnings.push(
      "Potenza della pompa in raffrescamento inferiore alla stima preliminare degli ambienti serviti.",
    );
  if (
    system.fanCoilIds.length &&
    (fanCoilHeatingW < designLoadW || fanCoilCoolingW < designLoadW)
  )
    warnings.push(
      "I ventilconvettori con temperature verificabili non coprono separatamente il fabbisogno in caldo e freddo.",
    );
  if (unknownCoils)
    warnings.push(
      `${unknownCoils} terminali esclusi dal confronto compatibile: verificare i dati del costruttore alle temperature selezionate.`,
    );
  for (const room of rooms) {
    if (!servedRooms.has(room.id) && !connectedRoomIds.has(room.id))
      warnings.push(
        `${room.name}: ambiente servito senza ventilconvettori associati.`,
      );
  }
  warnings.push(
    `Verifica preliminare sulle potenze massime dichiarate dove disponibili, altrimenti sulle capacità di catalogo: carico a ${project.projectSettings.coefficientWm3.toLocaleString("it-IT")} W/m³, temperatura esterna di progetto, sbrinamento, portate, accumulo, perdite e distanze di posa richiedono progetto tecnico. Non certifica il dimensionamento idraulico.`,
  );
  return {
    designLoadW,
    heatingW,
    coolingW,
    capacityBasis: capacity?.basis ?? "non verificabili",
    fanCoilHeatingW,
    fanCoilCoolingW,
    warnings,
    capacityCovered:
      !!point && heatingW >= designLoadW && coolingW >= designLoadW,
  };
}
