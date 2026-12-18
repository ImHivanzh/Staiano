import type { Point } from "@/schemas/project";
import { distance, onSegment, pointInPolygon } from "./primitives";
import { floorBounds, solidWalls } from "./indoor-route";

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };
const EPSILON = 1e-9;
const BUCKET_M = 2;
/**
 * Tentativi di A* quando una tratta della polilinea resta fuori dal piano: ogni
 * giro vieta le tratte incriminate, così la griglia non rientra nello stesso
 * varco che esiste solo fra i centri delle caselle.
 */
const MAX_REPAIRS = 4;
/** Raggio massimo (m) entro cui cercare una casella libera per un collare. */
const COLLAR_REACH_M = 3;
/** Passi massimi di uno svuotamento di banda attorno a una tratta non valida. */
const SWEEP_LIMIT = 100;

export type PlanGrid = {
  cell: number;
  minX: number;
  minY: number;
  cols: number;
  rows: number;
  free: Uint8Array;
};

const gridCache = new WeakMap<Point[][], Map<number, PlanGrid>>();

/**
 * Griglia di calpestio del piano, una volta per insieme di poligoni: la ricerca
 * dei percorsi costa pochi millisecondi invece dei secondi del grafo di
 * visibilità su piante grandi.
 */
export function planGrid(polygons: Point[][], cell = 0.15): PlanGrid {
  let perCell = gridCache.get(polygons);
  if (!perCell) gridCache.set(polygons, (perCell = new Map()));
  const cached = perCell.get(cell);
  if (cached) return cached;
  const bounds = floorBounds(polygons);
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const polygon of polygons) {
    const box = bounds.get(polygon)!;
    minX = Math.min(minX, box.minX);
    minY = Math.min(minY, box.minY);
    maxX = Math.max(maxX, box.maxX);
    maxY = Math.max(maxY, box.maxY);
  }
  if (!Number.isFinite(minX)) {
    minX = minY = 0;
    maxX = maxY = 1;
  }
  const cols = Math.max(1, Math.ceil((maxX - minX) / cell));
  const rows = Math.max(1, Math.ceil((maxY - minY) / cell));
  // Poligoni raggruppati in celle larghe: ogni casella della griglia prova solo
  // i pochi poligoni che la possono contenere.
  const buckets = new Map<number, number[]>();
  const key = (bx: number, by: number) => bx * 100003 + by;
  polygons.forEach((polygon, index) => {
    const box = bounds.get(polygon)!;
    for (
      let bx = Math.floor(box.minX / BUCKET_M);
      bx <= Math.floor(box.maxX / BUCKET_M);
      bx++
    )
      for (
        let by = Math.floor(box.minY / BUCKET_M);
        by <= Math.floor(box.maxY / BUCKET_M);
        by++
      ) {
        const slot = key(bx, by);
        const list = buckets.get(slot);
        if (list) list.push(index);
        else buckets.set(slot, [index]);
      }
  });
  const free = new Uint8Array(cols * rows);
  for (let iy = 0; iy < rows; iy++)
    for (let ix = 0; ix < cols; ix++) {
      const x = minX + (ix + 0.5) * cell,
        y = minY + (iy + 0.5) * cell;
      const list = buckets.get(
        key(Math.floor(x / BUCKET_M), Math.floor(y / BUCKET_M)),
      );
      if (!list) continue;
      for (const index of list) {
        const polygon = polygons[index],
          box = bounds.get(polygon)!;
        if (
          x < box.minX - EPSILON ||
          x > box.maxX + EPSILON ||
          y < box.minY - EPSILON ||
          y > box.maxY + EPSILON
        )
          continue;
        if (
          pointInPolygon({ x, y }, polygon) ||
          polygon.some((q, i) =>
            onSegment({ x, y }, q, polygon[(i + 1) % polygon.length]),
          )
        ) {
          free[iy * cols + ix] = 1;
          break;
        }
      }
    }
  const solid = solidWalls(polygons);
  if (solid.length)
    for (let at = 0; at < free.length; at++) {
      const point = {
        x: minX + ((at % cols) + 0.5) * cell,
        y: minY + (Math.floor(at / cols) + 0.5) * cell,
      };
      if (solid.some((polygon) => pointInPolygon(point, polygon))) free[at] = 0;
    }
  const grid = { cell, minX, minY, cols, rows, free };
  perCell.set(cell, grid);
  return grid;
}

function cellIndex(grid: PlanGrid, point: Point) {
  return (
    Math.min(grid.rows - 1, Math.max(0, Math.floor((point.y - grid.minY) / grid.cell))) *
      grid.cols +
    Math.min(grid.cols - 1, Math.max(0, Math.floor((point.x - grid.minX) / grid.cell)))
  );
}

function cellCenter(grid: PlanGrid, index: number): Point {
  const ix = index % grid.cols,
    iy = Math.floor(index / grid.cols);
  return {
    x: grid.minX + (ix + 0.5) * grid.cell,
    y: grid.minY + (iy + 0.5) * grid.cell,
  };
}

/**
 * Casella libera più vicina: i collari possono cadere sul bordo di un muro o nel
 * corpo della macchina. La ricerca si allarga di anello in anello fino a
 * `maxReachM` metri invece di arrendersi a 0.9 m: un collare appena fuori dalla
 * zona libera restava senza percorso.
 */
function nearestFreeCell(
  grid: PlanGrid,
  point: Point,
  reachable: (a: Point, b: Point) => boolean,
  maxReachM = COLLAR_REACH_M,
) {
  const start = cellIndex(grid, point);
  if (grid.free[start]) {
    const centre = cellCenter(grid, start);
    if (reachable(point, centre)) return start;
  }
  const cx = start % grid.cols,
    cy = Math.floor(start / grid.cols);
  const maxRing = Math.max(6, Math.ceil(maxReachM / grid.cell));
  let best = -1,
    bestDistance = Infinity;
  for (let ring = 1; ring <= maxRing; ring++) {
    // Gli anelli successivi non possono battere una casella già trovata.
    if (best >= 0 && ring * grid.cell > bestDistance) break;
    for (let dy = -ring; dy <= ring; dy++)
      for (let dx = -ring; dx <= ring; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const ix = cx + dx,
          iy = cy + dy;
        if (ix < 0 || iy < 0 || ix >= grid.cols || iy >= grid.rows) continue;
        const index = iy * grid.cols + ix;
        if (!grid.free[index]) continue;
        const centre = cellCenter(grid, index);
        const span = Math.hypot(centre.x - point.x, centre.y - point.y);
        if (span >= bestDistance) continue;
        // Il punto esatto deve vedere la casella: niente scorciatoie attraverso
        // il muro per raggiungere il centro più vicino.
        if (!reachable(point, centre)) continue;
        bestDistance = span;
        best = index;
      }
  }
  return best;
}

/** Coda di priorità minima su array: A* resta O(n log n) anche sulle piante grandi. */
class MinHeap {
  private items: number[] = [];
  private scores: number[] = [];
  get size() {
    return this.items.length;
  }
  push(item: number, score: number) {
    const items = this.items,
      scores = this.scores;
    let i = items.length;
    items.push(item);
    scores.push(score);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (scores[parent] <= score) break;
      items[i] = items[parent];
      scores[i] = scores[parent];
      i = parent;
    }
    items[i] = item;
    scores[i] = score;
  }
  pop(): number {
    const items = this.items,
      scores = this.scores;
    const top = items[0],
      lastItem = items.pop()!,
      lastScore = scores.pop()!;
    if (items.length) {
      let i = 0;
      const length = items.length;
      for (;;) {
        const left = i * 2 + 1,
          right = left + 1;
        let child = left;
        if (right < length && scores[right] < scores[left]) child = right;
        if (child >= length || scores[child] >= lastScore) break;
        items[i] = items[child];
        scores[i] = scores[child];
        i = child;
      }
      items[i] = lastItem;
      scores[i] = lastScore;
    }
    return top;
  }
}

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/**
 * Scorciatoia finale (line of sight). Tiene solo i vertici necessari, ma non
 * inventa mai una tratta: se nemmeno il passo immediato è valido lo segnala in
 * `broken` (indice della tratta nella polilinea grezza) invece di restituirlo.
 */
function smoothPath(
  path: Point[],
  inside: (a: Point, b: Point) => boolean,
): { points: Point[]; broken: number[] } {
  if (path.length < 2) return { points: path, broken: [] };
  const points = [path[0]];
  const broken: number[] = [];
  let index = 0;
  while (index < path.length - 1) {
    let next = path.length - 1;
    while (next > index + 1 && !inside(path[index], path[next])) next--;
    // Il passo di una sola casella non è stato validato dalla ricerca: qui è
    // l'unico punto in cui un segmento fuori dal piano può entrare nel risultato.
    if (next === index + 1 && !inside(path[index], path[next]))
      broken.push(index);
    points.push(path[next]);
    index = next;
  }
  return {
    points: points.filter(
      (point, at) =>
        at === 0 ||
        Math.hypot(point.x - points[at - 1].x, point.y - points[at - 1].y) >
          1e-6,
    ),
    broken,
  };
}

/** Chiave della tratta fra due caselle: identica nei due versi di percorrenza. */
function pairKey(a: number, b: number, size: number) {
  return a < b ? a * size + b : b * size + a;
}

export type PlanRouteOptions = {
  cell?: number;
  /** Nessun punto intermedio se il percorso non serve. */
  maxExpand?: number;
  inside?: (a: Point, b: Point) => boolean;
};

/**
 * A* a 8 direzioni sulle caselle libere. `banned` vieta le tratte fra caselle
 * che hanno già prodotto un segmento fuori dal piano.
 */
function searchCells(
  grid: PlanGrid,
  from: number,
  to: number,
  banned: Set<number> | null,
  limit: number,
): number[] | null {
  const size = grid.cols * grid.rows;
  const costs = new Float32Array(size).fill(Infinity);
  const previous = new Int32Array(size).fill(-1);
  const closed = new Uint8Array(size);
  const goal = cellCenter(grid, to);
  const heuristic = (index: number) => {
    const centre = cellCenter(grid, index);
    return Math.hypot(centre.x - goal.x, centre.y - goal.y);
  };
  const open = new MinHeap();
  costs[from] = 0;
  open.push(from, heuristic(from));
  let expanded = 0;
  while (open.size && expanded < limit) {
    const current = open.pop();
    if (closed[current]) continue;
    closed[current] = 1;
    expanded++;
    if (current === to) {
      const cells: number[] = [];
      for (let index = current; index >= 0; index = previous[index])
        cells.unshift(index);
      return cells;
    }
    const cx = current % grid.cols,
      cy = Math.floor(current / grid.cols);
    for (const [dx, dy] of NEIGHBOURS) {
      const ix = cx + dx,
        iy = cy + dy;
      if (ix < 0 || iy < 0 || ix >= grid.cols || iy >= grid.rows) continue;
      const index = iy * grid.cols + ix;
      if (!grid.free[index] || closed[index]) continue;
      // Niente taglio di angolo: la diagonale passa solo se entrambi i lati sono liberi.
      if (
        dx &&
        dy &&
        (!grid.free[cy * grid.cols + ix] || !grid.free[iy * grid.cols + cx])
      )
        continue;
      if (banned && banned.has(pairKey(current, index, size))) continue;
      const cost = costs[current] + (dx && dy ? Math.SQRT2 : 1);
      if (cost >= costs[index]) continue;
      costs[index] = cost;
      previous[index] = current;
      open.push(index, cost + heuristic(index));
    }
  }
  return null;
}

/**
 * Ripiego esatto: Dijkstra sul grafo di visibilità dei vertici dei poligoni,
 * l'algoritmo che la griglia ha sostituito per velocità. Scatta solo quando la
 * griglia non riesce a produrre un percorso valido, così la completezza non è
 * mai peggiore di prima.
 */
function exactPath(
  polygons: Point[][],
  start: Point,
  end: Point,
  inside: (a: Point, b: Point) => boolean,
): Point[] | null {
  const nodes: Point[] = [start, end];
  for (const polygon of polygons) for (const vertex of polygon) nodes.push(vertex);
  const count = nodes.length;
  const costs = new Float64Array(count).fill(Infinity);
  const previous = new Int32Array(count).fill(-1);
  const closed = new Uint8Array(count);
  const open = new MinHeap();
  costs[0] = 0;
  open.push(0, 0);
  while (open.size) {
    const current = open.pop();
    if (closed[current]) continue;
    closed[current] = 1;
    if (current === 1) {
      const path: Point[] = [];
      for (let index = current; index >= 0; index = previous[index])
        path.unshift(nodes[index]);
      return path.filter(
        (point, at) =>
          at === 0 ||
          distance(point, path[at - 1]) > 1e-6,
      );
    }
    for (let index = 0; index < count; index++) {
      if (index === current || closed[index]) continue;
      const cost = costs[current] + distance(nodes[current], nodes[index]);
      if (cost >= costs[index]) continue;
      // Il predicato è lo stesso del chiamante: vale anche qui il vincolo che
      // nessuna tratta esca dal piano.
      if (!inside(nodes[current], nodes[index])) continue;
      costs[index] = cost;
      previous[index] = current;
      open.push(index, cost);
    }
  }
  return null;
}

/**
 * Percorso più corto dentro il piano con A* a 8 direzioni e scorciatoia finale
 * (line of sight). Ogni tratta del risultato soddisfa `options.inside`: la
 * griglia campiona i centri delle caselle, quindi un passo può tagliare un varco
 * che nella griglia non esiste, e quelle tratte vanno vietate e ricercate.
 * Se la griglia non trova nulla di valido si usa il grafo di visibilità esatto,
 * così la completezza non è mai peggiore dell'algoritmo che la griglia ha
 * sostituito. Ritorna null se non esiste percorso valido.
 */
export function planPath(
  polygons: Point[][],
  start: Point,
  end: Point,
  options: PlanRouteOptions = {},
): Point[] | null {
  const inside = options.inside ?? (() => true);
  const grid = planGrid(polygons, options.cell ?? 0.15);
  const size = grid.cols * grid.rows;
  const onGrid = planOnGrid(
    grid,
    start,
    end,
    inside,
    Math.min(options.maxExpand ?? size, size),
  );
  if (onGrid) return onGrid;
  // Ultima istanza: il grafo di visibilità esatto, lo stesso che la griglia ha
  // sostituito per velocità. Scatta solo quando la griglia non trova nulla di
  // valido, così la completezza non è mai peggiore di prima.
  return exactPath(polygons, start, end, inside);
}

/**
 * A* sulla griglia con riparazione: se la polilinea contiene una tratta fuori dal
 * piano, quella tratta fra caselle viene vietata e la ricerca si ripete.
 * Ritorna null quando la griglia non riesce a produrre un percorso valido.
 */
function planOnGrid(
  grid: PlanGrid,
  start: Point,
  end: Point,
  inside: (a: Point, b: Point) => boolean,
  limit: number,
): Point[] | null {
  const from = nearestFreeCell(grid, start, inside);
  const to = nearestFreeCell(grid, end, inside);
  if (from < 0 || to < 0) return null;
  let banned: Set<number> | null = null;
  for (let attempt = 0; attempt <= MAX_REPAIRS; attempt++) {
    const cells = searchCells(grid, from, to, banned, limit);
    if (!cells) return null;
    // La polilinea grezza comprende i centri delle caselle: i due collari sono
    // collegati ai centri, così ogni tratta può essere validata.
    const raw = [start, ...cells.map((index) => cellCenter(grid, index)), end];
    if (!attempt) {
      const { points, broken } = smoothPath(raw, inside);
      if (!broken.length) return points;
      banned ??= new Set();
      for (const at of broken) {
        // `at` è la tratta grezza: in mezzo sono coppie di caselle, agli estremi
        // i collari (già validati da nearestFreeCell).
        if (at < 1 || at >= cells.length) continue;
        banCrossing(grid, banned, cells[at - 1], cells[at], inside);
      }
      continue;
    }
    // Riparazione: bastano le tratte elementari, che costano O(n) contro la
    // scorciatoia finale O(n²). Se sono valide, lo sarà anche la scorciatoia.
    const invalid: number[] = [];
    for (let at = 1; at < cells.length; at++)
      if (!inside(raw[at], raw[at + 1])) invalid.push(at);
    if (!invalid.length) return smoothPath(raw, inside).points;
    banned ??= new Set();
    for (const at of invalid)
      banCrossing(grid, banned, cells[at - 1], cells[at], inside);
  }
  return null;
}

/**
 * Vieta la tratta fuori dal piano e la banda di tratte parallele che attraversano
 * lo stesso varco. Un muro diritto produce una fila di passi falsi (i centri
 * cadono dentro i due muri, il varco fra loro non ha centri) e vietarne uno solo
 * faceva semplicemente scivolare la ricerca nella colonna accanto. Ogni tratta
 * viene verificata singolarmente, quindi non si toglie nulla di percorribile.
 */
function banCrossing(
  grid: PlanGrid,
  banned: Set<number>,
  first: number,
  second: number,
  inside: (a: Point, b: Point) => boolean,
) {
  const size = grid.cols * grid.rows;
  banned.add(pairKey(first, second, size));
  const ax = first % grid.cols,
    ay = Math.floor(first / grid.cols);
  const cellAt = (ix: number, iy: number) =>
    ix < 0 || iy < 0 || ix >= grid.cols || iy >= grid.rows
      ? -1
      : iy * grid.cols + ix;
  for (const [ux, uy] of NEIGHBOURS)
    // Si scorre di lato nella direzione in cui il passo può incontrare la stessa
    // barriera: un passo orizzontale non attraversa mai un muro orizzontale.
    for (const [tx, ty] of (
      [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const
    ).filter(([tx, ty]) => tx * uy !== 0 || ty * ux !== 0))
      // `step = 0` copre la tratta che parte dalla casella stessa: senza, la
      // diagonale opposta allo stesso angolo restava aperta.
      for (let step = 0; step <= SWEEP_LIMIT; step++) {
        const from = cellAt(ax + tx * step, ay + ty * step);
        const to = cellAt(ax + tx * step + ux, ay + ty * step + uy);
        if (from < 0 || to < 0) break;
        const key = pairKey(from, to, size);
        // Già vietata: la banda continua, si prosegue nella stessa direzione.
        if (banned.has(key)) continue;
        if (inside(cellCenter(grid, from), cellCenter(grid, to))) break;
        banned.add(key);
      }
}

export type VoidSpan = (point: Point) => [number, number];

export type ObstacleBox = {
  /** Corpo a cui appartiene l'ostacolo: serve per l'esenzione del collare. */
  deviceId?: string;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
};

export type LayeredRouteOptions = {
  polygons: Point[][];
  start: Point & { elevationM?: number };
  end: Point & { elevationM?: number };
  spanAt: VoidSpan;
  obstacles: ObstacleBox[];
  /** Tubi già tracciati: si può passare sopra o sotto, non dentro. */
  tubes?: { points: { x: number; y: number; z: number }[]; radius: number }[];
  radius: number;
  cell?: number;
  /** Corpi collegati ai due collari: lì il tubo può entrare/uscire. */
  startIds?: string[];
  endIds?: string[];
  /**
   * Sovrapprezzo per metro a una quota: serve alla corsia a terra, che deve
   * vincere solo quando il vuoto non offre un percorso pulito.
   */
  lowCost?: (elevationM: number) => number;
};

type LayeredPoint = { x: number; y: number; elevationM: number };
type ZInterval = { low: number; high: number };
type Window = { fromX: number; toX: number; fromY: number; toY: number };

const LAYER_MARGIN = 0.01;

/**
 * A* 3D sul piano: le quote candidate sono i bordi di ogni ostacolo (sopra e
 * sotto con il raggio del tubo) più i limiti del vuoto di ogni stanza. Un solo
 * livello per casella non basta: due travi a quote diverse, o un controsoffitto
 * più basso della stanza accanto, richiedono una rampa nel punto libero.
 *
 * Rispetto al vecchio ripiego a due quote:
 * - non si limita a 6 m dagli estremi (riprova sull'intero piano);
 * - cambia quota in verticale solo dove la colonna è libera, mai attraverso un
 *   corpo (era il modo in cui la rampa entrava nel plenum);
 * - scarta ogni cella il cui intervallo è già occupato da un ostacolo o tubo.
 */
export function layeredPath(
  options: LayeredRouteOptions,
): LayeredPoint[] | null {
  const grid = planGrid(options.polygons, options.cell ?? 0.15);
  const startPoint = options.start,
    endPoint = options.end;
  const startCell = nearestFreeCell(grid, startPoint, () => true);
  const endCell = nearestFreeCell(grid, endPoint, () => true);
  if (startCell < 0 || endCell < 0) return null;
  const sx = startCell % grid.cols,
    sy = Math.floor(startCell / grid.cols),
    ex = endCell % grid.cols,
    ey = Math.floor(endCell / grid.cols);
  const margin = Math.ceil(6 / grid.cell);
  const nearWindow: Window = {
    fromX: Math.max(0, Math.min(sx, ex) - margin),
    toX: Math.min(grid.cols - 1, Math.max(sx, ex) + margin),
    fromY: Math.max(0, Math.min(sy, ey) - margin),
    toY: Math.min(grid.rows - 1, Math.max(sy, ey) + margin),
  };
  const fullWindow: Window = {
    fromX: 0,
    toX: grid.cols - 1,
    fromY: 0,
    toY: grid.rows - 1,
  };
  const nearIsFull =
    nearWindow.fromX === 0 &&
    nearWindow.fromY === 0 &&
    nearWindow.toX === grid.cols - 1 &&
    nearWindow.toY === grid.rows - 1;
  return (
    searchLayered(options, grid, nearWindow, startPoint, endPoint) ??
    (nearIsFull
      ? null
      : searchLayered(options, grid, fullWindow, startPoint, endPoint))
  );
}

function searchLayered(
  options: LayeredRouteOptions,
  grid: PlanGrid,
  window: Window,
  startPoint: Point & { elevationM?: number },
  endPoint: Point & { elevationM?: number },
): LayeredPoint[] | null {
  const { radius } = options,
    size = grid.cols * grid.rows,
    cell = grid.cell,
    startZ = startPoint.elevationM ?? 0,
    endZ = endPoint.elevationM ?? 0,
    clearance = radius + LAYER_MARGIN;
  // Intervalli occupati per casella: ostacoli e tubi già tracciati.
  const intervals: ZInterval[][] = Array.from({ length: size }, () => []);
  const addInterval = (index: number, low: number, high: number) => {
    if (high > low) intervals[index].push({ low, high });
  };
  const cellsIn = (
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    visit: (index: number) => void,
  ) => {
    const fromX = Math.max(
        window.fromX,
        Math.floor((minX - grid.minX) / cell),
      ),
      toX = Math.min(window.toX, Math.floor((maxX - grid.minX) / cell)),
      fromY = Math.max(
        window.fromY,
        Math.floor((minY - grid.minY) / cell),
      ),
      toY = Math.min(window.toY, Math.floor((maxY - grid.minY) / cell));
    for (let iy = fromY; iy <= toY; iy++)
      for (let ix = fromX; ix <= toX; ix++) {
        const index = iy * grid.cols + ix;
        if (grid.free[index]) visit(index);
      }
  };
  const collarReach = Math.max(0.25, radius * 2);
  for (const obstacle of options.obstacles) {
    const atStart =
        !!obstacle.deviceId && (options.startIds ?? []).includes(obstacle.deviceId),
      atEnd =
        !!obstacle.deviceId && (options.endIds ?? []).includes(obstacle.deviceId);
    if (!atStart && !atEnd) {
      cellsIn(
        obstacle.minX - clearance,
        obstacle.minY - clearance,
        obstacle.maxX + clearance,
        obstacle.maxY + clearance,
        (index) =>
          addInterval(
            index,
            obstacle.minZ - clearance,
            obstacle.maxZ + clearance,
          ),
      );
      continue;
    }
    const visit = (index: number) => {
      const centre = cellCenter(grid, index),
        nearStart =
          atStart &&
          Math.hypot(centre.x - startPoint.x, centre.y - startPoint.y) <=
            collarReach,
        nearEnd =
          atEnd &&
          Math.hypot(centre.x - endPoint.x, centre.y - endPoint.y) <=
            collarReach;
      if (nearStart || nearEnd) return;
      addInterval(index, obstacle.minZ - clearance, obstacle.maxZ + clearance);
    };
    cellsIn(
      obstacle.minX - clearance,
      obstacle.minY - clearance,
      obstacle.maxX + clearance,
      obstacle.maxY + clearance,
      visit,
    );
  }
  // La banda vietata è più larga della collisione vera (somma dei raggi meno i
  // 5 mm di schiacciamento): con la tolleranza opposta l'A* dichiarava libera
  // una corsia a 0,188 m che il controllo finale poi scartava, e restava solo
  // il giro largo. 2 cm di margine lasciano passare la corsia a 0,2 m.
  const tubeReach = (tubeRadius: number) =>
    Math.max(1e-4, tubeRadius + radius + 0.02);
  for (const tube of options.tubes ?? [])
    for (const point of tube.points) {
      const reach = tubeReach(tube.radius);
      cellsIn(
        point.x - reach,
        point.z - reach,
        point.x + reach,
        point.z + reach,
        (index) => addInterval(index, point.y - reach, point.y + reach),
      );
    }
  for (const list of intervals)
    if (list.length > 1) {
      list.sort((a, b) => a.low - b.low);
      let write = 1;
      for (let read = 1; read < list.length; read++) {
        const current = list[read],
          previous = list[write - 1];
        if (current.low <= previous.high + 1e-9)
          previous.high = Math.max(previous.high, current.high);
        else list[write++] = current;
      }
      list.length = write;
    }
  // Quote del vuoto per ogni casella della finestra.
  const lows = new Float32Array(size).fill(Infinity),
    highs = new Float32Array(size).fill(-Infinity);
  for (let iy = window.fromY; iy <= window.toY; iy++)
    for (let ix = window.fromX; ix <= window.toX; ix++) {
      const index = iy * grid.cols + ix;
      if (!grid.free[index]) continue;
      const [low, high] = options.spanAt(cellCenter(grid, index));
      if (!(high > low + 1e-3)) continue;
      lows[index] = low;
      highs[index] = high;
    }
  // Livelli candidati: limiti del vuoto, bordi degli ostacoli, estremi.
  const candidates: number[] = [startZ, endZ];
  for (let iy = window.fromY; iy <= window.toY; iy++)
    for (let ix = window.fromX; ix <= window.toX; ix++) {
      const index = iy * grid.cols + ix;
      if (lows[index] !== Infinity) {
        candidates.push(lows[index], highs[index]);
      }
    }
  for (const obstacle of options.obstacles) {
    candidates.push(obstacle.minZ - clearance, obstacle.maxZ + clearance);
  }
  for (const tube of options.tubes ?? [])
    for (const point of tube.points) {
      const reach = tubeReach(tube.radius);
      candidates.push(point.y - reach, point.y + reach);
    }
  const pinned = new Set<number>([startZ, endZ]);
  for (const obstacle of options.obstacles) {
    pinned.add(obstacle.minZ - clearance);
    pinned.add(obstacle.maxZ + clearance);
  }
  for (const tube of options.tubes ?? [])
    for (const point of tube.points) {
      const reach = tubeReach(tube.radius);
      pinned.add(point.y - reach);
      pinned.add(point.y + reach);
    }
  // Le quote in `levels` sono copie esatte dei candidati, quindi il confronto
  // per chiave arrotondata non perde i bordi per errori di virgola mobile.
  // La dedup a 1 cm vale anche per le quote fisse: i punti campionati di un
  // tubo quasi orizzontale genererebbero migliaia di valori «pinned» quasi
  // coincidenti, e lo spazio di ricerca esploderebbe. La quota sopravvissuta a
  // meno di 1 cm dal bordo è già alla distanza di sicurezza (i margini del
  // router sono di 2 cm), quindi la protezione serve solo nella decimazione.
  const pinnedKeys = new Set(
    [...pinned].map((value) => Math.round(value * 1000)),
  );
  const isPinned = (z: number) => pinnedKeys.has(Math.round(z * 1000));
  candidates.sort((a, b) => a - b);
  const levels: number[] = [];
  for (const value of candidates)
    if (
      Number.isFinite(value) &&
      (!levels.length || value - levels.at(-1)! > 0.01)
    )
      levels.push(value);
  // Un tetto al numero di quote tiene la ricerca sotto controllo anche su
  // piante con decine di ostacoli; si toglie prima il livello superfluo col
  // varco più piccolo, così la copertura delle quote resta densa dove serve.
  while (levels.length > 48) {
    let at = -1,
      gap = Infinity;
    for (let i = 0; i < levels.length; i++) {
      if (isPinned(levels[i])) continue;
      const nearby = Math.min(
        i > 0 ? levels[i] - levels[i - 1] : Infinity,
        i < levels.length - 1 ? levels[i + 1] - levels[i] : Infinity,
      );
      if (nearby < gap) {
        gap = nearby;
        at = i;
      }
    }
    // Tutte fisse: si tiene la lista così com'è, il tetto diventa indicativo.
    if (at < 0) break;
    levels.splice(at, 1);
  }
  const levelCount = levels.length,
    slotCount = size * levelCount,
    valid = new Uint8Array(slotCount);
  for (let index = 0; index < size; index++) {
    if (lows[index] === Infinity) continue;
    if (!grid.free[index]) continue;
    const list = intervals[index];
    let at = 0;
    for (let level = 0; level < levelCount; level++) {
      const z = levels[level];
      if (z < lows[index] - 1e-6 || z > highs[index] + 1e-6) continue;
      while (at < list.length && list[at].high <= z) at++;
      // Il livello esattamente al bordo dell'intervallo è già alla distanza di
      // sicurezza: era `${low} <= z`, e la quota candidata `minZ - clearance`
      // coincide con `low`, quindi passare sotto il plenum era impossibile.
      if (at < list.length && list[at].low < z - 1e-9) continue;
      valid[index * levelCount + level] = 1;
    }
  }
  const cellHasLevel = (index: number) => {
    for (let level = 0; level < levelCount; level++)
      if (valid[index * levelCount + level]) return true;
    return false;
  };

  const inWindow = (index: number) => {
    const ix = index % grid.cols,
      iy = Math.floor(index / grid.cols);
    return (
      ix >= window.fromX &&
      iy >= window.fromY &&
      ix <= window.toX &&
      iy <= window.toY
    );
  };
  const nearest = (point: Point) => {
    const exact = cellIndex(grid, point);
    if (inWindow(exact) && grid.free[exact] && cellHasLevel(exact))
      return exact;
    const cx = Math.floor((point.x - grid.minX) / cell),
      cy = Math.floor((point.y - grid.minY) / cell),
      maxRing = Math.max(6, Math.ceil(3 / cell));
    let fallback = -1;
    for (let ring = 0; ring <= maxRing; ring++)
      for (let dy = -ring; dy <= ring; dy++)
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const ix = cx + dx,
            iy = cy + dy;
          if (
            ix < window.fromX ||
            iy < window.fromY ||
            ix > window.toX ||
            iy > window.toY
          )
            continue;
          const index = iy * grid.cols + ix;
          if (!grid.free[index]) continue;
          if (cellHasLevel(index)) return index;
          if (fallback < 0) fallback = index;
        }
    return fallback;
  };
  const from = nearest(startPoint),
    to = nearest(endPoint);
  if (from < 0 || to < 0) return null;
  // Il collare può cadere dentro il corpo del plenum: lì la casella è esente,
  // altrimenti il percorso non avrebbe nemmeno un livello da cui partire.
  const forceLevel = (index: number, desired: number) => {
    if (cellHasLevel(index) || lows[index] === Infinity) return;
    let best = -1,
      bestDistance = Infinity;
    for (let level = 0; level < levelCount; level++) {
      const z = levels[level];
      if (z < lows[index] - 1e-6 || z > highs[index] + 1e-6) continue;
      const distance = Math.abs(z - desired);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = level;
      }
    }
    if (best >= 0) valid[index * levelCount + best] = 1;
  };
  forceLevel(from, startZ);
  forceLevel(to, endZ);
  if (!cellHasLevel(from) || !cellHasLevel(to)) return null;
  const verticalFree = (index: number, a: number, b: number) => {
    const low = Math.min(a, b),
      high = Math.max(a, b);
    for (const interval of intervals[index])
      if (interval.low <= high && interval.high >= low) return false;
    return true;
  };
  const goal = cellCenter(grid, to);
  const costs = new Float64Array(slotCount).fill(Infinity);
  const previous = new Int32Array(slotCount).fill(-1);
  const closed = new Uint8Array(slotCount);
  const open = new MinHeap();
  const heuristic = (slot: number) => {
    const index = Math.floor(slot / levelCount),
      centre = cellCenter(grid, index);
    return (
      Math.hypot(centre.x - goal.x, centre.y - goal.y) +
      2 * Math.abs(levels[slot % levelCount] - endZ)
    );
  };
  const closestLevel = (index: number, desired: number) => {
    let best = -1,
      bestDistance = Infinity;
    for (let level = 0; level < levelCount; level++) {
      const slot = index * levelCount + level;
      if (!valid[slot]) continue;
      const distance = Math.abs(levels[level] - desired);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = slot;
      }
    }
    return best;
  };
  const startSlot = closestLevel(from, startZ),
    endSlot = closestLevel(to, endZ);
  if (startSlot < 0 || endSlot < 0) return null;
  costs[startSlot] = 0;
  open.push(startSlot, heuristic(startSlot));
  let expanded = 0;
  const limit = Math.min(slotCount, 2_000_000);
  while (open.size && expanded < limit) {
    const current = open.pop();
    if (closed[current]) continue;
    closed[current] = 1;
    expanded++;
    const index = Math.floor(current / levelCount),
      level = current % levelCount;
    if (current === endSlot) {
      const points: LayeredPoint[] = [];
      for (let slot = current; slot >= 0; slot = previous[slot]) {
        const at = Math.floor(slot / levelCount),
          centre = cellCenter(grid, at);
        points.unshift({
          x: centre.x,
          y: centre.y,
          elevationM: levels[slot % levelCount],
        });
      }
      return simplify3d(points, startPoint, endPoint, (a, b) => {
        const steps = Math.max(
          1,
          Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (cell * 0.5)),
        );
        for (let i = 0; i <= steps; i++) {
          const t = i / steps,
            x = a.x + (b.x - a.x) * t,
            y = a.y + (b.y - a.y) * t,
            z = a.elevationM + (b.elevationM - a.elevationM) * t,
            at = cellIndex(grid, { x, y });
          if (!grid.free[at]) return false;
          if (z < lows[at] - 1e-6 || z > highs[at] + 1e-6) return false;
          for (const interval of intervals[at])
            // Stesso confine dei livelli: sul bordo si è già alla distanza di
            // sicurezza, quindi non è una collisione.
            if (z > interval.low + 1e-9 && z < interval.high - 1e-9)
              return false;
        }
        return true;
      });
    }
    const cx = index % grid.cols,
      cy = Math.floor(index / grid.cols),
      z = levels[level];
    for (const [dx, dy] of NEIGHBOURS) {
      const ix = cx + dx,
        iy = cy + dy;
      if (ix < 0 || iy < 0 || ix >= grid.cols || iy >= grid.rows) continue;
      const next = iy * grid.cols + ix;
      if (!grid.free[next]) continue;
      if (
        dx &&
        dy &&
        (!grid.free[cy * grid.cols + ix] || !grid.free[iy * grid.cols + cx])
      )
        continue;
      const slot = next * levelCount + level;
      if (!valid[slot] || closed[slot]) continue;
      const centre = cellCenter(grid, next),
        currentCentre = cellCenter(grid, index),
        // Il sovrapprezzo va sul livello di partenza della tratta: il costo
        // resta un limite inferiore per l'euristica (che non lo include).
        cost =
          costs[current] +
          Math.hypot(centre.x - currentCentre.x, centre.y - currentCentre.y) *
            (1 + (options.lowCost?.(z) ?? 0));
      if (cost >= costs[slot]) continue;
      costs[slot] = cost;
      previous[slot] = current;
      open.push(slot, cost + heuristic(slot));
    }
    // Cambio di quota nella stessa casella: la colonna verticale deve essere
    // libera da ostacoli e tubi. È qui che il vecchio A* tagliava i plenum.
    for (const step of [-1, 1]) {
      const nextLevel = level + step;
      if (nextLevel < 0 || nextLevel >= levelCount) continue;
      const slot = index * levelCount + nextLevel;
      if (!valid[slot] || closed[slot]) continue;
      if (!verticalFree(index, z, levels[nextLevel])) continue;
      const cost =
        costs[current] + 1.5 * Math.abs(levels[nextLevel] - z) + 0.05;
      if (cost >= costs[slot]) continue;
      costs[slot] = cost;
      previous[slot] = current;
      open.push(slot, cost + heuristic(slot));
    }
  }
  return null;
}

function simplify3d(
  points: LayeredPoint[],
  start: Point & { elevationM?: number },
  end: Point & { elevationM?: number },
  free: (a: LayeredPoint, b: LayeredPoint) => boolean,
) {
  const all: LayeredPoint[] = [
    {
      ...start,
      elevationM: start.elevationM ?? points[0]?.elevationM ?? 0,
    },
    ...points,
    { ...end, elevationM: end.elevationM ?? points.at(-1)?.elevationM ?? 0 },
  ];
  // Se la rampa dal collare al primo punto libero attraversa il corpo, si
  // riparte in verticale dalla quota del primo punto (l'eccezione del collare
  // vale solo per il primissimo tratto).
  if (all.length > 2 && !free(all[0], all[1]))
    all[0].elevationM = points[0]?.elevationM ?? all[0].elevationM;
  if (all.length > 2 && !free(all.at(-2)!, all.at(-1)!))
    all[all.length - 1].elevationM =
      points.at(-1)?.elevationM ?? all[all.length - 1].elevationM;
  // Scorciatoia 3D: tiene i vertici necessari ma non inventa mai una tratta
  // che attraversi un ostacolo o esca dal vuoto.
  const result = [all[0]];
  let index = 0;
  while (index < all.length - 1) {
    let next = all.length - 1;
    while (next > index + 1 && !free(all[index], all[next])) next--;
    result.push(all[next]);
    index = next;
  }
  // Raccordo a 45°: una piega secca di 90° non entra nel raggio minimo del
  // flessibile quando i due tratti sono corti. Due punti a distanza `bevel`
  // trasformano la piega in due raccordi morbidi; la corda viene verificata.
  const beveled: LayeredPoint[] = [];
  for (let i = 0; i < result.length; i++) {
    const point = result[i];
    if (i === 0 || i === result.length - 1) {
      beveled.push(point);
      continue;
    }
    const before = result[i - 1],
      after = result[i + 1],
      a = {
        x: before.x - point.x,
        y: before.y - point.y,
        z: before.elevationM - point.elevationM,
      },
      b = {
        x: after.x - point.x,
        y: after.y - point.y,
        z: after.elevationM - point.elevationM,
      },
      lengthA = Math.hypot(a.x, a.y, a.z),
      lengthB = Math.hypot(b.x, b.y, b.z);
    if (lengthA < 1e-6 || lengthB < 1e-6) continue;
    const cosine = Math.max(
      -1,
      Math.min(
        1,
        (a.x * b.x + a.y * b.y + a.z * b.z) / (lengthA * lengthB),
      ),
    );
    const angle = Math.acos(cosine);
    if (angle < 0.5) {
      beveled.push(point);
      continue;
    }
    const bevel = Math.min(0.18, lengthA * 0.4, lengthB * 0.4);
    if (bevel < 0.06) {
      beveled.push(point);
      continue;
    }
    const first: LayeredPoint = {
        x: point.x + (a.x / lengthA) * bevel,
        y: point.y + (a.y / lengthA) * bevel,
        elevationM: point.elevationM + (a.z / lengthA) * bevel,
      },
      second: LayeredPoint = {
        x: point.x + (b.x / lengthB) * bevel,
        y: point.y + (b.y / lengthB) * bevel,
        elevationM: point.elevationM + (b.z / lengthB) * bevel,
      };
    if (!free(first, second)) {
      beveled.push(point);
      continue;
    }
    beveled.push(first, second);
  }
  return beveled.filter(
    (point, i, list) =>
      i === 0 ||
      Math.hypot(point.x - list[i - 1].x, point.y - list[i - 1].y) > 1e-6 ||
      Math.abs(point.elevationM - list[i - 1].elevationM) > 1e-6,
  );
}
