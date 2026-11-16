import type { Project } from "@/schemas/project";
import { terminalAirflowBalance } from "@/domain/air-terminals/airflow-balance";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { fanCoilAirSystem } from "@/domain/fan-coils/air";
import { splitCenterElevationM } from "@/domain/air-conditioning/elevation";
import { formatNumber } from "@/utils/format";

/** Elemento della pianta 2D riportato come etichetta ancorata a un punto del 3D (x, quota, z in metri). */
export type PlanAnnotation = {
  id: string;
  kind: "wall" | "terminal" | "machine" | "radiator" | "outdoor" | "plenum" | "pillar";
  at: [number, number, number];
  text: string;
  /** Righe in più sotto il codice: mandata/ripresa e residuo da coprire. */
  lines?: string[];
  /** Pallino «da aggiornare» (come nel 2D) e suo messaggio. */
  alert?: string;
  use?: "supply" | "return";
  /** Ambiente dell'apparecchio, quando ne ha uno. */
  roomId?: string | null;
};

function airflowLines(project: Project, systemId: string): string[] {
  const supply = terminalAirflowBalance(project, systemId, "supply");
  const returned = terminalAirflowBalance(project, systemId, "return");
  const available = supply.required > 0;
  return (
    [
      ["Mandata", supply],
      ["Ripresa", returned],
    ] as const
  ).flatMap(([label, balance]) => [
    `${label}: ${available ? `${formatNumber(balance.required)} m³/h` : "n.d."}`,
    `Da coprire: ${available ? `${formatNumber(balance.remaining)} m³/h` : "n.d."}`,
  ]);
}

/** Stesso contenuto della pianta: quote dei muri, codici, stato e portate degli apparecchi del piano. */
export function planAnnotations(
  project: Project,
  floorId: string,
  codes: ReadonlyMap<string, string>,
  keepUnlabeled = false,
): PlanAnnotation[] {
  const defaultHeight = project.projectSettings.defaultHeightM;
  const out: PlanAnnotation[] = [];
  for (const wall of project.walls) {
    if (wall.floorId !== floorId) continue;
    const length = Math.hypot(
      wall.end.x - wall.start.x,
      wall.end.y - wall.start.y,
    );
    if (length < 0.05) continue;
    out.push({
      id: wall.id,
      kind: "wall",
      at: [
        (wall.start.x + wall.end.x) / 2,
        wall.height ?? defaultHeight,
        (wall.start.y + wall.end.y) / 2,
      ],
      text: `${formatNumber(length)} m`,
    });
  }
  for (const t of project.airTerminals) {
    if (t.floorId !== floorId) continue;
    const suffix = needsTerminalReconfiguration(t)
      ? " · Da configurare"
      : !t.systemId
        ? " · Da collegare"
        : "";
    let alert: string | undefined;
    if (t.systemId) {
      const balance = terminalAirflowBalance(project, t.systemId, t.use);
      if (balance.remaining >= 1)
        alert = `Mancano ${formatNumber(balance.remaining, 0)} m³/h: aggiorna le bocchette`;
      else if (balance.excess >= 1)
        alert = `Eccesso di ${formatNumber(balance.excess, 0)} m³/h: aggiorna le bocchette`;
    }
    out.push({
      id: t.id,
      kind: "terminal",
      at: [t.position.x, t.elevationM ?? defaultHeight - 0.1, t.position.y],
      text: `${codes.get(t.id) ?? ""}${suffix}`,
      alert,
      use: t.use,
      roomId: t.roomId,
    });
  }
  for (const system of project.hvacSystems) {
    if (system.fanCoilId) continue;
    for (const unit of system.indoorUnits) {
      if (unit.floorId !== floorId) continue;
      const room = project.rooms.find((r) => r.id === unit.roomId);
      out.push({
        id: unit.id,
        kind: "machine",
        at: [
          unit.position.x,
          room
            ? splitCenterElevationM(room, unit, project)
            : defaultHeight - 0.3,
          unit.position.y,
        ],
        text: codes.get(unit.id) ?? "",
        roomId: unit.roomId,
        lines:
          system.type === "ducted"
            ? airflowLines(project, system.id)
            : undefined,
      });
    }
    const outdoor = system.outdoorUnit;
    if (outdoor && outdoor.floorId === floorId)
      out.push({
        id: outdoor.id,
        kind: "outdoor",
        at: [
          outdoor.position.x,
          outdoor.elevationM + outdoor.heightMm / 1000,
          outdoor.position.y,
        ],
        text: `${codes.get(outdoor.id) ?? ""} · esterna`,
      });
  }
  for (const unit of project.fanCoils ?? []) {
    if (unit.floorId !== floorId) continue;
    const airSystem = fanCoilAirSystem(project, unit.id);
    out.push({
      id: unit.id,
      kind: "machine",
      at: [unit.position.x, unit.elevationM, unit.position.y],
      text: codes.get(unit.id) ?? "",
      roomId: unit.roomId,
      lines: airSystem ? airflowLines(project, airSystem.id) : undefined,
    });
  }
  for (const system of project.hydronicSystems ?? []) {
    const unit = system.outdoorUnit;
    if (unit.floorId !== floorId) continue;
    out.push({
      id: unit.id,
      kind: "outdoor",
      at: [unit.position.x, unit.elevationM + unit.heightMm / 1000, unit.position.y],
      text: `${codes.get(unit.id) ?? ""} · esterna`,
    });
  }
  for (const radiator of project.radiators) {
    if (radiator.floorId !== floorId) continue;
    out.push({
      id: radiator.id,
      kind: "radiator",
      at: [
        radiator.position.x,
        0.1 + radiator.heightMm / 1000,
        radiator.position.y,
      ],
      text: codes.get(radiator.id) ?? "",
      roomId: radiator.roomId,
    });
  }
  for (const plenum of project.plenums) {
    if (plenum.floorId !== floorId) continue;
    out.push({
      id: plenum.id,
      kind: "plenum",
      at: [plenum.position.x, plenum.elevationM ?? defaultHeight - 0.3, plenum.position.y],
      text: codes.get(plenum.id) ?? "",
      roomId: plenum.roomId,
    });
  }
  for (const pillar of project.pillars ?? []) {
    if (pillar.floorId !== floorId) continue;
    out.push({
      id: pillar.id,
      kind: "pillar",
      at: [pillar.position.x, pillar.heightMm / 1000, pillar.position.y],
      text: codes.get(pillar.id) ?? "",
    });
  }
  return keepUnlabeled ? out : out.filter((item) => item.text || item.lines);
}
