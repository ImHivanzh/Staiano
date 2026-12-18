type NudgePoint = { x: number; y: number; elevationM: number };

/**
 * Molte collisioni residue sono di pochi centimetri: invece di rifare la
 * ricerca si scosta il tratto che urta. I primi e gli ultimi due punti sono i
 * raccordi ai collari e non si toccano; il tubo sale al massimo 5 cm oltre la
 * quota più alta che aveva. Vince lo scostamento più piccolo che risulta libero.
 */
export function nudgeRoute<T extends NudgePoint>(
  points: T[],
  isClear: (candidate: T[]) => boolean,
): T[] | null {
  const last = points.length - 3;
  if (last < 2) return null;
  const top = Math.max(...points.map((p) => p.elevationM)) + 0.05;
  const directions = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, -1],
    [0, 0, 1],
  ];
  // null = tutto il tratto interno insieme; un indice = solo quella zona.
  const centres: Array<number | null> = [null];
  for (let i = 2; i <= last; i++) centres.push(i);
  for (const step of [0.02, 0.04, 0.08, 0.15, 0.25])
    for (const centre of centres)
      for (const [dx, dy, dz] of directions) {
        const candidate = points.map((point, i) => {
          const weight =
            i < 2 || i > last
              ? 0
              : centre === null
                ? 1
                : Math.max(0, 1 - Math.abs(i - centre) / 3);
          return weight
            ? {
                ...point,
                x: point.x + dx * step * weight,
                y: point.y + dy * step * weight,
                elevationM: Math.min(
                  top,
                  point.elevationM + dz * step * weight,
                ),
              }
            : point;
        });
        if (isClear(candidate)) return candidate;
      }
  return null;
}

const distance = (a: NudgePoint, b: NudgePoint) =>
  Math.hypot(b.x - a.x, b.y - a.y, b.elevationM - a.elevationM);

/**
 * Taglia i giri inutili: sostituisce un tratto con la corda diritta quando è
 * libera, risparmia almeno 10 cm e non è più ripida di circa 30°. I raccordi ai
 * collari (primi e ultimi due punti) restano. null se non c'è nulla da tagliare.
 */
export function shortcutRoute<T extends NudgePoint>(
  points: T[],
  isClear: (candidate: T[]) => boolean,
): T[] | null {
  let route = points;
  for (let i = 1; i < route.length - 3; i++)
    for (let j = route.length - 2; j > i + 1; j--) {
      const a = route[i],
        b = route[j];
      let along = 0;
      for (let k = i; k < j; k++) along += distance(route[k], route[k + 1]);
      if (along - distance(a, b) < 0.1) continue;
      if (
        Math.abs(b.elevationM - a.elevationM) >
        0.6 * Math.hypot(b.x - a.x, b.y - a.y)
      )
        continue;
      const candidate = [...route.slice(0, i + 1), ...route.slice(j)];
      if (!isClear(candidate)) continue;
      route = candidate;
      break;
    }
  return route === points ? null : route;
}
