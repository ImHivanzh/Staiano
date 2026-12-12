export type CollisionLabelDesired = {
  x: number;
  y: number;
  width: number;
  height: number;
};

const GAP = 6;

function overlaps(
  x: number,
  y: number,
  width: number,
  height: number,
  other: CollisionLabelDesired & { x: number; y: number },
) {
  return (
    x < other.x + other.width &&
    x + width > other.x &&
    y < other.y + other.height &&
    y + height > other.y
  );
}

/**
 * Dispone le etichette di collisione senza sovrapposizioni: in ordine di
 * posizione desiderata (y, poi x; a parità resta l'ordine di ingresso),
 * ogni etichetta scende sotto quelle già piazzate che la coprono; se così
 * esce dal viewport prova sopra il punto di ancoraggio, risalendo.
 * Funzione pura della posizione desiderata: nessun accumulo tra i frame.
 */
export function stackCollisionLabels(
  rects: readonly CollisionLabelDesired[],
  viewportWidth: number,
  viewportHeight: number,
): Array<{ x: number; y: number }> {
  const order = rects
    .map((rect, index) => ({ rect, index }))
    .sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
  const placed: Array<CollisionLabelDesired & { x: number; y: number }> = [];
  const result: Array<{ x: number; y: number }> = new Array(rects.length);
  for (const { rect, index } of order) {
    const width = Math.max(0, rect.width);
    const height = Math.max(0, rect.height);
    const x = Math.min(
      Math.max(0, rect.x),
      Math.max(0, viewportWidth - width),
    );
    let y = Math.min(
      Math.max(0, rect.y),
      Math.max(0, viewportHeight - height),
    );
    let hit = placed.find((p) => overlaps(x, y, width, height, p));
    while (hit) {
      y = hit.y + hit.height + GAP;
      hit = placed.find((p) => overlaps(x, y, width, height, p));
    }
    if (y + height > viewportHeight) {
      y = Math.max(0, rect.y - height - 16);
      hit = placed.find((p) => overlaps(x, y, width, height, p));
      while (hit) {
        y = hit.y - height - GAP;
        if (y < 0) {
          y = 0;
          break;
        }
        hit = placed.find((p) => overlaps(x, y, width, height, p));
      }
    }
    placed.push({ x, y, width, height });
    result[index] = { x, y };
  }
  return result;
}
