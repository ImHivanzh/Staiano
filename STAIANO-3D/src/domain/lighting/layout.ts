import { bounds, pointInPolygon } from "@/domain/geometry/primitives";
import { roomLabelPoint } from "@/domain/geometry/room-label";
import type { Point } from "@/schemas/project";

const MAX_AXIS = 12;

/**
 * Griglia regolare dentro il poligono con almeno `count` punti. Tra le griglie
 * nx×ny sceglie quella con meno apparecchi in eccesso, interassi più simili tra
 * i due assi e interasse massimo rispettato (se possibile). Punti al centro
 * delle celle: il bordo dista mezzo interasse dal muro.
 */
export function gridLayout(
  polygon: Point[],
  count: number,
  maxSpacingM: number,
): Point[] {
  const box = bounds(polygon);
  const width = box.maxX - box.minX;
  const height = box.maxY - box.minY;
  let best: { points: Point[]; cost: number } | null = null;
  let widest: Point[] = [];
  for (let nx = 1; nx <= MAX_AXIS; nx++) {
    for (let ny = 1; ny <= MAX_AXIS; ny++) {
      const dx = width / nx;
      const dy = height / ny;
      const points: Point[] = [];
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < ny; j++) {
          const point = {
            x: box.minX + (i + 0.5) * dx,
            y: box.minY + (j + 0.5) * dy,
          };
          if (pointInPolygon(point, polygon)) points.push(point);
        }
      if (points.length > widest.length) widest = points;
      if (points.length < count) continue;
      const spacing = Math.max(dx, dy);
      const cost =
        (points.length - count) / count +
        Math.abs(Math.log(dx / dy)) +
        (spacing > maxSpacingM ? 10 * (spacing / maxSpacingM - 1) + 1 : 0);
      if (!best || cost < best.cost) best = { points, cost };
    }
  }
  const chosen = best?.points ?? widest;
  return chosen.length ? chosen : [roomLabelPoint(polygon)];
}
