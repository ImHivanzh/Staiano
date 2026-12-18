import { Vector3 } from "three";
import { segmentBodyDistance, type Body } from "./duct-bodies";
import {
  segmentHitsCeilingSurface,
  type CeilingSurface,
} from "./ceiling-surfaces";

/**
 * Spazio libero davanti a un collare: cammina dalla bocca nella direzione in
 * cui il tubo la lascia. `points` va dalla bocca verso l'interno del percorso.
 * Ritorna i metri liberi e cosa si incontra, oppure null se c'è tutto il posto.
 */
export function collarClearance(
  points: Vector3[],
  needM: number,
  volumes: Array<Body | CeilingSurface>,
  ownIds: ReadonlySet<string>,
): { freeM: number; obstacle: string } | null {
  const mouth = points[0];
  const next = points.find((point) => point.distanceTo(mouth) > 0.02);
  if (!next) return null;
  const direction = next.clone().sub(mouth).normalize();
  const at = new Vector3();
  for (let step = 1; step <= Math.round(needM * 100); step++) {
    at.copy(mouth).addScaledVector(direction, step / 100);
    const body = volumes.find(
      (item) =>
        !ownIds.has(item.deviceId) &&
        !(
          "recessedIds" in item &&
          item.recessedIds?.some((id) => ownIds.has(id))
        ) &&
        item.bounds.distanceToPoint(at) < 0.002 &&
        ("triangles" in item
          ? segmentHitsCeilingSurface(at, at, 0.002, item)
          : segmentBodyDistance(at, at, item) < 1e-8),
    );
    if (body) return { freeM: (step - 1) / 100, obstacle: body.label };
  }
  return null;
}

/** Frase per l'operatore: cosa manca e di quanto spostare. */
export function clearanceHint(
  clearance: { freeM: number; obstacle: string },
  needM: number,
  diameterMm: number,
): string {
  const cm = (value: number) => Math.round(value * 100);
  return `Davanti allo stacco ci sono solo ${cm(clearance.freeM)} cm (${clearance.obstacle}): per un Ø${diameterMm} ne servono ${cm(needM)}. Allontana il plenum di almeno ${cm(needM - clearance.freeM)} cm o ruotalo.`;
}
