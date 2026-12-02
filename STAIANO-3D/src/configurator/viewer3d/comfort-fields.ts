import type { Project } from "@/schemas/project";
import { splitCenterElevationM } from "@/domain/air-conditioning/elevation";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { pointInPolygon } from "@/domain/geometry/primitives";
import {
  fanCoilProductAtVersion,
  isDuctedFanCoil,
} from "@/domain/catalogs/fan-coils";

export type ComfortMode = "cool" | "heat";
export type ComfortField = {
  deviceId: string;
  kind: "supply" | "return" | "convection";
  start: [number, number, number];
  control: [number, number, number];
  end: [number, number, number];
  /** Larghezza della bocca (m): decide il diametro del getto e la sua diffusione. */
  widthM?: number;
  /** Getto a soffitto che aderisce al piano (effetto Coandă). */
  coanda?: boolean;
};

/** Ultimo tratto del getto ancora dentro la stanza: non attraversa i divisori. */
function insideReach(
  polygon: Project["rooms"][number]["polygon"],
  start: { x: number; y: number },
  forward: { x: number; y: number },
  wanted: number,
) {
  let last = 0;
  const steps = 12;
  for (let i = 1; i <= steps; i++) {
    const t = (wanted * i) / steps;
    if (
      !pointInPolygon(
        { x: start.x + forward.x * t, y: start.y + forward.y * t },
        polygon,
      )
    )
      break;
    last = t;
  }
  return last;
}

/** Directional illustration from the actual placements. No CFD, throw or speed claim. */
export function comfortFields(
  project: Project,
  floorId: string,
  mode: ComfortMode,
  roomId?: string,
  /** Nel video social anche le bocchette dei sistemi canalizzati mostrano l'aria che esce. */
  includeDucted = false,
): ComfortField[] {
  const fields: ComfortField[] = [];
  const visible = (item: { floorId: string; roomId: string }) =>
    item.floorId === floorId && (!roomId || item.roomId === roomId);
  const air = (
    item: {
      id: string;
      position: { x: number; y: number };
      rotation: number;
      widthMm: number;
      roomId: string;
    },
    elevation: number,
    ceiling: boolean,
    returned = false,
    /** Dove esce davvero l'aria: avanti rispetto al centro del corpo e quanto sale prima di scendere. */
    outlet: { frontM?: number; liftM?: number } = {},
  ) => {
    const room = project.rooms.find((r) => r.id === item.roomId);
    if (!room || room.geometryStatus !== "closed") return;
    const width = Math.min(item.widthMm / 1000, 1.7);
    const forward = { x: -Math.sin(item.rotation), y: Math.cos(item.rotation) };
    // Larghezza della bocca: serve a ventagliare le vene lungo il getto.
    const along = { x: Math.cos(item.rotation), y: Math.sin(item.rotation) };
    // Il soffitto vero è il controsoffitto: l'aria non ci passa attraverso.
    const ceilingLimit = room.ceilingHeightM ?? room.heightM;
    // A soffitto il getto caldo si lancia in ambiente, non sale nel plenum.
    const rising = mode === "heat" && !returned && !ceiling;
    const startHeight = returned
      ? elevation
      : Math.min(elevation, ceilingLimit - 0.03);
    // Getto a soffitto: aderisce al piano (Coandă) e scende di pochi centimetri,
    // invece di cadere come un getto libero.
    const coanda = ceiling && !returned;
    // Getto libero: portata e gittata crescono con la stanza; l'aspirazione è corta.
    const outletPoint = {
      x: item.position.x + forward.x * (outlet.frontM ?? 0),
      y: item.position.y + forward.y * (outlet.frontM ?? 0),
    };
    const wanted = returned
      ? Math.min(1.1, Math.sqrt(room.netAreaM2) * 0.3)
      : Math.min(1.5, Math.sqrt(room.netAreaM2) * 0.4);
    const reach = Math.max(
      0.25,
      Math.min(
        wanted,
        insideReach(room.polygon, outletPoint, forward, wanted) - 0.05,
      ),
    );
    const endHeight = rising
      ? Math.min(ceilingLimit - 0.02, startHeight + 0.95)
      : coanda
        ? // Aderisce al soffitto nel primo tratto, poi scende in ambiente:
          // una vena che resta appesa al piano non si legge come getto.
          Math.max(0.04, startHeight - 1.2)
        : // Aria fredda più densa: il getto scende in modo netto, non resta sospeso.
          Math.max(0.04, startHeight - (returned ? 0.25 : 0.9));
    // Apertura del getto a ~12,5° (tan 0,22): la vena si allarga mescolando aria.
    for (let i = 0; i < 3; i++) {
      const across = (i - 1) * width * 0.28;
      const front = outlet.frontM ?? 0;
      const near = {
        x: item.position.x + across * along.x + forward.x * front,
        z: item.position.y + across * along.y + forward.y * front,
      };
      // Ogni vena si accorcia finché la sua punta resta nella stanza: un getto
      // non attraversa un divisorio solo perché è largo.
      let strandReach = reach;
      let far = { x: near.x, z: near.z };
      for (let guard = 0; guard < 8; guard++) {
        const fan = strandReach * 0.18 + width * 0.12;
        const farAcross = across + (i - 1) * fan;
        far = {
          x: near.x + forward.x * strandReach + farAcross * along.x,
          z: near.z + forward.y * strandReach + farAcross * along.y,
        };
        if (
          pointInPolygon({ x: far.x, y: far.z }, room.polygon) ||
          strandReach <= 0.3
        )
          break;
        strandReach *= 0.85;
      }
      const control: ComfortField["control"] = [
        near.x + forward.x * strandReach * 0.5,
        Math.min(
          ceilingLimit - 0.02,
          // Coandă: il controllo resta a filo soffitto, così la curva scende
          // solo dopo il primo tratto invece di puntare subito al pavimento.
          startHeight +
            (coanda
              ? -0.02
              : rising
                ? (endHeight - startHeight) * 0.5
                : (endHeight - startHeight) * 0.25) +
            (outlet.liftM ?? 0),
        ),
        near.z + forward.y * strandReach * 0.5,
      ];
      fields.push({
        deviceId: item.id,
        kind: returned ? "return" : "supply",
        start: returned
          ? [far.x, endHeight, far.z]
          : [near.x, startHeight, near.z],
        control,
        end: returned
          ? [near.x, startHeight, near.z]
          : [far.x, endHeight, far.z],
        widthM: width,
        coanda,
      });
    }
  };
  const ductedSystemIds = new Set(
    project.hvacSystems
      .filter((system) => system.type === "ducted")
      .map((system) => system.id),
  );
  // Ventilconvettore canalizzato con distribuzione aria: l'aria esce dalle
  // sue bocchette, non dal corpo macchina.
  const fanCoilAirSystemIds = new Set<string>();
  const fanCoilsWithAir = new Set<string>();
  for (const system of project.hvacSystems)
    if (system.type === "ducted" && system.fanCoilId) {
      fanCoilAirSystemIds.add(system.id);
      fanCoilsWithAir.add(system.fanCoilId);
    }
  for (const terminal of project.airTerminals.filter(
    (item) =>
      visible(item) &&
      (includeDucted ||
        !ductedSystemIds.has(item.systemId ?? "") ||
        fanCoilAirSystemIds.has(item.systemId ?? "")),
  )) {
    if (!needsTerminalReconfiguration(terminal) && terminal.elevationM !== null)
      air(
        terminal,
        terminal.elevationM - 0.01,
        terminal.mounting === "ceiling",
        terminal.use === "return",
      );
  }
  for (const system of project.hvacSystems.filter(
    (s) => s.type === "split" || s.type === "vrv",
  ))
    for (const unit of system.indoorUnits.filter(visible)) {
      const room = project.rooms.find((r) => r.id === unit.roomId);
      if (room)
        air(
          unit,
          splitCenterElevationM(room, unit, project) - unit.heightMm / 3000,
          false,
          false,
          // Le feritoie sono sul fronte, non al centro del corpo.
          { frontM: unit.depthMm / 2000 },
        );
    }
  // Come la macchina canalizzata: il corpo non soffia mai in ambiente, anche
  // prima di collegare le bocchette.
  for (const unit of (project.fanCoils ?? []).filter(
    (item) =>
      visible(item) &&
      !fanCoilsWithAir.has(item.id) &&
      !isDuctedFanCoil(
        fanCoilProductAtVersion(item.productId, item.catalogVersion),
      ),
  ))
    unit.mounting === "ceiling"
      ? air(unit, unit.elevationM, true)
      : // A pavimento o a parete la mandata è sulla griglia superiore, verso il
        // bordo frontale: l'aria sale dal bordo e non dal centro del corpo.
        air(unit, unit.elevationM + unit.heightMm / 2000, false, false, {
          frontM: (unit.depthMm ?? 0) / 2000 / 2,
          liftM: 0.3,
        });
  if (mode === "heat")
    for (const radiator of project.radiators.filter(visible)) {
      const room = project.rooms.find((r) => r.id === radiator.roomId);
      if (!room || room.geometryStatus !== "closed") continue;
      // Il calore esce anche dal fronte, verso la stanza, salendo piano: non solo in verticale.
      const ahead = [-Math.sin(radiator.rotation), Math.cos(radiator.rotation)];
      const side = [Math.cos(radiator.rotation), Math.sin(radiator.rotation)];
      for (let i = 0; i < 3; i++) {
        const across = (((i - 1) * radiator.widthMm) / 1000) * 0.3;
        const elevation = 0.1 + (radiator.heightMm / 1000) * 0.55;
        const point = (
          distance: number,
          rise: number,
        ): [number, number, number] => [
          radiator.position.x + side[0] * across + ahead[0] * distance,
          Math.min(room.heightM - 0.05, elevation + rise),
          radiator.position.y + side[1] * across + ahead[1] * distance,
        ];
        fields.push({
          deviceId: radiator.id,
          kind: "convection",
          start: point(radiator.depthMm / 2000, 0),
          control: point(radiator.depthMm / 2000 + 0.7, 0.1),
          end: point(radiator.depthMm / 2000 + 1.5, 0.4),
          widthM: radiator.widthMm / 1000,
        });
      }
      for (let i = 0; i < 3; i++) {
        const across = (((i - 1) * radiator.widthMm) / 1000) * 0.25;
        const x = radiator.position.x + across * Math.cos(radiator.rotation);
        const z = radiator.position.y + across * Math.sin(radiator.rotation);
        const elevation = 0.1 + radiator.heightMm / 1000;
        fields.push({
          deviceId: radiator.id,
          kind: "convection",
          start: [x, elevation, z],
          control: [
            x - Math.sin(radiator.rotation) * 0.15,
            Math.min(room.heightM - 0.05, elevation + 0.45),
            z + Math.cos(radiator.rotation) * 0.15,
          ],
          end: [
            x - Math.sin(radiator.rotation) * 0.3,
            Math.min(room.heightM - 0.03, elevation + 0.95),
            z + Math.cos(radiator.rotation) * 0.3,
          ],
          widthM: radiator.widthMm / 1000,
        });
      }
    }
  return fields;
}
