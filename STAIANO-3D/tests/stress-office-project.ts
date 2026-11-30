import { createProject, newId, recomputeProject } from "../src/domain/project";
import { projectSchema, type Project, type Wall } from "../src/schemas/project";
import { applyDuctedSystem } from "../src/domain/ducted/apply";
import { airTerminalCatalog } from "../src/domain/catalogs/air-terminals";
import { sizeAirTerminal } from "../src/domain/air-terminals/size";
import { applyAirTerminalSolution } from "../src/domain/air-terminals/apply";
import { addOperatorTerminal } from "../src/domain/air-terminals/operator";
import { terminalPlenumSpecification } from "../src/domain/air-terminals/commercial-bom";
import { placeMachineOnPlan } from "../src/domain/ducted/graphic-installation";
import {
  addPlenumOnMachine,
  addTerminalPlenum,
  syncAttachedPlenums,
} from "../src/domain/ducted/attached-plenums";
import { generateDuctRoutes } from "../src/domain/ducted/routes";
import { freezeComputedRoutes } from "../src/domain/ducted/freeze-routes";

const CELL_W = 6;
const CELL_H = 5;
const COLUMNS = 5;
// Corridoio fra le file: le stanze non condividono il muro e la ricerca del
// percorso non scende sotto il pavimento come nella griglia a muri condivisi.
const GAP = 3;

const fail = (message: string) => new Error(`Ufficio stress test: ${message}`);

/**
 * Ufficio a griglia con muri condivisi, una macchina canalizzata per stanza e
 * tutti i percorsi dei flessibili già calcolati: serve a misurare apertura e
 * import di un progetto grande senza che l'app debba ricalcolare nulla.
 */
export function stressOfficeProject(
  options: { rooms?: number; gap?: number } = {},
): Project {
  const count = options.rooms ?? 20;
  const gap = options.gap ?? GAP;
  if (!Number.isInteger(count) || count < 1)
    throw fail(`numero di ambienti non valido: ${count}`);
  const columns = Math.min(COLUMNS, count);
  const rows = Math.ceil(count / columns);
  const cells = Array.from({ length: count }, (_, index) => ({
    col: index % columns,
    row: Math.floor(index / columns),
  }));
  const occupied = new Set(cells.map((cell) => `${cell.col}:${cell.row}`));
  const hasCell = (col: number, row: number) => occupied.has(`${col}:${row}`);

  let p = createProject("Ufficio stress test", 35);
  const floorId = p.floors[0].id;
  const walls: Wall[] = [];
  const push = (
    start: { x: number; y: number },
    end: { x: number; y: number },
    exterior: boolean,
  ) =>
    walls.push({
      id: newId(),
      floorId,
      start,
      end,
      thickness: exterior ? 0.3 : 0.12,
      height: null,
      type: exterior ? "ESTERNO" : "INTERNO",
      locked: false,
    });
  for (const { col, row } of cells) {
    const x0 = col * CELL_W,
      y0 = row * (CELL_H + gap),
      x1 = x0 + CELL_W,
      y1 = y0 + CELL_H;
    push({ x: x0, y: y0 }, { x: x1, y: y0 }, !hasCell(col, row - 1));
    push({ x: x1, y: y0 }, { x: x1, y: y1 }, !hasCell(col + 1, row));
    push({ x: x1, y: y1 }, { x: x0, y: y1 }, !hasCell(col, row + 1));
    push({ x: x0, y: y1 }, { x: x0, y: y0 }, !hasCell(col - 1, row));
  }
  p = recomputeProject({ ...p, walls });
  if (p.rooms.length !== count)
    throw fail(
      `muri chiusi non riconosciuti: ${p.rooms.length} ambienti invece di ${count}`,
    );

  // Cella e nome si ricavano dal centroide della stanza: l'ordine dei poligoni
  // restituito dal ricalcolo non è quello della griglia.
  const cellOf = new Map(
    p.rooms.map((room) => {
      const col = Math.min(
        columns - 1,
        Math.max(0, Math.floor(room.centroid.x / CELL_W)),
      );
      const row = Math.min(
        rows - 1,
        Math.max(0, Math.floor(room.centroid.y / (CELL_H + gap))),
      );
      return [
        room.id,
        { col, row, name: `Ufficio ${row * columns + col + 1}` },
      ] as const;
    }),
  );
  if (new Set([...cellOf.values()].map((cell) => cell.name)).size !== count)
    throw fail("centroidi non riconducibili a una cella della griglia");
  p.rooms = p.rooms.map((room) => ({
    ...room,
    name: cellOf.get(room.id)!.name,
  }));

  for (const room of p.rooms) {
    const cell = cellOf.get(room.id)!;
    p = applyDuctedSystem(p, [room.id], "Mitsubishi Electric", null);
    const system = p.hvacSystems.find(
      (candidate) =>
        candidate.type === "ducted" && candidate.roomIds.includes(room.id),
    );
    if (!system)
      throw fail(`macchina canalizzata non assegnata a ${room.name}`);
    if (!system.airflowM3h)
      throw fail(`portata macchina non disponibile per ${room.name}`);
    for (const [familyCode, use, points] of [
      ["EDLS", "supply", 2],
      ["EGQ", "return", 1],
    ] as const) {
      const family = airTerminalCatalog.families.find(
        (candidate) => candidate.familyCode === familyCode,
      );
      if (!family) throw fail(`famiglia ${familyCode} assente dal catalogo`);
      // Non tutte le taglie pubblicate hanno un plenum a catalogo (le griglie EGQ
      // senza plenum non generano flessibili): si sceglie la prima soluzione che
      // ne ha uno, così il generatore resta fedele al listino.
      const solutions = sizeAirTerminal(system.airflowM3h, points, family, use);
      const solution =
        solutions.find((candidate) =>
          terminalPlenumSpecification(
            familyCode,
            candidate.variant,
            candidate.commercialLengthM
              ? candidate.commercialLengthM * 1000
              : null,
          ),
        ) ?? solutions[0];
      if (!solution)
        throw fail(
          `bocchetta ${familyCode} non dimensionabile in ${room.name}`,
        );
      if (use === "return") {
        // La ripresa si posa dal pannello come punto dell'operatore: una griglia
        // calcolata non ha gli stacchi quotati e i flessibili resterebbero senza
        // percorso (`calculatePlenum` non verifica mai i rami di ripresa).
        p = addOperatorTerminal(p, {
          roomId: room.id,
          systemId: system.id,
          familyCode,
          variantId: solution.variant.id,
          operatingPointIndex: solution.variant.operatingPoints.indexOf(
            solution.operatingPoint,
          ),
          use,
          mounting: "ceiling",
          lengthMm:
            solution.commercialLengthM !== null
              ? solution.commercialLengthM * 1000
              : (solution.variant.widthMm ?? 600),
        });
      } else
        p = applyAirTerminalSolution(
          p,
          room.id,
          system.id,
          use,
          familyCode,
          solution,
          "ceiling",
        );
    }
    // Macchina accostata alla parete di fondo, bocchette al centro: il percorso
    // ha sempre almeno una piega e non nasce degenere sulla verticale.
    p = placeMachineOnPlan(p, system.id, room.id, {
      x: cell.col * CELL_W + 1.6,
      y: cell.row * (CELL_H + gap) + 1.3,
    });
    const unit = p.hvacSystems.find((candidate) => candidate.id === system.id)!
      .indoorUnits[0];
    if (!unit) throw fail(`macchina non posata in ${room.name}`);
    p = addPlenumOnMachine(p, unit.id);
    p = addPlenumOnMachine(p, unit.id);
    // Tronco rigido macchina: senza plenum delle bocchette non crea flessibili.
    p = generateDuctRoutes(p, system.id);
  }

  for (const terminal of p.airTerminals) p = addTerminalPlenum(p, terminal.id);
  p = syncAttachedPlenums(p);
  p = freezeComputedRoutes(p);

  const unfrozen = (p.ducts ?? []).filter(
    (duct) =>
      duct.kind === "flexible" &&
      !duct.locked &&
      (duct.routing !== "manual" || duct.waypoints.length === 0),
  );
  if (unfrozen.length)
    throw fail(
      `${unfrozen.length} flessibili senza percorso calcolato (es. ${unfrozen[0].id})`,
    );

  return projectSchema.parse({ ...p, name: "Ufficio stress test" });
}
