import type { Point, Project, Room, Wall } from "@/schemas/project";
import {
  fanCoilDefaultPanelType,
  fanCoilMaximumPoint,
  fanCoilPanelDimensions,
  fanCoilRecessDepthMm,
  fanCoilProductAtVersion,
  isConcealedFanCoil,
  isHorizontalCeilingFanCoil,
  isRecessedFanCoil,
  type FanCoilPanelType,
  type FanCoilProduct,
} from "@/domain/catalogs/fan-coils";
import { footprintCorners } from "@/domain/geometry/footprint";
import {
  positionAlongRoomWall,
  positionRecessedAlongRoomWall,
  roomWallSpan,
} from "@/domain/geometry/placement";
import {
  add,
  area,
  bounds,
  distance,
  projection,
  scale,
  subtract,
} from "@/domain/geometry/primitives";
import {
  deviceEnvelopeInsideRoom,
  deviceEnvelopesOverlap,
  projectDeviceEnvelopes,
  type DeviceEnvelope,
} from "@/domain/geometry/device-envelope";
import {
  clipToConvex,
  pillarFootprint,
  pillarSpanM,
} from "@/domain/geometry/pillars";
import { ceilingBandPolygon, roofHeightAt } from "@/domain/geometry/ceilings";
import { convexFootprintsOverlap } from "@/domain/geometry/footprint";
import { drywallSideForRoom } from "@/domain/geometry/drywall-sides";

export type FanCoilPlacement = NonNullable<Project["fanCoils"]>[number];
export type FanCoilPose = Pick<
  FanCoilPlacement,
  "position" | "rotation" | "wallId" | "mounting" | "elevationM"
>;

/**
 * A soffitto i gruppi nudi FCZ P/PO restano distesi. La dimensione minore
 * (l'altezza di catalogo, 216 mm) è verticale, la maggiore (la profondità,
 * 453/558 mm) sta in pianta: i salvataggi precedenti all'allineamento degli
 * assi della scheda conservano le due quote invertite e restano corretti.
 */
export function fanCoilHorizontalCeiling(
  unit: Pick<FanCoilPlacement, "mounting" | "productId" | "catalogVersion">,
) {
  return (
    unit.mounting === "ceiling" &&
    isHorizontalCeilingFanCoil(
      fanCoilProductAtVersion(unit.productId, unit.catalogVersion),
    )
  );
}

/** Profondità dell'ingombro in pianta. */
export function fanCoilPlanDepthMm(unit: FanCoilPlacement) {
  if (fanCoilHorizontalCeiling(unit))
    return Math.max(unit.heightMm, unit.depthMm);
  return unit.mounting === "ceiling" ? unit.heightMm : unit.depthMm;
}

/** Altezza dell'ingombro rispetto al pavimento. */
export function fanCoilVerticalSizeMm(unit: FanCoilPlacement) {
  if (fanCoilHorizontalCeiling(unit))
    return Math.min(unit.heightMm, unit.depthMm);
  return unit.mounting === "ceiling" ? unit.depthMm : unit.heightMm;
}

type FanCoilHeightZone = {
  minM: number;
  maxM: number;
  reference: "below" | "band" | "ceiling";
};

/** Spazio disponibile dietro la faccia interna: muratura più controparete. */
function availableWallDepthM(wall: Wall, roomId: string): number {
  return wall.thickness + (drywallSideForRoom(wall, roomId)?.offsetM ?? 0);
}

/** Spessore utile del muro per un incasso: muro più controparete sul lato stanza. */
export { availableWallDepthM };

/** Innova Filomuro (Slim Fit): ventilconvettore a parete in alto, come uno split. */
export const isHighWallFanCoil = (product: Pick<FanCoilProduct, "family"> | null) =>
  !!product?.family.startsWith("Filomuro");

/** Distanza tra la faccia superiore del corpo e il soffitto, come per lo split (splitCenterElevationM). */
const HIGH_WALL_GAP_M = 0.1;

/**
 * Quota del centro di un Filomuro a parete: la base del corpo sta HIGH_WALL_GAP_M sotto il
 * soffitto finito (come uno split). Null se il modello non è da posa alta o manca lo spazio.
 */
export function highWallElevationM(
  project: Project,
  room: Room,
  product: FanCoilProduct,
  position: Point,
  rotation: number,
  panelType: FanCoilPanelType | null,
): number | null {
  if (!isHighWallFanCoil(product)) return null;
  const range = fanCoilCeilingRange(project, room, product, position, rotation, "wall", panelType);
  if (!range) return null;
  const heightMm = fanCoilPanelDimensions(product, panelType)?.heightMm ?? product.heightMm;
  return range.defaultM - HIGH_WALL_GAP_M + heightMm / 2000;
}

export function fanCoilWallRecess(product: Pick<FanCoilProduct, "family" | "features" | "depthMm"> | null, wall: Wall, roomId: string) {
  // FCZ PO/POR: gruppi canalizzati profondi quanto taglia; dietro una controparete
  // abbastanza profonda il corpo sta nell'intercapedine, a filo fronte come un incasso.
  return isRecessedFanCoil(product) || ((product?.family === "FCZ PO" || product?.family === "FCZ POR") && (drywallSideForRoom(wall, roomId)?.offsetM ?? 0) >= product.depthMm / 1000);
}
/** Ceiling poses retain a lower-face datum: exposed bodies hang below, concealed bodies occupy the technical void. */
export function fanCoilCeilingRange(
  project: Project,
  room: Room,
  product: Pick<
    FanCoilProduct,
    | "widthMm"
    | "heightMm"
    | "depthMm"
    | "recessDepthMm"
    | "family"
    | "features"
    | "ceilingInstallation"
  > &
    Partial<Pick<FanCoilProduct, "model" | "pipes">>,
  position: Point,
  rotation = 0,
  mounting: FanCoilPlacement["mounting"] = "ceiling",
  panelType: FanCoilPanelType | null = null,
): { ranges: FanCoilHeightZone[]; defaultM: number } | null {
  const resolvedPanelType =
    panelType ??
    (product.pipes
      ? fanCoilDefaultPanelType(
          { family: product.family, pipes: product.pipes },
          mounting,
        )
      : null);
  const panel =
    product.model && product.pipes
      ? fanCoilPanelDimensions(
          {
            family: product.family,
            model: product.model,
            pipes: product.pipes,
          },
          resolvedPanelType,
        )
      : null;
  const widthMm = panel?.widthMm ?? product.widthMm;
  const heightMm = panel?.heightMm ?? product.heightMm;
  const horizontal =
    mounting === "ceiling" && isHorizontalCeilingFanCoil(product);
  const planDepthMm =
    mounting === "ceiling"
      ? horizontal
        ? Math.max(heightMm, product.depthMm)
        : heightMm
      : product.depthMm;
  const corners = footprintCorners(
    position,
    widthMm / 1000,
    planDepthMm / 1000,
    rotation,
  );
  const structural = Math.min(
    ...corners.map((point) => roofHeightAt(project, room, point)),
  );
  const bands = (room.ceilingBands ?? []).flatMap((band) => {
    const polygon = ceilingBandPolygon(project, room, band);
    if (polygon.length < 3) return [];
    const areaM2 = area(clipToConvex(corners, polygon));
    return areaM2 > 1e-8 ? [{ elevationM: band.elevationM, areaM2 }] : [];
  });
  const depth =
    (mounting === "ceiling"
      ? horizontal
        ? Math.min(heightMm, product.depthMm)
        : isRecessedFanCoil(product)
          ? fanCoilRecessDepthMm(product, resolvedPanelType)
          : product.depthMm
      : heightMm) / 1000;
  const minimum =
    mounting === "ceiling"
      ? Math.max(0.01, product.ceilingInstallation?.minFaceHeightM ?? 0)
      : 0;
  const below =
    Math.min(
      structural,
      room.ceilingHeightM ?? structural,
      ...bands.map((band) => band.elevationM),
    ) - depth;
  const ranges: FanCoilHeightZone[] = [];
  const concealed = isConcealedFanCoil(product);
  // Un apparecchio senza mobile non si appende a vista sotto il soffitto: la
  // posa a soffitto è ammessa solo dentro un controsoffitto o un vuoto tecnico.
  if (!(concealed && mounting === "ceiling") && below >= minimum)
    ranges.push({ minM: minimum, maxM: below, reference: "below" });
  if (!concealed) return ranges.length ? { ranges, defaultM: below } : null;
  // Valid ceiling bands do not overlap; their clipped areas also cover a joint between adjacent bands.
  const covered = bands.reduce((sum, band) => sum + band.areaM2, 0);
  const footprint = area(corners);
  if (covered > footprint + 1e-8) return null;
  const voids: Array<{
    bottom: number;
    top: number;
    reference: "band" | "ceiling";
  }> = [];
  if (bands.length > 0 && covered >= footprint - 1e-8)
    voids.push({
      bottom: Math.max(...bands.map((band) => band.elevationM)),
      top: room.ceilingHeightM ?? structural,
      reference: "band",
    });
  if (room.ceilingHeightM !== null)
    voids.push({
      bottom: room.ceilingHeightM,
      top: structural,
      reference: "ceiling",
    });
  let defaultM: number | undefined;
  for (const space of voids) {
    const minM = Math.max(space.bottom, minimum),
      maxM = Math.min(space.top, structural) - depth;
    if (minM > maxM + 1e-8) continue;
    ranges.push({ minM, maxM, reference: space.reference });
    defaultM ??= minM;
  }
  return ranges.length ? { ranges, defaultM: defaultM ?? below } : null;
}

export function fanCoilEnvelope(
  unit: FanCoilPlacement,
  selectedProduct?: Pick<FanCoilProduct, "family" | "model" | "pipes"> | null,
): DeviceEnvelope {
  const ceiling = unit.mounting === "ceiling";
  const product =
    selectedProduct ??
    fanCoilProductAtVersion(unit.productId, unit.catalogVersion);
  const panel = product
    ? fanCoilPanelDimensions(
        product,
        unit.panelType ?? fanCoilDefaultPanelType(product, unit.mounting),
      )
    : null;
  const widthMm = panel?.widthMm ?? unit.widthMm;
  const heightMm = panel?.heightMm ?? unit.heightMm;
  const horizontal = ceiling && isHorizontalCeilingFanCoil(product);
  const planDepthMm =
    ceiling && !horizontal
      ? heightMm
      : horizontal
        ? Math.max(heightMm, unit.depthMm)
        : unit.depthMm;
  const verticalMm =
    ceiling && !horizontal
      ? unit.depthMm
      : horizontal
        ? Math.min(heightMm, unit.depthMm)
        : heightMm;
  return {
    deviceId: unit.id,
    floorId: unit.floorId,
    roomId: unit.roomId,
    cornersXY: footprintCorners(
      unit.position,
      widthMm / 1000,
      planDepthMm / 1000,
      unit.rotation,
    ),
    minZ: ceiling ? unit.elevationM : unit.elevationM - heightMm / 2000,
    maxZ: ceiling
      ? unit.elevationM + verticalMm / 1000
      : unit.elevationM + heightMm / 2000,
  };
}
function candidateUnit(
  room: Room,
  product: FanCoilProduct,
  panelType: FanCoilPanelType | null,
): FanCoilPlacement {
  return {
    id: "candidate",
    roomId: room.id,
    floorId: room.floorId,
    productId: product.id,
    catalogVersion: "candidate",
    widthMm: product.widthMm,
    heightMm: product.heightMm,
    depthMm: product.depthMm,
    operatingPointIndex: fanCoilMaximumPoint(product).index,
    controllerId: null,
    controllerBoard: null,
    panelType,
    coverType: null,
    locked: false,
  } as FanCoilPlacement;
}

/**
 * Posa del nuovo modello al posto di `old`: stesso punto di appoggio, quindi a
 * parete la faccia posteriore resta ferma e il corpo cresce verso l'interno,
 * a soffitto resta il centro. Null se non entra: si cerca allora una posa libera.
 */
export function replacementFanCoilPose(
  project: Project,
  room: Room,
  product: FanCoilProduct,
  old: FanCoilPlacement,
  mounting: FanCoilPlacement["mounting"],
  panelType: FanCoilPanelType | null,
): FanCoilPose | null {
  if (
    old.mounting !== mounting ||
    old.roomId !== room.id ||
    !product.mountings.includes(mounting)
  )
    return null;
  const panel = fanCoilPanelDimensions(product, panelType);
  const widthM = (panel?.widthMm ?? product.widthMm) / 1000;
  let pose: FanCoilPose | null = null;
  if (mounting === "ceiling") {
    const range = fanCoilCeilingRange(
      project,
      room,
      product,
      old.position,
      old.rotation,
      mounting,
      panelType,
    );
    if (range)
      pose = {
        position: old.position,
        rotation: old.rotation,
        wallId: null,
        mounting,
        elevationM: range.defaultM,
      };
  } else {
    const wall = project.walls.find(
      (w) => w.id === old.wallId && room.wallIds.includes(w.id),
    );
    const span = wall && roomWallSpan(room, wall);
    if (!wall || !span || span.lengthM < widthM + 0.08) return null;
    const recessed = fanCoilWallRecess(product, wall, room.id);
    if (
      recessed &&
      availableWallDepthM(wall, room.id) + 1e-6 <
        fanCoilRecessDepthMm(product, panelType) / 1000 - 0.002
    )
      return null;
    const along = scale(subtract(span.end, span.start), 1 / span.lengthM);
    const from = subtract(old.position, span.start);
    const offset = Math.min(
      Math.max(from.x * along.x + from.y * along.y, widthM / 2 + 0.04),
      span.lengthM - widthM / 2 - 0.04,
    );
    const position = (
      recessed ? positionRecessedAlongRoomWall : positionAlongRoomWall
    )(room, wall, offset, product.depthMm / 1000);
    const rotation = Math.atan2(along.y, along.x);
    const oldProduct = fanCoilProductAtVersion(old.productId, old.catalogVersion);
    const elevationM =
      highWallElevationM(project, room, product, position, rotation, panelType) ??
      (isHighWallFanCoil(oldProduct)
        ? 0.1 + (panel?.heightMm ?? product.heightMm) / 2000
        : old.elevationM - old.heightMm / 2000 + product.heightMm / 2000);
    pose = { wallId: wall.id, mounting, position, rotation, elevationM };
  }
  return pose &&
    fanCoilPlacementValid(project, { ...candidateUnit(room, product, panelType), ...pose }, product)
    ? pose
    : null;
}

/**
 * Posa ad incasso su parete: faccia anteriore a filo, corpo nella muratura o
 * nella controparete. Il centro è dietro la faccia interna, quindi il controllo
 * generico «dentro la stanza» non si applica al corpo intero.
 */
export function fanCoilRecessedWallValid(
  project: Project,
  room: Room,
  unit: FanCoilPlacement,
  product: Pick<
    FanCoilProduct,
    | "family"
    | "model"
    | "pipes"
    | "widthMm"
    | "heightMm"
    | "features"
    | "ceilingInstallation"
    | "depthMm"
    | "recessDepthMm"
  >,
): boolean {
  const wall = project.walls.find(
    (item) => item.id === unit.wallId && item.floorId === room.floorId,
  );
  if (!wall) return false;
  const span = roomWallSpan(room, wall);
  const panelType =
    unit.panelType ?? fanCoilDefaultPanelType(product, unit.mounting);
  const panel = fanCoilPanelDimensions(product, panelType);
  const visibleWidthMm = panel?.widthMm ?? unit.widthMm;
  const visibleHeightMm = panel?.heightMm ?? unit.heightMm;
  if (!span || span.lengthM + 1e-6 < visibleWidthMm / 1000) return false;
  const depthM = unit.depthMm / 1000;
  if (
    availableWallDepthM(wall, room.id) + 1e-6 <
    fanCoilRecessDepthMm(product, panelType) / 1000 - 0.002
  )
    return false;
  const along = distance(
    span.start,
    projection(unit.position, span.start, span.end),
  );
  if (
    along - visibleWidthMm / 2000 < -1e-6 ||
    along + visibleWidthMm / 2000 > span.lengthM + 1e-6
  )
    return false;
  const expected = positionRecessedAlongRoomWall(room, wall, along, depthM);
  if (distance(unit.position, expected) > 1e-4) return false;
  const v = scale(subtract(span.end, span.start), 1 / span.lengthM);
  const normal = { x: -v.y, y: v.x };
  const frontCenter = add(unit.position, scale(normal, depthM / 2));
  // Solo la faccia a vista deve stare nella stanza: il corpo è nella parete.
  const frontEnvelope = {
    ...fanCoilEnvelope(unit, product),
    cornersXY: footprintCorners(
      frontCenter,
      visibleWidthMm / 1000,
      0.002,
      unit.rotation,
    ),
  };
  if (!deviceEnvelopeInsideRoom(frontEnvelope, room, false, project))
    return false;
  const range = fanCoilCeilingRange(
    project,
    room,
    {
      ...unit,
      widthMm: visibleWidthMm,
      heightMm: visibleHeightMm,
      family: product.family,
      model: product.model,
      pipes: product.pipes,
      features: product.features,
      depthMm: product.depthMm,
      recessDepthMm: product.recessDepthMm,
      ceilingInstallation: product.ceilingInstallation,
    },
    frontCenter,
    unit.rotation,
    unit.mounting,
    panelType,
  );
  const bottom = unit.elevationM - visibleHeightMm / 2000;
  return !!range?.ranges.some(
    (zone) => bottom >= zone.minM - 1e-7 && bottom <= zone.maxM + 1e-7,
  );
}

export function fanCoilPlacementValid(
  project: Project,
  unit: FanCoilPlacement,
  product: Pick<
    FanCoilProduct,
    | "family"
    | "model"
    | "pipes"
    | "widthMm"
    | "heightMm"
    | "features"
    | "ceilingInstallation"
    | "depthMm"
    | "recessDepthMm"
  > | null = fanCoilProductAtVersion(unit.productId, unit.catalogVersion),
): boolean {
  const room = project.rooms.find(
    (r) => r.id === unit.roomId && r.floorId === unit.floorId,
  );
  if (!room) return false;
  const envelope = fanCoilEnvelope(unit, product);
  if (unit.mounting === "ceiling" && !product) return false;
  const wall = project.walls.find((w) => w.id === unit.wallId);
  const recessedWall = unit.mounting === "wall" && !!wall && fanCoilWallRecess(product, wall, room.id);
  if (recessedWall) {
    if (!product || !fanCoilRecessedWallValid(project, room, unit, product))
      return false;
  } else {
    if (!deviceEnvelopeInsideRoom(envelope, room, false, project)) return false;
    const range = fanCoilCeilingRange(
      project,
      room,
      {
        ...unit,
        family: product?.family ?? "",
        model: product?.model ?? "",
        pipes: product?.pipes ?? "2",
        features: product?.features ?? [],
        depthMm: product?.depthMm ?? unit.depthMm,
        recessDepthMm: product?.recessDepthMm,
        ceilingInstallation: product?.ceilingInstallation,
      },
      unit.position,
      unit.rotation,
      unit.mounting,
      unit.panelType,
    );
    const bottom =
      unit.mounting === "ceiling"
        ? unit.elevationM
        : unit.elevationM - unit.heightMm / 2000;
    if (
      !range?.ranges.some(
        (zone) => bottom >= zone.minM - 1e-7 && bottom <= zone.maxM + 1e-7,
      )
    )
      return false;
  }
  if (unit.mounting === "wall" && !room.wallIds.includes(unit.wallId ?? ""))
    return false;
  if (
    [
      ...projectDeviceEnvelopes(project),
      ...(project.fanCoils ?? []).map((item) => fanCoilEnvelope(item)),
    ].some((other) => deviceEnvelopesOverlap(envelope, other))
  )
    return false;
  if (
    (project.pillars ?? []).some((p) => {
      if (p.floorId !== room.floorId) return false;
      const [low, high] = pillarSpanM(project, p);
      return (
        envelope.minZ < high &&
        envelope.maxZ > low &&
        convexFootprintsOverlap(envelope.cornersXY, pillarFootprint(p))
      );
    })
  )
    return false;
  if (unit.mounting === "wall") {
    const wall = project.walls.find((w) => w.id === unit.wallId);
    if (!wall || !roomWallSpan(room, wall)) return false;
    const visibleWidthMm =
      (product &&
        fanCoilPanelDimensions(
          product,
          unit.panelType ?? fanCoilDefaultPanelType(product, unit.mounting),
        )?.widthMm) ??
      unit.widthMm;
    const centerAlong = distance(
      wall.start,
      projection(unit.position, wall.start, wall.end),
    );
    if (
      project.openings.some(
        (o) =>
          o.wallId === wall.id &&
          centerAlong + visibleWidthMm / 2000 > o.offsetM &&
          centerAlong - visibleWidthMm / 2000 < o.offsetM + o.widthM &&
          envelope.maxZ > (o.sillHeightM ?? 0) &&
          envelope.minZ < (o.sillHeightM ?? 0) + o.heightM,
      )
    )
      return false;
  }
  return true;
}

export function initialFanCoilPose(
  project: Project,
  room: Room,
  product: FanCoilProduct,
  mounting: FanCoilPlacement["mounting"],
  panelType: FanCoilPanelType | null = fanCoilDefaultPanelType(
    product,
    mounting,
  ),
): FanCoilPose | null {
  if (!product.mountings.includes(mounting)) return null;
  const panel = fanCoilPanelDimensions(product, panelType);
  const visibleWidthMm = panel?.widthMm ?? product.widthMm;
  const visibleHeightMm = panel?.heightMm ?? product.heightMm;
  const base = candidateUnit(room, product, panelType);
  const poses: FanCoilPose[] = [];
  if (mounting === "wall") {
    for (const wall of project.walls.filter((w) =>
      room.wallIds.includes(w.id),
    )) {
      const recessed = fanCoilWallRecess(product, wall, room.id);
      const span = roomWallSpan(room, wall);
      if (!span || span.lengthM < visibleWidthMm / 1000 + 0.08) continue;
      if (
        recessed &&
        availableWallDepthM(wall, room.id) + 1e-6 <
          fanCoilRecessDepthMm(product, panelType) / 1000 - 0.002
      )
        continue;
      const rotation = Math.atan2(
        span.end.y - span.start.y,
        span.end.x - span.start.x,
      );
      const offsets = [span.lengthM / 2];
      for (
        let offset = visibleWidthMm / 2000 + 0.04;
        offset <= span.lengthM - visibleWidthMm / 2000 - 0.04;
        offset += 0.2
      )
        offsets.push(offset);
      for (const offset of offsets) {
        const position = recessed
          ? positionRecessedAlongRoomWall(
              room,
              wall,
              offset,
              product.depthMm / 1000,
            )
          : positionAlongRoomWall(room, wall, offset, product.depthMm / 1000);
        poses.push({
          wallId: wall.id,
          mounting,
          position,
          rotation,
          elevationM:
            highWallElevationM(project, room, product, position, rotation, panelType) ??
            0.1 + visibleHeightMm / 2000,
        });
      }
    }
  } else {
    const box = bounds(room.polygon);
    const positions: Point[] = [room.centroid];
    for (
      let x = box.minX + visibleWidthMm / 2000 + 0.02;
      x < box.maxX;
      x += 0.35
    )
      for (
        let y = box.minY + visibleHeightMm / 2000 + 0.02;
        y < box.maxY;
        y += 0.35
      )
        positions.push({ x, y });
    for (const position of positions) {
      const range = fanCoilCeilingRange(
        project,
        room,
        product,
        position,
        0,
        mounting,
        panelType,
      );
      if (!range) continue;
      const pose: FanCoilPose = {
        position,
        rotation: 0,
        wallId: null,
        mounting,
        elevationM: range.defaultM,
      };
      if (fanCoilPlacementValid(project, { ...base, ...pose }, product))
        return pose;
    }
    return null;
  }
  return (
    poses.find((pose) =>
      fanCoilPlacementValid(project, { ...base, ...pose }, product),
    ) ?? null
  );
}
