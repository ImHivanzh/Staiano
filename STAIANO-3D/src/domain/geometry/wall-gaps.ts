import type { Point } from "@/schemas/project";
import type { PlanAnalysis, WallCandidate } from "./plan-analysis";
import { distance, projection } from "./primitives";

/**
 * Il muro continua fra i due capi? Ogni sezione deve avere inchiostro su due
 * quote distinte (facce, campitura o vetro). Rende il tratto non pieno, cioè
 * la vetrata, in frazioni del varco; `null` se lì non c'è nulla di disegnato.
 */
function glazed(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  from: Point,
  to: Point,
  half: number,
  /** Il varco chiude un angolo: basta che ogni sezione sia disegnata. */
  corner: boolean,
) {
  const length = distance(from, to);
  const ux = (to.x - from.x) / length,
    uy = (to.y - from.y) / length;
  // Lo spessore letto può essere più stretto di quello disegnato.
  const reach = Math.ceil(half * 1.3);
  const hits: number[] = [];
  let covered = 0,
    run = 0,
    best = { start: 0, size: 0 };
  for (let k = 0; k < 40; k++) {
    const t = (length * (k + 0.5)) / 40;
    let first: number | undefined,
      last = 0,
      inked = 0;
    for (let side = -reach; side <= reach; side++) {
      const x = Math.round(from.x + ux * t - uy * side),
        y = Math.round(from.y + uy * t + ux * side);
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      const [r, g, b] = pixels.subarray((y * width + x) * 4);
      // Inchiostro: scuro o colorato (i vetri si disegnano spesso in azzurro).
      if (Math.min(r, g, b) >= 225) continue;
      first ??= side;
      hits[side + reach] = (hits[side + reach] ?? 0) + 1;
      last = side;
      inked++;
    }
    if (first !== undefined && last - first >= 3) covered++;
    // Una campitura piena è muro, non vetro.
    run = inked >= half * 1.4 ? 0 : run + 1;
    if (run > best.size) best = { start: k - run + 1, size: run };
  }
  // Un vetro ha almeno due linee distinte; una fuga di pavimento ne ha una.
  const lines = hits.flatMap((n, side) =>
    // Oltre lo spessore letto ci sono arredi e quote: per il vetro non contano.
    n >= 36 && Math.abs(side - reach) <= Math.ceil(half) ? [side] : [],
  );
  const drawn = lines.length > 1 && lines[lines.length - 1] - lines[0] >= 3;
  // Linee continue: vetrata per tutto il varco. In un angolo, solo il tratto
  // non pieno è vetro.
  if (drawn) return { start: 0, end: 1 };
  return corner && covered >= 36
    ? { start: best.start / 40, end: (best.start + best.size) / 40 }
    : null;
}

/**
 * Le grandi vetrate e i passaggi senza battente lasciano due capi che si
 * guardano: il muro prosegue fino all'altro, con l'apertura nel mezzo. Un
 * capo libero senza nulla di fronte resta com'è.
 */
export function bridgeGaps(
  walls: WallCandidate[],
  openings: PlanAnalysis["openings"],
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  /** Spessore massimo di un muro, in pixel: fa da unità di misura. */
  unit: number,
) {
  const thick = (w: WallCandidate) => w.thicknessUnits ?? 4;
  const free = (p: Point, self: WallCandidate) =>
    walls.every(
      (o) =>
        o === self ||
        distance(p, projection(p, o.start, o.end)) > thick(o) / 2 + 1,
    );
  // Le vetrate stanno nei perimetrali: in un tramezzo le linee sono retini.
  const spread = walls.map(thick).sort((a, b) => a - b);
  const outer = (spread[Math.floor(spread.length * 0.8)] ?? 0) * 0.6;
  // Porta più stretta credibile: circa 45 cm, con un perimetrale da 30.
  const door = outer * 2.5;
  for (const wall of walls) {
    const length = distance(wall.start, wall.end);
    // I tronconi corti sono spesso arredi: si prolungano solo se sono ben più
    // lunghi che spessi, e per un varco breve.
    if (length < Math.min(unit, thick(wall) * 6)) continue;
    for (const end of ["start", "end"] as const) {
      const from = wall[end];
      if (!free(from, wall)) continue;
      const back = wall[end === "start" ? "end" : "start"];
      const ux = (from.x - back.x) / distance(from, back),
        uy = (from.y - back.y) / distance(from, back);
      let best: { point: Point; gap: number; corner: boolean } | undefined;
      for (const other of walls) {
        if (other === wall) continue;
        const dx = other.end.x - other.start.x,
          dy = other.end.y - other.start.y;
        const sine = ux * dy - uy * dx;
        const hits: number[] = [];
        if (Math.abs(sine) > Math.hypot(dx, dy) * 0.5) {
          // Muro di traverso: si cerca dove il prolungamento lo incontra.
          const ox = other.start.x - from.x,
            oy = other.start.y - from.y;
          const s = (ox * uy - oy * ux) / sine;
          if (s >= -0.02 && s <= 1.02) hits.push((ox * dy - oy * dx) / sine);
        } else
          for (const p of [other.start, other.end]) {
            // Muro in linea: conta il suo capo di fronte.
            const off = (p.x - from.x) * -uy + (p.y - from.y) * ux;
            if (Math.abs(off) <= Math.max(thick(wall), thick(other)) * 0.6)
              hits.push((p.x - from.x) * ux + (p.y - from.y) * uy);
          }
        for (const gap of hits)
          if (gap > 2 && (!best || gap < best.gap)) {
            const point = { x: from.x + ux * gap, y: from.y + uy * gap };
            const near = Math.min(
              distance(point, other.start),
              distance(point, other.end),
            );
            best = {
              gap,
              point,
              corner:
                Math.abs(sine) > Math.hypot(dx, dy) * 0.5 &&
                near <= Math.max(thick(wall), thick(other)),
            };
          }
      }
      if (!best || best.gap > unit * (length < unit ? 1 : 4)) continue;
      const glass =
        thick(wall) >= outer
          ? glazed(
              pixels,
              width,
              height,
              from,
              best.point,
              thick(wall) / 2,
              best.corner,
            )
          : null;
      // Senza vetro disegnato si chiude solo un varco largo quanto una porta.
      if (!glass && best.gap > unit * 1.7) continue;
      wall[end] = best.point;
      const at = (f: number) => ({
        x: from.x + (best.point.x - from.x) * f,
        y: from.y + (best.point.y - from.y) * f,
      });
      const start = glass ? at(glass.start) : from,
        stop = glass ? at(glass.end) : best.point;
      if (
        distance(start, stop) > (glass ? thick(wall) : Math.max(thick(wall), door))
      )
        openings.push({
          start,
          end: stop,
          type: glass ? "window" : "door",
          wallCandidateId: wall.id,
          confidence: 0.5,
          reason: glass
            ? "Vetrata fra due tratti di muro: verificare larghezza."
            : "Passaggio fra due tratti di muro: verificare.",
        });
    }
  }
}
