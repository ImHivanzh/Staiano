import type { Point } from "@/schemas/project";
import type { PlanAnalysis, WallCandidate } from "./plan-analysis";
import { addWallOpenings } from "./wall-openings";
import { bridgeGaps } from "./wall-gaps";
import { distance, lineIntersection, projection } from "./primitives";

/**
 * Muri come superfici, non come linee: un muro in pianta è una fascia di tono
 * uniforme (pieno nero, retino grigio o colorato, oppure bianco fra due facce)
 * stretta e lunga. Asse e spessore si ricavano dai due bordi opposti della
 * fascia, quindi arredi al tratto, quote, retini e griglie non entrano.
 * shortcut: solo pareti rette; muri tratteggiati senza campitura restano al
 * riconoscitore a linee.
 */
export function detectWallRegions(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  options: {
    referenceSize?: number;
    metersPerUnit?: number;
    /** 1 dove la rete dei muri vede muratura. */
    wallMask?: Uint8Array;
    onCandidate?: Parameters<typeof addWallOpenings>[5];
  } = {},
): { walls: WallCandidate[]; openings: PlanAnalysis["openings"] } {
  const reference = options.referenceSize ?? Math.min(width, height);
  const scale =
    options.metersPerUnit && options.metersPerUnit > 0
      ? options.metersPerUnit
      : undefined;
  const limits = {
    min: scale ? Math.max(3, 0.05 / scale) : Math.max(4, reference * 0.003),
    // Con la rete il lato lungo conta: una pianta stretta e alta ha muri spessi.
    max: scale
      ? 0.75 / scale
      : Math.max(
          24,
          reference * 0.07,
          options.wallMask ? Math.max(width, height) * 0.045 : 0,
        ),
    extent: reference * 0.12,
  };
  const size = width * height;
  const luminance = new Uint8Array(size);
  const counts = new Map<number, number[]>();
  for (let i = 0; i < size; i++) {
    const alpha = pixels[i * 4 + 3] / 255;
    const [r, g, b] = [0, 1, 2].map(
      (c) => 255 + (pixels[i * 4 + c] - 255) * alpha,
    );
    const light = Math.round(r * 0.2126 + g * 0.7152 + b * 0.0722);
    luminance[i] = light;
    if (light < 100 || light > 244) continue;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const sum = counts.get(key);
    if (sum) {
      sum[0]++;
      sum[1] += r;
      sum[2] += g;
      sum[3] += b;
    } else counts.set(key, [1, r, g, b]);
  }
  const tones: number[][] = [];
  for (const [n, r, g, b] of [...counts.values()].sort((a, b) => b[0] - a[0])) {
    if (n < size * 0.002 || tones.length >= 6) break;
    const tone = [r / n, g / n, b / n];
    if (tones.every((t) => t.some((v, c) => Math.abs(v - tone[c]) > 14)))
      tones.push(tone);
  }
  const masks: (() => Uint8Array)[] = tones.map((tone) => () => {
    const mask = new Uint8Array(size);
    for (let i = 0; i < size; i++)
      mask[i] =
        Math.abs(pixels[i * 4] - tone[0]) <= 20 &&
        Math.abs(pixels[i * 4 + 1] - tone[1]) <= 20 &&
        Math.abs(pixels[i * 4 + 2] - tone[2]) <= 20
          ? 1
          : 0;
    return majority(mask, width, height);
  });
  masks.push(() => {
    // Pieno scuro: l'apertura morfologica toglie il disegno al tratto.
    const dark = new Uint8Array(size);
    for (let i = 0; i < size; i++) dark[i] = luminance[i] < 100 ? 1 : 0;
    const erode = Math.max(1, Math.round(limits.min / 3));
    return morph(
      morph(dark, width, height, erode, false),
      width,
      height,
      erode,
      true,
    );
  });
  masks.push(() => {
    // Retino: tratti fitti. La chiusura li salda, l'apertura toglie le linee isolate.
    const ink = new Uint8Array(size);
    // Impianti e controsoffitti colorati non sono muratura.
    for (let i = 0; i < size; i++) {
      const [r, g, b] = pixels.subarray(i * 4, i * 4 + 3);
      ink[i] =
        luminance[i] < 180 && Math.max(r, g, b) - Math.min(r, g, b) < 70
          ? 1
          : 0;
    }
    const gap = Math.max(3, Math.round(reference * 0.004));
    const closed = morph(
      morph(ink, width, height, gap, true),
      width,
      height,
      gap,
      false,
    );
    const erode = Math.max(2, Math.round(limits.min / 2));
    return morph(
      morph(closed, width, height, erode, false),
      width,
      height,
      erode,
      true,
    );
  });
  // La cornice del foglio non è un muro.
  const border = Math.min(width, height) * 0.025;
  const framed = (w: Strip) =>
    [
      (p: Point) => p.x < border,
      (p: Point) => p.y < border,
      (p: Point) => p.x > width - border,
      (p: Point) => p.y > height - border,
    ].some((near) => near(w.start) && near(w.end));
  // Nelle piante ritagliate stretto il perimetro sta sul bordo: resta se un
  // muro interno vi si innesta, anche tramite altri tratti del perimetro; la
  // cornice invece è isolata.
  const unframe = (strips: Strip[]) => {
    const kept = new Set(strips.filter((w) => !framed(w)));
    const touches = (w: Strip, o: Strip) =>
      [o.start, o.end].some(
        (p) =>
          distance(p, projection(p, w.start, w.end)) <=
          Math.max(w.thickness, o.thickness) * 1.2 + 2,
      );
    for (let grew = true; grew; ) {
      grew = false;
      for (const w of strips)
        if (!kept.has(w) && [...kept].some((o) => touches(w, o) || touches(o, w))) {
          kept.add(w);
          grew = true;
        }
    }
    return strips.filter((w) => kept.has(w));
  };
  const vectorize = (mask: Uint8Array) =>
    unframe(stripWalls(mask, width, height, limits));
  // Un tono si giudica dalle reti grandi; i tronconi fra due finestre si
  // recuperano solo per i toni già riconosciuti come muratura.
  const total = (walls: Strip[]) =>
    walls.reduce((sum, w) => sum + (w.anchored ? w.length : 0), 0);
  const found = masks
    .map((mask) => vectorize(mask()))
    .sort((a, b) => total(b) - total(a));
  // Più campiture (perimetrali e tramezzi) convivono nella stessa tavola.
  const filled = found
    .filter((walls) => total(walls) >= total(found[0] ?? []) * 0.2)
    .flat();
  // Doppia linea senza campitura: la fascia bianca fra le due facce. Vince il
  // ramo con la rete muraria connessa più estesa: gli arredi non fanno rete.
  const white = (above: number) => {
    const mask = new Uint8Array(size);
    for (let i = 0; i < size; i++) mask[i] = luminance[i] > above ? 1 : 0;
    return vectorize(mask);
  };
  // Le fughe delle piastrelle sono chiare: se i soli tratti scuri danno già
  // una rete paragonabile, le linee tenui non devono fare da facce.
  const loose = white(232),
    strict = white(140);
  const bare = network(strict) >= network(loose) * 0.35 ? strict : loose;
  const solid = network(filled) >= network(bare) * 0.45;
  // Campitura e doppia linea di peso paragonabile convivono: valgono entrambe.
  const inFill = network(filled),
    inLines = network(bare);
  const strips =
    Math.min(inFill, inLines) >= Math.max(inFill, inLines) * 0.7
      ? [...filled, ...bare]
      : solid
        ? filled
        : bare;
  // Con la rete dei muri le fasce vengono solo da lei: sulle piante vere misura
  // meglio di toni e campiture, da soli o insieme.
  let chosen = strips;
  if (options.wallMask) {
    const raw = stripWalls(options.wallMask, width, height, limits);
    chosen = unframe([
      ...raw,
      ...residualStrips(options.wallMask, raw, width, height, limits),
    ]);
  }
  // Porte e finestre spezzano la rete di un edificio grande: conta l'insieme
  // dei gruppi consistenti, non il solo maggiore.
  const built = networks(chosen)
    .filter((group) => group.total >= reference * 0.1)
    .reduce((sum, group) => sum + group.total, 0);
  if (built < reference * 1.2) return { walls: [], openings: [] };
  const walls: WallCandidate[] = joinCorners(
    (solid ? mergeLayers(dedupe(chosen)) : dedupe(chosen)).map(straighten),
  ).map((strip, index) => ({
    id: `region-${index}`,
    layer: "Muri riconosciuti",
    kind: "raster-wall-region",
    start: strip.start,
    end: strip.end,
    thicknessUnits: strip.thickness,
    confidence: 0.92,
    reason:
      "Fascia muraria con due facce opposte: asse e spessore misurati nell’immagine.",
  }));
  const opened = addWallOpenings(
    walls,
    pixels,
    width,
    height,
    scale,
    options.onCandidate,
  );
  // I serramenti d'angolo allungano i muri: gli incroci vanno ricuciti.
  joinWalls(opened.walls);
  const kept = networks(opened.walls.map(asStrip))
    .flatMap((group, _, all) =>
      group.total >= all[0].total * (options.wallMask ? 0.02 : 0.25)
        ? group.members
        : [],
    )
    .map((i) => opened.walls[i]);
  closeJunctions(kept);
  // Solo con la rete: le sue fasce non comprendono arredi da prolungare.
  if (options.wallMask) {
    bridgeGaps(kept, opened.openings, pixels, width, height, limits.max);
    closeJunctions(kept);
  }
  const ids = new Set(kept.map((w) => w.id));
  return {
    walls: kept,
    openings: distinctOpenings(
      opened.openings.filter((o) => ids.has(o.wallCandidateId!)),
      kept,
    ),
  };
}

/**
 * Due muri sovrapposti sulla stessa retta vedono la stessa apertura: ne resta
 * una, la più corta (quella lunga di solito ingloba lo stipite o l'incrocio).
 */
function distinctOpenings(
  openings: PlanAnalysis["openings"],
  walls: WallCandidate[],
) {
  const thickness = new Map(walls.map((w) => [w.id, w.thicknessUnits ?? 4]));
  const kept: PlanAnalysis["openings"] = [];
  for (const o of [...openings].sort(
    (a, b) => distance(a.start, a.end) - distance(b.start, b.end),
  )) {
    const same = kept.some((k) => {
      const length = distance(k.start, k.end);
      const ux = (k.end.x - k.start.x) / length,
        uy = (k.end.y - k.start.y) / length;
      const along = (p: Point) => (p.x - k.start.x) * ux + (p.y - k.start.y) * uy;
      const side = (p: Point) => Math.abs((p.x - k.start.x) * -uy + (p.y - k.start.y) * ux);
      const reach =
        Math.max(thickness.get(k.wallCandidateId!) ?? 4, thickness.get(o.wallCandidateId!) ?? 4) + 2;
      if (side(o.start) > reach || side(o.end) > reach) return false;
      const a = along(o.start),
        b = along(o.end);
      const overlap = Math.min(length, Math.max(a, b)) - Math.max(0, Math.min(a, b));
      return overlap > Math.min(length, Math.abs(b - a)) * 0.5;
    });
    if (!same) kept.push(o);
  }
  return openings.filter((o) => kept.includes(o));
}

type Strip = {
  start: Point;
  end: Point;
  length: number;
  thickness: number;
  anchored?: boolean;
};
type Limits = { min: number; max: number; extent: number };

/** Voto 3×3: chiude la grana di una campitura scandita senza fondere le linee. */
function majority(mask: Uint8Array, width: number, height: number) {
  const out = mask.slice();
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      let votes = 0;
      for (const row of [i - width, i, i + width])
        votes += mask[row - 1] + mask[row] + mask[row + 1];
      out[i] = votes >= 5 ? 1 : 0;
    }
  return out;
}

/** Erosione (grow=false) o dilatazione separabile con elemento quadrato. */
function morph(
  mask: Uint8Array,
  width: number,
  height: number,
  radius: number,
  grow: boolean,
) {
  const hit = grow ? 1 : 0;
  const pass = (source: Uint8Array, dx: number, dy: number) => {
    const out = source.slice();
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        for (let k = -radius; k <= radius; k++) {
          const nx = x + k * dx,
            ny = y + k * dy;
          if (
            nx >= 0 &&
            nx < width &&
            ny >= 0 &&
            ny < height &&
            source[ny * width + nx] === hit
          ) {
            out[y * width + x] = hit;
            break;
          }
        }
    return out;
  };
  return pass(pass(mask, 1, 0), 0, 1);
}

function stripWalls(
  mask: Uint8Array,
  width: number,
  height: number,
  limits: Limits,
): Strip[] {
  const inside = (x: number, y: number) =>
    x >= 0 && x < width && y >= 0 && y < height && mask[y * width + x] === 1;
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  const strips: Strip[] = [];
  const component = new Uint8Array(width * height);
  for (let seed = 0; seed < mask.length; seed++) {
    if (!mask[seed] || seen[seed]) continue;
    let head = 0,
      tail = 1,
      edges = 0,
      minX = width,
      maxX = 0,
      minY = height,
      maxY = 0;
    queue[0] = seed;
    seen[seed] = 1;
    while (head < tail) {
      const i = queue[head++],
        x = i % width,
        y = (i - x) / width;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ]) {
        if (!inside(nx, ny)) {
          edges++;
          continue;
        }
        const next = ny * width + nx;
        if (!seen[next]) {
          seen[next] = 1;
          queue[tail++] = next;
        }
      }
    }
    // Spessore medio di una fascia = 2 * area / perimetro.
    const mean = (2 * tail) / edges;
    const extent = Math.max(maxX - minX, maxY - minY);
    if (extent < limits.min * 4 || mean < limits.min * 0.6 || mean > limits.max)
      continue;
    const anchored = extent >= limits.extent;
    for (let i = 0; i < tail; i++) component[queue[i]] = 1;
    // Contorno fine e contorno tollerante: il primo tiene gli angoli, il
    // secondo non spezza le facce seghettate delle scansioni ruotate.
    const paired = (width > 800 ? [1.6, 2.6] : [1.6]).flatMap((tolerance) =>
      pairFaces(component, width, height, queue, tail, limits, tolerance),
    );
    for (const strip of dedupe(paired))
      if (anchored || strip.length >= strip.thickness * 2)
        strips.push({ ...strip, anchored });
    for (let i = 0; i < tail; i++) component[queue[i]] = 0;
  }
  return strips;
}

/**
 * La maschera della rete ha bordi irregolari e l'abbinamento delle facce ne
 * perde dei pezzi: ciò che resta scoperto diventa muro per come è fatto. Le
 * corse più lunghe in orizzontale o in verticale separano i due orientamenti.
 */
function residualStrips(
  mask: Uint8Array,
  strips: Strip[],
  width: number,
  height: number,
  limits: Limits,
): Strip[] {
  const size = width * height;
  const across = new Int32Array(size),
    down = new Int32Array(size);
  for (const [out, outer, inner, step, jump] of [
    [across, height, width, 1, width],
    [down, width, height, width, 1],
  ] as const)
    for (let a = 0; a < outer; a++)
      for (let b = 0, start = 0; b <= inner; b++)
        if (b === inner || !mask[a * jump + b * step]) {
          for (let k = start; k < b; k++) out[a * jump + k * step] = b - start;
          start = b + 1;
        }
  const covered = new Uint8Array(size);
  for (const s of strips) {
    const ux = (s.end.x - s.start.x) / s.length,
      uy = (s.end.y - s.start.y) / s.length;
    const half = s.thickness / 2 + 2;
    const x0 = Math.max(0, Math.floor(Math.min(s.start.x, s.end.x) - half)),
      x1 = Math.min(width - 1, Math.ceil(Math.max(s.start.x, s.end.x) + half)),
      y0 = Math.max(0, Math.floor(Math.min(s.start.y, s.end.y) - half)),
      y1 = Math.min(height - 1, Math.ceil(Math.max(s.start.y, s.end.y) + half));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const t = (x - s.start.x) * ux + (y - s.start.y) * uy;
        const side = (x - s.start.x) * -uy + (y - s.start.y) * ux;
        if (t >= -2 && t <= s.length + 2 && Math.abs(side) <= half)
          covered[y * width + x] = 1;
      }
  }
  const shortest = limits.min * 3;
  const found: Strip[] = [];
  const queue = new Int32Array(size);
  for (const horizontal of [true, false]) {
    const free = new Uint8Array(size);
    for (let i = 0; i < size; i++)
      free[i] =
        mask[i] &&
        !covered[i] &&
        (horizontal ? across[i] >= down[i] : down[i] > across[i])
          ? 1
          : 0;
    for (let seed = 0; seed < size; seed++) {
      if (!free[seed]) continue;
      let head = 0,
        tail = 1,
        sx = 0,
        sy = 0,
        sxx = 0,
        syy = 0,
        sxy = 0;
      queue[0] = seed;
      free[seed] = 0;
      while (head < tail) {
        const i = queue[head++],
          x = i % width,
          y = (i - x) / width;
        sx += x;
        sy += y;
        sxx += x * x;
        syy += y * y;
        sxy += x * y;
        for (const next of [
          x + 1 < width ? i + 1 : -1,
          x > 0 ? i - 1 : -1,
          i + width,
          i - width,
        ])
          if (next >= 0 && next < size && free[next]) {
            free[next] = 0;
            queue[tail++] = next;
          }
      }
      if (tail < shortest * limits.min) continue;
      const cx = sx / tail,
        cy = sy / tail;
      let angle =
        0.5 *
        Math.atan2(
          2 * (sxy / tail - cx * cy),
          sxx / tail - cx * cx - (syy / tail - cy * cy),
        );
      // Quasi in asse è in asse: la pendenza viene dai bordi frastagliati.
      for (const axis of [-Math.PI / 2, 0, Math.PI / 2])
        if (Math.abs(angle - axis) < 0.08) angle = axis;
      const ux = Math.cos(angle),
        uy = Math.sin(angle);
      let low = Infinity,
        high = -Infinity,
        left = Infinity,
        right = -Infinity;
      for (let k = 0; k < tail; k++) {
        const x = (queue[k] % width) - cx,
          y = Math.floor(queue[k] / width) - cy;
        const t = x * ux + y * uy,
          side = x * -uy + y * ux;
        low = Math.min(low, t);
        high = Math.max(high, t);
        left = Math.min(left, side);
        right = Math.max(right, side);
      }
      const length = high - low + 1,
        thickness = tail / length;
      // Solo fasce piene, più lunghe che larghe e con uno spessore da muro.
      if (
        length < Math.max(shortest, thickness * 1.3) ||
        thickness < limits.min ||
        thickness > limits.max ||
        tail < length * (right - left + 1) * 0.75
      )
        continue;
      found.push({
        start: { x: cx + ux * low, y: cy + uy * low },
        end: { x: cx + ux * high, y: cy + uy * high },
        length: high - low,
        thickness,
      });
    }
  }
  return found;
}

type Face = { a: Point; b: Point; ux: number; uy: number; length: number };

/** Bordi della componente (interno a destra del verso), semplificati in facce. */
function outlineFaces(
  component: Uint8Array,
  width: number,
  height: number,
  cells: Int32Array,
  count: number,
  minimum: number,
  tolerance: number,
): Face[] {
  const stride = width + 1;
  const next = new Map<number, number[]>();
  const add = (x1: number, y1: number, x2: number, y2: number) => {
    const from = y1 * stride + x1;
    const list = next.get(from);
    if (list) list.push(y2 * stride + x2);
    else next.set(from, [y2 * stride + x2]);
  };
  for (let n = 0; n < count; n++) {
    const i = cells[n],
      x = i % width,
      y = (i - x) / width;
    if (y === 0 || !component[i - width]) add(x, y, x + 1, y);
    if (x === width - 1 || !component[i + 1]) add(x + 1, y, x + 1, y + 1);
    if (y === height - 1 || !component[i + width]) add(x + 1, y + 1, x, y + 1);
    if (x === 0 || !component[i - 1]) add(x, y + 1, x, y);
  }
  const faces: Face[] = [];
  for (const [first, targets] of next)
    while (targets.length) {
      const loop: Point[] = [];
      let node = first;
      do {
        loop.push({ x: node % stride, y: Math.floor(node / stride) });
        const to = next.get(node)?.pop();
        if (to === undefined) break;
        node = to;
      } while (node !== first);
      if (loop.length < 8) continue;
      // Spezza l'anello nel punto più lontano dal primo prima di semplificare.
      let far = 0;
      for (let i = 1; i < loop.length; i++)
        if (
          Math.hypot(loop[i].x - loop[0].x, loop[i].y - loop[0].y) >
          Math.hypot(loop[far].x - loop[0].x, loop[far].y - loop[0].y)
        )
          far = i;
      const points = [
        ...simplify(loop.slice(0, far + 1), tolerance),
        ...simplify([...loop.slice(far), loop[0]], tolerance).slice(1),
      ];
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length >= minimum)
          faces.push({
            a,
            b,
            length,
            ux: (b.x - a.x) / length,
            uy: (b.y - a.y) / length,
          });
      }
    }
  return faces;
}

function simplify(points: Point[], tolerance: number): Point[] {
  const keep = new Set([0, points.length - 1]);
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    const a = points[from],
      b = points[to];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let worst = tolerance,
      split = -1;
    for (let i = from + 1; i < to; i++) {
      const d =
        Math.abs(
          (points[i].x - a.x) * (b.y - a.y) - (points[i].y - a.y) * (b.x - a.x),
        ) / length;
      if (d > worst) {
        worst = d;
        split = i;
      }
    }
    if (split < 0) continue;
    keep.add(split);
    stack.push([from, split], [split, to]);
  }
  return [...keep].sort((a, b) => a - b).map((i) => points[i]);
}

function pairFaces(
  component: Uint8Array,
  width: number,
  height: number,
  cells: Int32Array,
  count: number,
  limits: Limits,
  tolerance: number,
): Strip[] {
  const faces = outlineFaces(
    component,
    width,
    height,
    cells,
    count,
    limits.min * 1.5,
    tolerance,
  ).sort((a, b) => b.length - a.length);
  if (faces.length > 4000) return [];
  const strips: Strip[] = [];
  for (const face of faces) {
    // Verso l'interno: a destra del verso di percorrenza (y verso il basso).
    const nx = -face.uy,
      ny = face.ux;
    for (const other of faces) {
      if (face.ux * other.ux + face.uy * other.uy > -0.995) continue;
      const along = (p: Point) =>
        (p.x - face.a.x) * face.ux + (p.y - face.a.y) * face.uy;
      const gap =
        ((other.a.x + other.b.x) / 2 - face.a.x) * nx +
        ((other.a.y + other.b.y) / 2 - face.a.y) * ny;
      if (gap < limits.min || gap > limits.max) continue;
      const from = Math.max(0, Math.min(along(other.a), along(other.b)));
      const to = Math.min(
        face.length,
        Math.max(along(other.a), along(other.b)),
      );
      // Più corta che larga è una testata o un pilastro, non un muro.
      if (to - from < Math.max(gap * 1.3, limits.min * 3)) continue;
      const point = (t: number, offset: number) => ({
        x: face.a.x + face.ux * t + nx * offset,
        y: face.a.y + face.uy * t + ny * offset,
      });
      let filled = 0;
      for (let step = 0; step < 24; step++)
        for (const depth of [0.25, 0.5, 0.75]) {
          const p = point(
            from + ((to - from) * (step + 0.5)) / 24,
            gap * depth,
          );
          const x = Math.floor(p.x),
            y = Math.floor(p.y);
          if (x >= 0 && x < width && y >= 0 && y < height)
            filled += component[y * width + x];
        }
      if (filled < 72 * 0.82) continue;
      strips.push({
        start: point(from, gap / 2),
        end: point(to, gap / 2),
        length: to - from,
        thickness: gap,
      });
    }
  }
  return strips;
}

/** Due strati accostati (mattone e intonaco, cappotto) sono un muro solo. */
function mergeLayers(walls: Strip[]): Strip[] {
  const kept: Strip[] = [];
  const layered = new Set<Strip>();
  for (const strip of [...walls].sort((a, b) => b.length - a.length)) {
    const layer = kept.find((wall) => {
      const ux = (wall.end.x - wall.start.x) / wall.length,
        uy = (wall.end.y - wall.start.y) / wall.length;
      const side = (p: Point) =>
        (p.x - wall.start.x) * -uy + (p.y - wall.start.y) * ux;
      const along = (p: Point) =>
        (p.x - wall.start.x) * ux + (p.y - wall.start.y) * uy;
      const a = side(strip.start),
        b = side(strip.end);
      const overlap =
        Math.min(wall.length, Math.max(along(strip.start), along(strip.end))) -
        Math.max(0, Math.min(along(strip.start), along(strip.end)));
      return (
        !layered.has(wall) &&
        Math.abs(a - b) < 3 &&
        overlap >= strip.length * 0.7 &&
        Math.abs((a + b) / 2) - (wall.thickness + strip.thickness) / 2 <= 3
      );
    });
    if (!layer) {
      kept.push({ ...strip });
      continue;
    }
    const ux = (layer.end.x - layer.start.x) / layer.length,
      uy = (layer.end.y - layer.start.y) / layer.length;
    const side =
      (strip.start.x - layer.start.x) * -uy +
      (strip.start.y - layer.start.y) * ux;
    const low = Math.min(-layer.thickness / 2, side - strip.thickness / 2),
      high = Math.max(layer.thickness / 2, side + strip.thickness / 2);
    const shift = (p: Point) => ({
      x: p.x - (uy * (low + high)) / 2,
      y: p.y + (ux * (low + high)) / 2,
    });
    layer.start = shift(layer.start);
    layer.end = shift(layer.end);
    layer.thickness = high - low;
    layered.add(layer);
  }
  return kept;
}

/** Il contorno a scalini inclina di poco gli assi ortogonali. */
function straighten(wall: Strip): Strip {
  const { start, end } = wall;
  const dx = Math.abs(end.x - start.x),
    dy = Math.abs(end.y - start.y);
  if (dy < dx * 0.02) {
    const y = (start.y + end.y) / 2;
    return { ...wall, start: { x: start.x, y }, end: { x: end.x, y } };
  }
  if (dx < dy * 0.02) {
    const x = (start.x + end.x) / 2;
    return { ...wall, start: { x, y: start.y }, end: { x, y: end.y } };
  }
  return wall;
}

/**
 * La campitura si ferma prima dell'angolo (testate, pilastri): gli assi vanno
 * portati all'incrocio, altrimenti le stanze restano aperte.
 */
function joinCorners(walls: Strip[]): Strip[] {
  const source = walls.map((w) => ({ ...w }));
  for (const [i, wall] of walls.entries())
    for (const key of ["start", "end"] as const) {
      let best: Point | undefined,
        nearest = Infinity;
      for (const [j, other] of source.entries()) {
        if (i === j) continue;
        const reach = Math.max(wall.thickness, other.thickness) * 1.2;
        const p = lineIntersection(
          source[i].start,
          source[i].end,
          other.start,
          other.end,
        );
        if (!p) continue;
        const move = distance(source[i][key], p);
        if (
          move > reach ||
          move >= nearest ||
          distance(p, projection(p, other.start, other.end)) > reach
        )
          continue;
        best = p;
        nearest = move;
      }
      // Un troncone più corto del suo spessore collasserebbe sull'angolo.
      const other = key === "start" ? wall.end : wall.start;
      if (best && distance(best, other) > wall.thickness) wall[key] = best;
    }
  return walls;
}

const asStrip = (w: WallCandidate): Strip => ({
  start: w.start,
  end: w.end,
  length: distance(w.start, w.end),
  thickness: w.thicknessUnits ?? 4,
});

/**
 * I muri di un edificio formano una rete; arredi, scritte e quote restano
 * gruppetti staccati. Gruppi connessi, dal più esteso.
 */
function networks(walls: Strip[]) {
  const parent = walls.map((_, i) => i);
  const find = (i: number): number =>
    parent[i] === i ? i : (parent[i] = find(parent[i]));
  const touches = (a: Strip, b: Strip) => {
    const reach = Math.max(a.thickness, b.thickness) * 1.2 + 2;
    const cross = lineIntersection(a.start, a.end, b.start, b.end);
    return (
      [a.start, a.end].some(
        (p) => distance(p, projection(p, b.start, b.end)) <= reach,
      ) ||
      [b.start, b.end].some(
        (p) => distance(p, projection(p, a.start, a.end)) <= reach,
      ) ||
      (!!cross &&
        distance(cross, projection(cross, a.start, a.end)) < 1 &&
        distance(cross, projection(cross, b.start, b.end)) < 1)
    );
  };
  for (let i = 0; i < walls.length; i++)
    for (let j = i + 1; j < walls.length; j++)
      if (find(i) !== find(j) && touches(walls[i], walls[j]))
        parent[find(i)] = find(j);
  const groups = new Map<number, { total: number; members: number[] }>();
  for (const [i, w] of walls.entries()) {
    const group = groups.get(find(i)) ?? { total: 0, members: [] };
    group.total += w.length;
    group.members.push(i);
    groups.set(find(i), group);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total);
}

/** Estensione della rete muraria maggiore. */
function network(walls: Strip[]) {
  return walls.length > 3000 ? 0 : (networks(walls)[0]?.total ?? 0);
}

function joinWalls(walls: WallCandidate[]) {
  const joined = joinCorners(walls.map(asStrip));
  for (const [i, w] of walls.entries()) {
    w.start = joined[i].start;
    w.end = joined[i].end;
  }
}

/**
 * Senza incroci esatti le stanze restano aperte: un capo libero va prolungato
 * fino al muro che quasi tocca, allungando anche quello se si ferma prima.
 */
function closeJunctions(walls: WallCandidate[]) {
  const reachOf = (w: WallCandidate) => 3.5 * (w.thicknessUnits ?? 4) + 4;
  for (const wall of walls)
    for (const key of ["start", "end"] as const) {
      const far = key === "start" ? wall.end : wall.start;
      let best: { point: Point; other: WallCandidate } | undefined,
        nearest = Infinity;
      for (const other of walls) {
        if (other === wall) continue;
        const point = lineIntersection(
          wall.start,
          wall.end,
          other.start,
          other.end,
        );
        if (!point) continue;
        // Ognuno si allunga entro la propria portata: un troncone spesso non
        // trascina un tramezzo sottile fuori dall'edificio.
        const move = distance(wall[key], point);
        const short = distance(
          point,
          projection(point, other.start, other.end),
        );
        if (
          move > reachOf(wall) ||
          short > reachOf(other) ||
          move + short >= nearest
        )
          continue;
        // Il capo non deve ribaltarsi oltre l'altro estremo.
        if (distance(point, far) < (wall.thicknessUnits ?? 4)) continue;
        // Accorciare taglia solo lo sbordo: oltre lo spessore c'è un troncone vero.
        const inward =
          (point.x - wall[key].x) * (far.x - wall[key].x) +
            (point.y - wall[key].y) * (far.y - wall[key].y) >
          0;
        if (inward && move > (wall.thicknessUnits ?? 4)) continue;
        best = { point, other };
        nearest = move + short;
      }
      if (!best) continue;
      wall[key] = best.point;
      const { other, point } = best;
      if (distance(point, projection(point, other.start, other.end)) > 1e-6)
        other[
          distance(point, other.start) < distance(point, other.end)
            ? "start"
            : "end"
        ] = point;
    }
  // I tratti dello stesso muro stanno sulla stessa retta: quelli sfalsati di un
  // soffio si sovrappongono senza toccarsi. Comanda il più lungo.
  for (const [axis, across] of [
    ["x", "y"],
    ["y", "x"],
  ] as const) {
    const lines: { at: number; thickness: number }[] = [];
    for (const wall of walls
      .filter(
        (w) =>
          Math.abs(w.end[across] - w.start[across]) <
          Math.abs(w.end[axis] - w.start[axis]) * 0.02,
      )
      .sort((a, b) => distance(b.start, b.end) - distance(a.start, a.end))) {
      const at = (wall.start[across] + wall.end[across]) / 2;
      const thickness = wall.thicknessUnits ?? 4;
      let line = lines.find(
        (l) =>
          Math.abs(l.at - at) <=
          Math.max(3, Math.min(l.thickness, thickness) * 0.6),
      );
      if (!line) lines.push((line = { at, thickness }));
      wall.start = { ...wall.start, [across]: line.at };
      wall.end = { ...wall.end, [across]: line.at };
    }
  }
  // Due tronconi in linea differiscono anche solo di frazioni di pixel: senza un
  // nodo unico la stanza resta aperta.
  const nodes: Point[] = [];
  for (const wall of walls)
    for (const key of ["start", "end"] as const) {
      const reach = Math.max(3, (wall.thicknessUnits ?? 4) * 0.6);
      const node = nodes.find((p) => distance(p, wall[key]) <= reach);
      if (node) wall[key] = node;
      else nodes.push(wall[key]);
    }
  // Lo stesso per un capo che si ferma a un soffio dal fianco di un muro.
  for (const wall of walls)
    for (const key of ["start", "end"] as const)
      for (const other of walls) {
        if (other === wall) continue;
        const foot = projection(wall[key], other.start, other.end);
        const gap = distance(wall[key], foot);
        if (gap > 1e-6 && gap <= Math.max(3, (other.thicknessUnits ?? 4) * 0.6))
          wall[key] = foot;
      }
}

/** Un solo asse per muro; ricuce le interruzioni di giunzione, non le porte. */
function dedupe(strips: Strip[]): Strip[] {
  const kept: Strip[] = [];
  const queue = [...strips].sort((a, b) => b.length - a.length);
  for (const strip of queue) {
    let merged = false;
    for (const wall of kept) {
      const ux = (wall.end.x - wall.start.x) / wall.length,
        uy = (wall.end.y - wall.start.y) / wall.length;
      const offset = (p: Point) =>
        Math.abs((p.x - wall.start.x) * uy - (p.y - wall.start.y) * ux);
      const along = (p: Point) =>
        (p.x - wall.start.x) * ux + (p.y - wall.start.y) * uy;
      const tolerance = Math.max(wall.thickness, strip.thickness) * 0.6;
      if (offset(strip.start) > tolerance || offset(strip.end) > tolerance)
        continue;
      const low = Math.min(along(strip.start), along(strip.end)),
        high = Math.max(along(strip.start), along(strip.end));
      const gap = Math.max(low - wall.length, -high);
      if (gap > Math.min(wall.thickness, strip.thickness) * 0.8) continue;
      const from = Math.min(0, low),
        to = Math.max(wall.length, high);
      const origin = wall.start;
      wall.start = { x: origin.x + ux * from, y: origin.y + uy * from };
      wall.end = { x: origin.x + ux * to, y: origin.y + uy * to };
      wall.length = to - from;
      merged = true;
      break;
    }
    if (!merged) kept.push({ ...strip });
  }
  return kept;
}
