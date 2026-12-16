import type { Project } from "@/schemas/project";
import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import { hvacProductAtVersion } from "@/domain/catalogs/hvac";
import { calculatePlenum, calculateSupplyPlenum } from "./plenum";
import { machinePlenum, placedPlenumGeometry } from "./placement";
import {
  portAxis,
  portMouthMm,
  type MachinePlenumGeometry,
} from "./machine-plenum";
import { ductedMachineElevationM } from "./machine";

type Vertex = [number, number, number];
type XY = [number, number];
export type TechnicalDrawing = {
  polygons: { points: XY[]; color: string }[];
  lines: XY[][];
  labels: { point: XY; text: string }[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  portCount: number;
};
export type PlenumSide = "supply" | "return";

function createBuilder(view: "isometric" | "top" | "front") {
  const projectVertex = (p: Vertex): XY =>
    view === "front"
      ? [p[0], p[1]]
      : view === "top"
        ? [p[0], -p[2]]
        : [((p[0] - p[2]) * Math.sqrt(3)) / 2, p[1] - (p[0] + p[2]) / 2];
  const polygons: TechnicalDrawing["polygons"] = [],
    lines: XY[][] = [],
    labels: TechnicalDrawing["labels"] = [];
  let ports = 0;
  // Etichette condivise fra i corpi: la vista d'insieme non deve sovrapporre M/R.
  const taken: XY[] = [];
  const polygon = (vertices: Vertex[], color: string) =>
    polygons.push({ points: vertices.map(projectVertex), color });
  const box = (
    w: number,
    h: number,
    d: number,
    at: Vertex,
    angle = 0,
    color = "#b8ccd5",
  ) => {
    const vertex = (x: number, y: number, z: number): Vertex => [
      at[0] + x * Math.cos(angle) - z * Math.sin(angle),
      at[1] + y,
      at[2] + x * Math.sin(angle) + z * Math.cos(angle),
    ];
    const corners = [
      [-1, -1, -1],
      [1, -1, -1],
      [1, 1, -1],
      [-1, 1, -1],
      [-1, -1, 1],
      [1, -1, 1],
      [1, 1, 1],
      [-1, 1, 1],
    ].map(([x, y, z]) => vertex((x * w) / 2, (y * h) / 2, (z * d) / 2));
    for (const [face, factor] of [
      [[4, 5, 6, 7], 1],
      [[1, 2, 6, 5], 0.9],
      [[3, 7, 6, 2], 1.07],
    ] as const)
      polygon(
        face.map((i) => corners[i]),
        factor === 1 ? color : shade(color, factor),
      );
  };
  const shade = (hex: string, factor: number) => {
    const channel = (start: number) =>
      Math.max(
        0,
        Math.min(
          255,
          Math.round(parseInt(hex.slice(start, start + 2), 16) * factor),
        ),
      );
    return `#${[1, 3, 5]
      .map((start) => channel(start).toString(16).padStart(2, "0"))
      .join("")}`;
  };
  const addPlenum = (
    geometry: MachinePlenumGeometry,
    origin: Vertex,
    rotation: number,
    options: { label?: string; portPrefix?: string; color?: string; directTerminal?: Project["airTerminals"][number] | null } = {},
  ) => {
    const face = options.color ?? "#b8ccd5";
    const place = (p: Vertex): Vertex => {
      const x = p[0] * Math.cos(rotation) - p[2] * Math.sin(rotation),
        z = p[0] * Math.sin(rotation) + p[2] * Math.cos(rotation);
      return [origin[0] + x, origin[1] + p[1], origin[2] + z];
    };
    const w = geometry.bodyWidthMm!,
      h = geometry.bodyHeightMm!,
      transition = geometry.transitionDepthMm ?? 0,
      depth = geometry.boxDepthMm ?? 0;
    const inletW = geometry.inlet!.connectionWidthMm,
      inletH = geometry.inlet!.connectionHeightMm;
    // Assonometria vista da +x +y +z: gli stacchi girati dall'altra parte
    // stanno dietro il corpo e si disegnano prima, così il corpo li copre.
    const facing = (port: (typeof geometry.ports)[number]) => {
      const axis = portAxis(port),
        a = place(axis as Vertex),
        o = place([0, 0, 0]);
      return a[0] - o[0] + a[2] - o[2];
    };
    const nearness = (port: (typeof geometry.ports)[number]) => {
      const c = place(port.centerMm as Vertex);
      return c[0] + c[2];
    };
    const ordered = [...geometry.ports].sort((a, b) => nearness(a) - nearness(b));
    const hidden =
      view === "isometric" ? ordered.filter((port) => facing(port) < -1e-6) : [];
    const collar = (port: (typeof geometry.ports)[number], behind: boolean) => {
      const y = port.centerMm[1],
        axis = portAxis(port);
      // Ring in the face plane, offset `along` the collar axis.
      const ring = (along: number) =>
        Array.from({ length: 33 }, (_, i): Vertex => {
          const u = (Math.cos((i * Math.PI) / 16) * port.diameterMm) / 2,
            v = (Math.sin((i * Math.PI) / 16) * port.diameterMm) / 2;
          return place([
            port.centerMm[0] + axis[0] * along + (axis[0] ? 0 : u),
            y + v,
            port.centerMm[2] + axis[2] * along + (axis[0] ? u : 0),
          ]);
        });
      const back = ring(0),
        front = ring(port.collarLengthMm);
      for (let i = 0; i < 32; i += 4)
        polygon([back[i], back[i + 4], front[i + 4], front[i]], "#dce8ec");
      polygon(front, "#eef5f7");
      // Le linee stanno sopra tutti i poligoni: solo per gli stacchi in vista.
      if (!behind) lines.push(front.map(projectVertex));
    };
    for (const port of hidden) collar(port, true);
    if (transition > 0) {
      polygon(
        [
          [-inletW / 2, inletH / 2, 0],
          [inletW / 2, inletH / 2, 0],
          [w / 2, h / 2, transition],
          [-w / 2, h / 2, transition],
        ].map((point) => place(point as Vertex)),
        shade(face, 1.05),
      );
      polygon(
        [
          [inletW / 2, -inletH / 2, 0],
          [inletW / 2, inletH / 2, 0],
          [w / 2, h / 2, transition],
          [w / 2, -h / 2, transition],
        ].map((point) => place(point as Vertex)),
        shade(face, 0.9),
      );
    }
    box(w, h, depth, place([0, 0, transition + depth / 2]), rotation, face);
    labels.push({
      point: projectVertex(place([0, h / 2 + 140, transition + depth / 2])),
      text: options.label ?? "PLENUM",
    });
    const portRows = [
      ...new Set(geometry.ports.map((port) => port.centerMm[1])),
    ].sort((a, b) => b - a);
    // Numeri sovrapposti non si leggono: la vista frontale schiaccia la profondità
    // e stacchi a quota uguale ma a profondità diverse finiscono sullo stesso punto.
    const freePoint = (point: XY): XY => {
      let candidate: XY = [point[0], point[1]];
      for (let guard = 0; guard < 24; guard++) {
        const clash = taken.some(
          (other) =>
            Math.hypot(other[0] - candidate[0], other[1] - candidate[1]) < 26,
        );
        if (!clash) break;
        candidate = [candidate[0], candidate[1] - 45];
      }
      taken.push(candidate);
      return candidate;
    };
    for (const port of ordered)
      if (!hidden.includes(port)) collar(port, false);
    for (const port of geometry.ports) {
      const y = port.centerMm[1],
        axis = portAxis(port),
        mouthLocal = portMouthMm(port);
      const outlet = projectVertex(place(mouthLocal));
      // Top projection collapses vertical rows; front labels sit below the
      // collars so their white callouts do not cover the openings. In
      // isometric each label moves outwards along its own collar.
      const row = portRows.indexOf(y) * 45,
        radius = port.diameterMm / 2;
      const outward = projectVertex(
        place([
          mouthLocal[0] + axis[0] * 170,
          // Lo stacco nascosto ha l'etichetta sopra il corpo, gli altri sotto.
          mouthLocal[1] + (hidden.includes(port) ? radius + 170 : -radius - 60),
          mouthLocal[2] + axis[2] * 170,
        ]),
      );
      const callout: XY =
        view === "top"
          ? [outlet[0], outlet[1] - 55 - row]
          : view === "front"
            ? [outlet[0], outlet[1] - radius - 28 - row]
            : [outward[0], outward[1] - row];
      const labelPoint = freePoint(callout);
      lines.push([outlet, labelPoint]);
      labels.push({
        point: labelPoint,
        text: `${options.portPrefix ?? ""}${port.number} · Ø ${port.diameterMm} mm`,
      });
    }
    // La bocchetta diretta (sfilo) chiude la faccia inferiore del corpo:
    // è un collegamento distinto dagli stacchi circolari, senza flessibile.
    if (options.directTerminal) {
      const terminal = options.directTerminal;
      const terminalWidth = airTerminalFaceWidthMm(terminal);
      const terminalDepth = terminal.heightMm;
      // Lo sfilo montato direttamente è sempre sulla faccia inferiore,
      // anche se la bocchetta conserva la posa originaria a parete.
      const center: Vertex = [0, -h / 2 - 4, transition + depth / 2];
      box(terminalWidth, 8, terminalDepth, place(center), rotation, "#465660");
      const start = projectVertex(place([0, -h / 2, transition + depth / 2]));
      const target = freePoint([start[0], start[1] - 95]);
      lines.push([start, target]);
      labels.push({ point: target, text: "BOCCHETTA DIRETTA · SFILO" });
    }
    ports += geometry.ports.length;
  };
  const finish = (): TechnicalDrawing => {
    const points = [
      ...polygons.flatMap((p) => p.points),
      ...lines.flat(),
      ...labels.map((l) => l.point),
    ];
    return {
      polygons,
      lines,
      labels,
      portCount: ports,
      bounds: {
        minX: Math.min(...points.map((p) => p[0])) - 60,
        maxX: Math.max(...points.map((p) => p[0])) + 60,
        minY: Math.min(...points.map((p) => p[1])) - 60,
        maxY: Math.max(...points.map((p) => p[1])) + 60,
      },
    };
  };
  return { projectVertex, polygon, box, addPlenum, labels, finish };
}

/** La posa diretta usa il corpo salvato, come nella scena 3D, anziché il corpo minimo calcolato. */
export function drawingGeometry(
  geometry: MachinePlenumGeometry | null | undefined,
  saved: Project["plenums"][number] | null | undefined,
): MachinePlenumGeometry | null | undefined {
  if (!geometry || !saved?.directTerminalId) return geometry;
  const total = saved.depthMm;
  const transition = Math.min(geometry.transitionDepthMm ?? 0, Math.max(20, total - 150));
  // Con min > max (Ø oltre faccia/box) il centro è il punto medio: Math.max(min, …) usciva dal corpo.
  const clamp = (value: number, min: number, max: number) =>
    min > max ? (min + max) / 2 : Math.max(min, Math.min(max, value));
  const ports = geometry.ports.map((port) => {
    const radius = port.diameterMm / 2;
    const [x, y, z] = port.centerMm;
    const side = port.face === "left" || port.face === "right";
    return {
      ...port,
      centerMm: [
        side ? (port.face === "left" ? -saved.widthMm / 2 : saved.widthMm / 2) : clamp(x, -saved.widthMm / 2 + radius, saved.widthMm / 2 - radius),
        clamp(y, -saved.heightMm / 2 + radius, saved.heightMm / 2 - radius),
        side ? clamp(z, transition + radius, total - radius) : total,
      ] as [number, number, number],
    };
  });
  return { ...geometry, bodyWidthMm: saved.widthMm, bodyHeightMm: saved.heightMm,
    totalDepthMm: total, transitionDepthMm: transition, boxDepthMm: Math.max(20, total - transition), ports };
}

/** Orthographic projection of the actual dimensioned 3D assembly, printable vectors. */
export function plenumTechnicalDrawing(
  project: Project,
  systemId: string,
  view: "isometric" | "top" | "front" = "isometric",
  options: { use?: PlenumSide; label?: string; machine?: boolean } = {},
): TechnicalDrawing | null {
  const use = options.use ?? "supply";
  const result =
    use === "supply"
      ? calculateSupplyPlenum(project, systemId)
      : calculatePlenum(project, systemId, "return");
  const system = project.hvacSystems.find((s) => s.id === systemId);
  const saved = project.plenums.find(
    (pl) =>
      pl.systemId === systemId &&
      pl.use === use &&
      (pl.attachmentId == null ||
        system?.indoorUnits.some((unit) => unit.id === pl.attachmentId)),
  );
  const calculatedGeometry = saved
    ? placedPlenumGeometry(project, saved)
    : result.machineGeometry;
  const geometry = drawingGeometry(calculatedGeometry, saved);
  if (
    !geometry?.bodyWidthMm ||
    !geometry.bodyHeightMm ||
    !geometry.totalDepthMm ||
    !geometry.inlet
  )
    return null;
  const builder = createBuilder(view);
  const machine = system?.indoorUnits[0];
  const dims =
    system?.genericMachine ??
    (system
      ? hvacProductAtVersion(system.productId, system.catalogVersion)
      : null);
  if (view !== "front" && options.machine !== false && dims?.widthMm && dims.heightMm && dims.depthMm) {
    let center: Vertex = [0, 0, -dims.depthMm / 2];
    const anchor =
      saved ?? (system ? machinePlenum(project, systemId, use) : null);
    if (anchor && machine) {
      const x = (machine.position.x - anchor.position.x) * 1000,
        z = (machine.position.y - anchor.position.y) * 1000;
      const elevation = ductedMachineElevationM(project, system!, machine);
      center = [
        x * Math.cos(anchor.rotation) + z * Math.sin(anchor.rotation),
        (elevation - (anchor.elevationM ?? elevation)) * 1000,
        -x * Math.sin(anchor.rotation) +
          z * Math.cos(anchor.rotation) +
          anchor.depthMm / 2,
      ];
    }
    builder.box(
      dims.widthMm,
      dims.heightMm,
      dims.depthMm,
      center,
      anchor && machine ? machine.rotation - anchor.rotation : 0,
      "#dbe3e6",
    );
    builder.labels.push({
      point: builder.projectVertex([
        center[0],
        center[1] + dims.heightMm / 2 + 60,
        center[2],
      ]),
      text: "MACCHINA",
    });
  }
  builder.addPlenum(geometry, [0, 0, 0], 0, {
    label:
      options.label ?? (use === "return" ? "PLENUM RIPRESA" : "PLENUM MANDATA"),
    // Blu per la mandata, sabbia per la ripresa: stessa convenzione della vista
    // d'insieme, così i due lati non si confondono fra le pagine.
    color: use === "supply" ? "#bcd8e6" : "#e5d2b8",
    directTerminal: saved?.directTerminalId ? project.airTerminals.find((terminal) => terminal.id === saved.directTerminalId) : null,
  });
  return builder.finish();
}

/**
 * Vista d'insieme della macchina con i plenum di mandata e ripresa montati ai
 * due lati: serve a chi fabbrica i corpi su misura, non al dossier cliente.
 */
export function machineAssemblyDrawing(
  project: Project,
  systemId: string,
  view: "isometric" | "top" = "isometric",
  uses: readonly PlenumSide[] = ["supply", "return"],
): TechnicalDrawing | null {
  const system = project.hvacSystems.find(
    (candidate) => candidate.id === systemId && candidate.type === "ducted",
  );
  const machine = system?.indoorUnits[0];
  const dims =
    system?.genericMachine ??
    (system
      ? hvacProductAtVersion(system.productId, system.catalogVersion)
      : null);
  if (!system || !machine || !dims?.widthMm || !dims.heightMm || !dims.depthMm)
    return null;
  const builder = createBuilder(view);
  const halfDepth = dims.depthMm / 2;
  // Vista esplosa: un distacco leggibile separa i corpi dalla macchina, che
  // altrimenti resta nascosta dietro plenum della stessa larghezza.
  const explodeMm = 120;
  const parts = uses.flatMap((use) => {
    const result = calculatePlenum(project, systemId, use);
    const saved = project.plenums.find(
      (pl) =>
        pl.systemId === systemId &&
        pl.use === use &&
        (pl.attachmentId == null ||
          system.indoorUnits.some((unit) => unit.id === pl.attachmentId)),
    );
    const calculatedGeometry = saved
      ? placedPlenumGeometry(project, saved)
      : result.machineGeometry;
    const geometry = drawingGeometry(calculatedGeometry, saved);
    return geometry?.bodyWidthMm &&
      geometry.bodyHeightMm &&
      geometry.totalDepthMm &&
      geometry.inlet
      ? [{ use, geometry, directTerminal: saved?.directTerminalId ? project.airTerminals.find((terminal) => terminal.id === saved.directTerminalId) : null }]
      : [];
  });
  const addPlenum = ({ use, geometry, directTerminal }: (typeof parts)[number]) =>
    builder.addPlenum(
      geometry,
      [0, 0, (use === "supply" ? 1 : -1) * (halfDepth + explodeMm)],
      use === "supply" ? 0 : Math.PI,
      {
        label: use === "supply" ? "PLENUM MANDATA" : "PLENUM RIPRESA",
        portPrefix: use === "supply" ? "M" : "R",
        directTerminal,
        // Mandata e ripresa restano distinguibili anche in stampa grigia.
        color: use === "supply" ? "#bcd8e6" : "#e5d2b8",
      },
    );
  // Dal fondo verso la camera: ripresa, macchina, mandata. Il painter's
  // algorithm non ha depth buffer, quindi l'ordine è la profondità.
  for (const part of parts.filter((part) => part.use === "return"))
    addPlenum(part);
  builder.box(
    dims.widthMm,
    dims.heightMm,
    dims.depthMm,
    [0, 0, 0],
    0,
    "#dbe3e6",
  );
  builder.labels.push({
    point: builder.projectVertex([0, dims.heightMm / 2 + 60, 0]),
    text: "MACCHINA",
  });
  for (const part of parts.filter((part) => part.use === "supply"))
    addPlenum(part);
  return parts.length ? builder.finish() : null;
}
