import type { Point } from "@/schemas/project";
import { distance, onSegment, pointInPolygon } from "./primitives";
import { floorBounds } from "./indoor-route";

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
  /** Pendenza massima dei raccordi fra le due quote. */
  maxSlope?: number;
};

/**
 * A* sulle due quote libere del vuoto (bassa e alta): trova giri che finora non
 * esistevano, salendo sopra una trave o scendendo sotto un ostacolo invece di
 * incrociarlo. Ritorna il percorso con la quota di ogni punto.
 */
export function layeredPath(
  options: LayeredRouteOptions,
): { x: number; y: number; elevationM: number }[] | null {
  const grid = planGrid(options.polygons, options.cell ?? 0.15);
  const lineFree = (a: Point, b: Point) => {
    const steps = Math.max(
      1,
      Math.ceil(
        Math.hypot(b.x - a.x, b.y - a.y) / (grid.cell * 0.5),
      ),
    );
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const ix = Math.floor((point.x - grid.minX) / grid.cell),
        iy = Math.floor((point.y - grid.minY) / grid.cell);
      if (ix < 0 || iy < 0 || ix >= grid.cols || iy >= grid.rows) return false;
      if (!grid.free[iy * grid.cols + ix]) return false;
    }
    return true;
  };
  const start = nearestFreeCell(grid, options.start, lineFree);
  const end = nearestFreeCell(grid, options.end, lineFree);
  if (start < 0 || end < 0) return null;
  const { radius } = options;
  const levels = 2;
  const size = grid.cols * grid.rows;
  const blocked = new Uint8Array(size * levels);
  const valid = new Uint8Array(size * levels);
  const elevations = new Float32Array(size * levels);
  const levelAt = (index: number, level: number) => index * levels + level;
  let maxGap = 0;
  // Finestra attorno ai due collari: il ripiego in quota non deve percorrere
  // l'intero piano (spanAt costa un punto-in-poligono per casella).
  // shortcut: il giro in quota resta entro 6 m dagli estremi; oltre, valgono i
  // percorsi in pianta.
  const marginCells = Math.ceil(6 / grid.cell);
  const startCell = { x: start % grid.cols, y: Math.floor(start / grid.cols) };
  const endCell = { x: end % grid.cols, y: Math.floor(end / grid.cols) };
  const fromX = Math.max(0, Math.min(startCell.x, endCell.x) - marginCells),
    toX = Math.min(
      grid.cols - 1,
      Math.max(startCell.x, endCell.x) + marginCells,
    ),
    fromY = Math.max(0, Math.min(startCell.y, endCell.y) - marginCells),
    toY = Math.min(
      grid.rows - 1,
      Math.max(startCell.y, endCell.y) + marginCells,
    );
  for (let iy = fromY; iy <= toY; iy++)
    for (let ix = fromX; ix <= toX; ix++) {
      const index = iy * grid.cols + ix;
      if (!grid.free[index]) continue;
      const [low, high] = options.spanAt(cellCenter(grid, index));
      if (!(high > low + 1e-3)) continue;
      elevations[levelAt(index, 0)] = low;
      elevations[levelAt(index, 1)] = high;
      valid[levelAt(index, 0)] = 1;
      valid[levelAt(index, 1)] = 1;
      maxGap = Math.max(maxGap, high - low);
    }
  // I collari stanno dentro il corpo del plenum: lì l'ostacolo non conta.
  const nearEnd = (index: number) => {
    const centre = cellCenter(grid, index);
    return [options.start, options.end].some(
      (point) =>
        Math.hypot(centre.x - point.x, centre.y - point.y) <
        Math.max(0.45, radius * 3),
    );
  };
  for (const obstacle of options.obstacles) {
    const minX = obstacle.minX - radius,
      maxX = obstacle.maxX + radius,
      minY = obstacle.minY - radius,
      maxY = obstacle.maxY + radius,
      minZ = obstacle.minZ - radius,
      maxZ = obstacle.maxZ + radius;
    const fromX = Math.max(0, Math.floor((minX - grid.minX) / grid.cell)),
      toX = Math.min(
        grid.cols - 1,
        Math.floor((maxX - grid.minX) / grid.cell),
      ),
      fromY = Math.max(0, Math.floor((minY - grid.minY) / grid.cell)),
      toY = Math.min(grid.rows - 1, Math.floor((maxY - grid.minY) / grid.cell));
    for (let iy = fromY; iy <= toY; iy++)
      for (let ix = fromX; ix <= toX; ix++) {
        const index = iy * grid.cols + ix;
        if (!grid.free[index] || nearEnd(index)) continue;
        for (let level = 0; level < levels; level++) {
          const slot = levelAt(index, level);
          if (!valid[slot]) continue;
          if (elevations[slot] >= minZ && elevations[slot] <= maxZ)
            blocked[slot] = 1;
        }
      }
  }
  // Tubi già tracciati: la quota vicina al loro asse è occupata, l'altra resta
  // libera. È così che il nuovo flessibile passa sopra o sotto un altro tubo.
  for (const tube of options.tubes ?? []) {
    for (const point of tube.points) {
      const cx = Math.floor((point.x - grid.minX) / grid.cell),
        cy = Math.floor((point.z - grid.minY) / grid.cell);
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          const ix = cx + dx,
            iy = cy + dy;
          if (ix < 0 || iy < 0 || ix >= grid.cols || iy >= grid.rows) continue;
          const index = iy * grid.cols + ix;
          if (!grid.free[index] || nearEnd(index)) continue;
          for (let level = 0; level < levels; level++) {
            const slot = levelAt(index, level);
            if (!valid[slot]) continue;
            if (Math.abs(elevations[slot] - point.y) < tube.radius + radius)
              blocked[slot] = 1;
          }
        }
    }
  }
  // Quota di partenza e di arrivo: la più vicina al collare fra quelle libere.
  const choose = (cell: number, elevation: number) => {
    let best = -1,
      bestDistance = Infinity;
    for (let level = 0; level < levels; level++) {
      const slot = levelAt(cell, level);
      if (!valid[slot] || blocked[slot]) continue;
      const distance = Math.abs(elevations[slot] - elevation);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = slot;
      }
    }
    return best;
  };
  const startSlot = choose(start, options.start.elevationM ?? 0),
    endSlot = choose(end, options.end.elevationM ?? 0);
  if (startSlot < 0 || endSlot < 0) return null;
  const costs = new Float32Array(size * levels).fill(Infinity);
  const previous = new Int32Array(size * levels).fill(-1);
  const closed = new Uint8Array(size * levels);
  const goal = cellCenter(grid, end);
  const open = new MinHeap();
  costs[startSlot] = 0;
  open.push(startSlot, 0);
  const maxSlope = options.maxSlope ?? 0.6;
  // Salto massimo fra le due quote: la rampa deve stare nella pendenza ammessa.
  const maxLevelRing = Math.min(
    10,
    Math.max(1, Math.ceil(maxGap / (maxSlope * grid.cell))),
  );
  const lineFreeGrid = (ax: number, ay: number, bx: number, by: number) => {
    const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
    for (let i = 1; i <= steps; i++) {
      const ix = Math.round(ax + ((bx - ax) * i) / steps),
        iy = Math.round(ay + ((by - ay) * i) / steps);
      if (!grid.free[iy * grid.cols + ix]) return false;
    }
    return true;
  };
  const candidates: number[] = [];
  while (open.size) {
    const current = open.pop();
    if (closed[current]) continue;
    closed[current] = 1;
    if (current === endSlot) {
      const points: { x: number; y: number; elevationM: number }[] = [];
      for (let slot = current; slot >= 0; slot = previous[slot]) {
        const index = Math.floor(slot / levels),
          level = slot % levels,
          centre = cellCenter(grid, index);
        points.unshift({
          x: centre.x,
          y: centre.y,
          elevationM: elevations[slot],
        });
      }
      return simplify3d(points, options.start, options.end);
    }
    const level = current % levels,
      index = Math.floor(current / levels);
    const cx = index % grid.cols,
      cy = Math.floor(index / grid.cols);
    const z = elevations[current];
    candidates.length = 0;
    for (let cells = 1; cells <= maxLevelRing; cells++)
      for (let dy = -cells; dy <= cells; dy++)
        for (let dx = -cells; dx <= cells; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== cells) continue;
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
          for (let nextLevel = 0; nextLevel < levels; nextLevel++) {
            const slot = levelAt(next, nextLevel);
            if (closed[slot] || blocked[slot] || !valid[slot]) continue;
            if (nextLevel === level) {
              // Stessa quota: un passo di griglia.
              if (cells > 1) continue;
            } else {
              // Cambio quota: solo con una rampa abbastanza lunga e libera.
              const rise = Math.abs(elevations[slot] - z);
              if (rise / (cells * grid.cell) > maxSlope) continue;
              if (!lineFreeGrid(cx, cy, ix, iy)) continue;
            }
            candidates.push(slot);
          }
        }
    for (const slot of candidates) {
      const nextIndex = Math.floor(slot / levels),
        centre = cellCenter(grid, nextIndex),
        currentCentre = cellCenter(grid, index);
      const run = Math.hypot(centre.x - currentCentre.x, centre.y - currentCentre.y);
      const cost =
        costs[current] + run + 2 * Math.abs(elevations[slot] - z);
      if (cost >= costs[slot]) continue;
      costs[slot] = cost;
      previous[slot] = current;
      open.push(slot, cost + Math.hypot(centre.x - goal.x, centre.y - goal.y));
    }
  }
  return null;
}

function simplify3d(
  points: { x: number; y: number; elevationM: number }[],
  start: Point,
  end: Point,
) {
  const all = [
    { ...start, elevationM: points[0]?.elevationM ?? 0 },
    ...points,
    { ...end, elevationM: points.at(-1)?.elevationM ?? 0 },
  ];
  const result = [all[0]];
  for (let i = 1; i < all.length - 1; i++) {
    const a = result.at(-1)!,
      b = all[i],
      c = all[i + 1];
    const cross =
      (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const sameRise =
      Math.abs(
        (b.elevationM - a.elevationM) / Math.max(1e-9, Math.hypot(b.x - a.x, b.y - a.y)) -
          (c.elevationM - b.elevationM) / Math.max(1e-9, Math.hypot(c.x - b.x, c.y - b.y)),
      ) < 0.05;
    if (Math.abs(cross) > 1e-6 || !sameRise) result.push(b);
  }
  result.push(all.at(-1)!);
  return result.filter(
    (point, i, list) =>
      i === 0 ||
      Math.hypot(point.x - list[i - 1].x, point.y - list[i - 1].y) > 1e-6 ||
      Math.abs(point.elevationM - list[i - 1].elevationM) > 1e-6,
  );
}
