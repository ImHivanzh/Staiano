import type { Point } from "@/schemas/project";
import type { PlanAnalysis, WallCandidate } from "./plan-analysis";
import { distance } from "./primitives";
import { OPENING_KINDS, openingFeatures, openingScores } from "./opening-model";

type Opening = PlanAnalysis["openings"][number];

/**
 * Porte e finestre nelle interruzioni della muratura: i due tronconi allineati
 * diventano un muro solo con l'apertura dentro.
 *  - porta: arco di battente, oppure varco vuoto di larghezza da porta;
 *  - finestra: almeno due linee di serramento continue dentro lo spessore.
 * shortcut: scorrevoli e porte doppie risultano porte o restano da aggiungere.
 */
export function addWallOpenings(
  walls: WallCandidate[],
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  metersPerUnit?: number,
  /** Raccolta dei varchi per l'addestramento della rete. */
  onCandidate?: (
    start: Point,
    end: Point,
    features: Float32Array,
    scan: boolean,
  ) => void,
): { walls: WallCandidate[]; openings: Opening[] } {
  if (!walls.length) return { walls, openings: [] };
  const thick = walls.map((w) => w.thicknessUnits ?? 0).sort((a, b) => a - b)[
    Math.floor((walls.length - 1) * 0.8)
  ];
  // Senza scala confermata: un muro spesso vale circa 30 cm.
  const meter = metersPerUnit ? 1 / metersPerUnit : thick / 0.3;
  const sizes = { min: meter * 0.55, door: meter * 1.5, max: meter * 4.5 };

  const rgb = (p: Point) => {
    const x = Math.round(p.x),
      y = Math.round(p.y);
    if (x < 0 || y < 0 || x >= width || y >= height) return [255, 255, 255];
    const i = (y * width + x) * 4;
    return [pixels[i], pixels[i + 1], pixels[i + 2]];
  };
  const ink = (p: Point) => {
    const [r, g, b] = rgb(p);
    return (
      (r * 299 + g * 587 + b * 114) / 1000 < 232 ||
      Math.max(r, g, b) - Math.min(r, g, b) > 45
    );
  };

  // Quanto è scuro o colorato ogni pixel: quello che la rete guarda.
  const map = { dark: new Uint8Array(width * height), width, height };
  for (let i = 0; i < map.dark.length; i++) {
    const r = pixels[i * 4],
      g = pixels[i * 4 + 1],
      b = pixels[i * 4 + 2];
    map.dark[i] = Math.max(
      255 - (r * 299 + g * 587 + b * 114) / 1000,
      Math.max(r, g, b) - Math.min(r, g, b),
    );
  }

  /** La rete ha l'ultima parola sul tipo; le regole restano senza di lei. */
  const judge = (
    w: WallCandidate,
    from: number,
    to: number,
    thickness: number,
    rule: () => "door" | "window" | null,
    stubs = false,
  ) => {
    const span = to - from;
    if (span < sizes.min || span > sizes.max) return null;
    const scores = score(w, from, to, thickness, false);
    if (!scores) return rule();
    const kind = OPENING_KINDS[scores.indexOf(Math.max(...scores))];
    // Due tronconi allineati con un varco senza linee di serramento: è una
    // porta. Nei tramezzi vale anche contro il «niente» della rete, che non
    // conosce tutte le scorrevoli dei disegni veri.
    if (
      stubs &&
      (kind
        ? kind === "window" && glazing(w, from, to, thickness) === 0
        : thickness < thick * 0.6) &&
      rule() === "door"
    )
      return "door";
    return kind;
  };

  const score = (
    w: WallCandidate,
    from: number,
    to: number,
    thickness: number,
    scan: boolean,
  ) => {
    const { point } = axis(w);
    const length = distance(w.start, w.end);
    const features = openingFeatures(
      map,
      w.start,
      (w.end.x - w.start.x) / length,
      (w.end.y - w.start.y) / length,
      from,
      to,
      thickness,
      thick,
      meter,
    );
    onCandidate?.(point(from, 0), point(to, 0), features, scan);
    return openingScores(features);
  };

  const result = walls.map((w) => ({ ...w }));
  const openings: Opening[] = [];
  const axis = (w: WallCandidate) => {
    const length = distance(w.start, w.end);
    const ux = (w.end.x - w.start.x) / length,
      uy = (w.end.y - w.start.y) / length;
    const along = (p: Point) => (p.x - w.start.x) * ux + (p.y - w.start.y) * uy;
    const offset = (p: Point) =>
      (p.x - w.start.x) * -uy + (p.y - w.start.y) * ux;
    const point = (t: number, side = 0) => ({
      x: w.start.x + ux * t - uy * side,
      y: w.start.y + uy * t + ux * side,
    });
    return { length, along, offset, point };
  };

  /** Colore di campitura del muro, o null se è bianco (doppia linea). */
  const fillOf = (w: WallCandidate) => {
    const { length, point } = axis(w);
    const samples = Array.from({ length: 15 }, (_, i) =>
      rgb(point((length * (i + 0.5)) / 15)),
    );
    const median = [0, 1, 2].map(
      (c) => samples.map((s) => s[c]).sort((a, b) => a - b)[7],
    );
    return Math.min(...median) > 238 ? null : median;
  };

  /** Arco a quarto di cerchio con cardine su uno dei due stipiti. */
  const swing = (
    w: WallCandidate,
    from: number,
    to: number,
    thickness: number,
  ) => {
    const { point } = axis(w);
    const span = to - from;
    for (const [hinge, toward] of [
      [from, 1],
      [to, -1],
    ])
      for (const side of [1, -1])
        for (const face of [0, thickness / 2])
          for (const scale of [0.78, 0.86, 0.93, 1]) {
            let hit = 0,
              inner = 0,
              total = 0;
            for (let k = 0; k < 24; k++) {
              const angle = ((12 + (66 * k) / 23) * Math.PI) / 180;
              const radius = span * scale;
              const at = (r: number) => ({
                t: hinge + toward * Math.cos(angle) * r,
                s: side * (face + Math.sin(angle) * r),
              });
              const on = at(radius);
              // Dentro il muro c'è inchiostro comunque: non prova nulla.
              if (Math.abs(on.s) < thickness * 0.5 + 3) continue;
              total++;
              if (
                [-1.5, 0, 1.5].some(
                  (d) =>
                    ink(point(on.t + d, on.s)) || ink(point(on.t, on.s + d)),
                )
              )
                hit++;
              const within = at(radius * 0.82);
              if (ink(point(within.t, within.s))) inner++;
            }
            // Un arco è una linea sottile: c'è sul raggio e non poco dentro.
            if (total >= 12 && hit >= total * 0.85 && inner <= total * 0.35)
              return true;
          }
    return false;
  };

  /** Numero di linee parallele al muro che attraversano tutto l'intervallo. */
  const glazing = (
    w: WallCandidate,
    from: number,
    to: number,
    thickness: number,
  ) => {
    const { point } = axis(w);
    let lines = 0,
      inside = false;
    const reach = thickness * 0.75 + 2;
    for (let side = -reach; side <= reach; side += 1) {
      let hit = 0;
      for (let k = 0; k < 30; k++)
        if (ink(point(from + ((to - from) * (k + 0.5)) / 30, side))) hit++;
      const line = hit >= 24;
      if (line && !inside) lines++;
      inside = line;
    }
    return lines;
  };

  const classify = (
    w: WallCandidate,
    from: number,
    to: number,
    thickness: number,
  ): "door" | "window" | null =>
    judge(
      w,
      from,
      to,
      thickness,
      () => {
        const span = to - from;
        if (span < sizes.min || span > sizes.max) return null;
        if (span <= sizes.door && swing(w, from, to, thickness)) return "door";
        // Nei tramezzi le linee dentro lo spessore sono scorrevoli, non serramenti.
        if (thickness >= thick * 0.6 && glazing(w, from, to, thickness) >= 2)
          return "window";
        return span <= sizes.door * 0.75 ? "door" : null;
      },
      true,
    );

  /** Linea trasversale che chiude tutto lo spessore: uno stipite. */
  const jamb = (w: WallCandidate, t: number) => {
    const { point } = axis(w);
    const thickness = w.thicknessUnits ?? 4;
    return [-0.4, -0.25, -0.1, 0.1, 0.25, 0.4].every((depth) =>
      [-1, 0, 1].some((d) => ink(point(t + d, thickness * depth))),
    );
  };

  /**
   * Il varco fra i tronconi parte spesso dall'asse del muro trasversale: si
   * stringe fino agli stipiti disegnati vicino ai capi, se ci sono.
   */
  const toJambs = (w: WallCandidate, from: number, to: number) => {
    const reach = (to - from) * 0.35;
    let low = from,
      high = to;
    for (let t = from + 1; t <= from + reach; t++) if (jamb(w, t)) low = t;
    for (let t = to - 1; t >= to - reach; t--) if (jamb(w, t)) high = t;
    return high - low >= sizes.min ? [low, high] : [from, to];
  };

  /** Quota di inchiostro a ogni distanza dall'asse, lungo il tratto. */
  const section = (w: WallCandidate, from: number, to: number) => {
    const { point } = axis(w);
    const reach = Math.round((w.thicknessUnits ?? 4) * 0.75 + 2);
    return Array.from({ length: reach * 2 + 1 }, (_, i) => {
      let hit = 0;
      for (let k = 0; k < 40; k++)
        if (ink(point(from + ((to - from) * (k + 0.5)) / 40, i - reach))) hit++;
      return hit / 40;
    });
  };

  /**
   * Il varco ha la stessa sezione del troncone accanto (facce, retino o
   * campitura): il muro continua, la rete l'aveva solo perso.
   */
  const closed = (
    w: WallCandidate,
    other: WallCandidate,
    from: number,
    to: number,
  ) => {
    const { length, along } = axis(w);
    const low = Math.min(from, to),
      high = Math.max(from, to);
    const gap = section(w, low, high);
    const reach = (gap.length - 1) / 2,
      core = (w.thicknessUnits ?? 4) * 0.3;
    const same = (a: number, b: number) => {
      if (b - a < sizes.min) return false;
      const reference = section(w, a, b);
      // Campitura piena: ci pensa `voids`, qui un varco pieno sarebbe ambiguo.
      if (reference.every((v, i) => Math.abs(i - reach) > core || v > 0.85))
        return false;
      return reference.every((v, i) => Math.abs(v - gap[i]) < 0.3);
    };
    const margin = (w.thicknessUnits ?? 4) * 1.5;
    const span = high - low;
    // Sezione di riferimento sui due tronconi, lontano dagli incroci.
    const near = (start: number, end: number, before: boolean) => {
      const a = Math.min(start, end) + margin,
        b = Math.max(start, end) - margin;
      return before ? same(Math.max(a, b - span), b) : same(a, Math.min(b, a + span));
    };
    const o1 = along(other.start),
      o2 = along(other.end);
    return low >= length / 2 || high > length
      ? near(0, length, true) || near(o1, o2, false)
      : near(0, length, false) || near(o1, o2, true);
  };

  /** Tratti del varco non riempiti dalla campitura del muro. */
  const voids = (w: WallCandidate, from: number, to: number) => {
    const fill = fillOf(w);
    if (!fill) return [toJambs(w, from, to)];
    const { point } = axis(w);
    const thickness = w.thicknessUnits ?? 4;
    const out: number[][] = [];
    for (let t = from; t <= to; t += 1) {
      let solid = 0;
      for (const depth of [-0.3, -0.15, 0, 0.15, 0.3]) {
        const c = rgb(point(t, thickness * depth));
        if (c.every((v, i) => Math.abs(v - fill[i]) <= 24)) solid++;
      }
      if (solid >= 4) continue;
      const last = out.at(-1);
      // Linee sottili che tagliano la campitura non dividono il varco.
      if (last && t - last[1] <= 4) last[1] = t;
      else out.push([t, t]);
    }
    // Anche nella campitura il vuoto si stringe agli stipiti disegnati.
    return out
      .filter(([a, b]) => b - a >= sizes.min)
      .map(([a, b]) => toJambs(w, a, b));
  };

  const record = (
    w: WallCandidate,
    from: number,
    to: number,
    type: "door" | "window",
  ) => {
    const { point } = axis(w);
    openings.push({
      start: point(from),
      end: point(to),
      type,
      wallCandidateId: w.id,
      confidence: 0.7,
      reason:
        type === "door"
          ? "Varco o battente nella muratura: verificare larghezza e altezza."
          : "Serramento disegnato nello spessore del muro: verificare quote verticali.",
    });
  };

  // 1. Varchi fra due tronconi sulla stessa retta: un muro solo.
  result.sort((a, b) => distance(b.start, b.end) - distance(a.start, a.end));
  for (let i = 0; i < result.length; i++) {
    const wall = result[i];
    for (;;) {
      const { length, along, offset } = axis(wall);
      let next: { index: number; low: number; high: number } | undefined,
        gap = Infinity;
      for (let j = 0; j < result.length; j++) {
        if (j === i) continue;
        const other = result[j];
        // Al più il doppio del più sottile: una linea di faccia non deve
        // inghiottire il muro spesso accanto.
        const thin = Math.min(wall.thicknessUnits ?? 4, other.thicknessUnits ?? 4);
        const t = Math.min(
          Math.max(wall.thicknessUnits ?? 4, other.thicknessUnits ?? 4),
          thin * 2,
        );
        if (
          Math.abs(offset(other.start)) > t * 0.6 ||
          Math.abs(offset(other.end)) > t * 0.6
        )
          continue;
        const low = Math.min(along(other.start), along(other.end)),
          high = Math.max(along(other.start), along(other.end));
        const space = Math.max(low - length, -high);
        if (space <= 0 || space > sizes.max || space >= gap) continue;
        next = { index: j, low, high };
        gap = space;
      }
      if (!next) break;
      const forward = next.low > length / 2;
      const from = forward ? length : next.high,
        to = forward ? next.low : 0;
      // Facce continue e niente dentro: il muro c'è, la rete l'aveva perso.
      const parts = (closed(wall, result[next.index], from, to) ? [] : voids(wall, from, to)).map(([a, b]) => ({
        a,
        b,
        type: classify(wall, a, b, wall.thicknessUnits ?? 4),
      }));
      // Un tratto vuoto non spiegato è spazio libero: i muri restano due.
      if (parts.some((p) => !p.type)) break;
      const { point } = axis(wall);
      const start = point(Math.min(0, next.low)),
        end = point(Math.max(length, next.high));
      const absorbed = result[next.index].id;
      for (const p of parts) record(wall, p.a, p.b, p.type!);
      for (const opening of openings)
        if (opening.wallCandidateId === absorbed)
          opening.wallCandidateId = wall.id;
      wall.start = start;
      wall.end = end;
      result.splice(next.index, 1);
      if (next.index < i) i--;
    }
  }

  // 2. Muri continui: la campitura interrotta dentro il tratto è un'apertura
  // che il disegno (serramenti, retino) aveva ricucito.
  for (const wall of result) {
    if (!fillOf(wall)) continue;
    const { length, along } = axis(wall);
    const thickness = wall.thicknessUnits ?? 4;
    for (const [from, to] of voids(wall, thickness, length - thickness)) {
      const middle = (from + to) / 2;
      if (
        to - from > sizes.max ||
        openings.some(
          (o) =>
            o.wallCandidateId === wall.id &&
            middle > Math.min(along(o.start), along(o.end)) &&
            middle < Math.max(along(o.start), along(o.end)),
        )
      )
        continue;
      // Senza tronconi a provarlo, qui un «arco» è quasi sempre un arredo.
      const type = judge(wall, from, to, thickness, () =>
        !swing(wall, from, to, thickness) &&
        thickness >= thick * 0.6 &&
        glazing(wall, from, to, thickness) >= 2
          ? "window"
          : null,
      );
      if (type) record(wall, from, to, type);
    }
  }

  // 3. Serramento d'angolo: dal capo del muro fino al muro trasversale.
  for (const wall of result) {
    for (const forward of [true, false]) {
      const { length, along, offset, point } = axis(wall);
      const end = forward ? length : 0;
      let reach = Infinity;
      for (const other of result) {
        if (other === wall) continue;
        const a = offset(other.start),
          b = offset(other.end);
        // Anche il muro trasversale può fermarsi prima dell'angolo.
        const short = (other.thicknessUnits ?? 0) * 2;
        if (
          (a * b > 0 && Math.min(Math.abs(a), Math.abs(b)) > short) ||
          Math.abs(a - b) < 1
        )
          continue;
        const hit =
          along(other.start) +
          ((along(other.end) - along(other.start)) * a) / (a - b);
        const space =
          (forward ? hit - end : end - hit) - (other.thicknessUnits ?? 0) / 2;
        if (space > -1 && space < reach) reach = space;
      }
      if (reach < sizes.min || reach > sizes.max) continue;
      const from = forward ? end : end - reach,
        to = forward ? end + reach : end;
      const parts = voids(wall, from, to);
      if (parts.length !== 1) continue;
      const [low, high] = parts[0],
        thickness = wall.thicknessUnits!;
      // Un muro parallelo accanto copre già il tratto: è suo il varco, non nostro.
      if (
        result.some(
          (other) =>
            other !== wall &&
            Math.abs(offset(other.start)) < thickness * 2 &&
            Math.abs(offset(other.end)) < thickness * 2 &&
            Math.min(along(other.start), along(other.end)) < high &&
            Math.max(along(other.start), along(other.end)) > low,
        )
      )
        continue;
      // Senza un tronco oltre il varco serve una prova: battente o serramento.
      const type = judge(wall, low, high, thickness, () =>
        swing(wall, low, high, thickness)
          ? "door"
          : thickness >= thick * 0.6 && glazing(wall, low, high, thickness) >= 2
            ? "window"
            : null,
      );
      if (!type) continue;
      const start = forward ? wall.start : point(from),
        stop = forward ? point(to) : wall.end;
      record(wall, low, high, type);
      wall.start = start;
      wall.end = stop;
    }
  }

  // 4. Aperture che non interrompono il muro rilevato: finestre scorrevoli
  // lungo l'asse, tenute solo quando la rete è molto sicura.
  for (const wall of result) {
    const { length, along } = axis(wall);
    const thickness = wall.thicknessUnits ?? 4;
    const fill = fillOf(wall);
    const gaps = fill ? voids(wall, 0, length) : null;
    const taken = openings
      .filter((o) => o.wallCandidateId === wall.id)
      .map((o) => [along(o.start), along(o.end)].sort((a, b) => a - b));
    const free = (from: number, to: number) =>
      taken.every(([a, b]) => to <= a || from >= b);
    const found: { from: number; to: number; p: number; type: number }[] = [];
    for (const size of [0.75, 0.9, 1.2, 1.6, 2.2]) {
      const span = size * meter;
      for (
        let from = thickness / 2;
        from + span <= length - thickness / 2;
        from += meter * 0.12
      ) {
        const to = from + span;
        // Campitura intatta: lì non c'è niente da cercare.
        if (!free(from, to) || gaps?.every(([a, b]) => to <= a || from >= b))
          continue;
        const scores = score(wall, from, to, thickness, true);
        if (!scores) continue;
        const type = scores[1] > scores[2] ? 1 : 2;
        if (scores[type] > 0.9) found.push({ from, to, p: scores[type], type });
      }
    }
    for (const c of found.sort((a, b) => b.p - a.p)) {
      if (!free(c.from, c.to)) continue;
      taken.push([c.from, c.to]);
      record(wall, c.from, c.to, c.type === 1 ? "door" : "window");
    }
  }
  return { walls: result, openings };
}
