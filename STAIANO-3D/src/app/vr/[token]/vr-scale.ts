/**
 * Aritmetica pura della scena VR: scala reale, rotazione a scatti, teletrasporto
 * e recenter. Nessun accesso a three o al DOM, così i conti si provano con vitest.
 */

export type Pose = { x: number; y: number; z: number; yaw: number };
export type Point = { x: number; y: number; z: number };
/** Stanza come arriva da `GET /api/vr/<token>/info`: metri nelle coordinate del GLB. */
export type GuideRoom = { id: string; name: string; x: number; z: number };

/** Scatto di rotazione: 30°. */
export const SNAP_RAD = Math.PI / 6;
/** Altezza di piano assunta per ricavare la scala reale dal modello normalizzato a 1 m. */
export const STOREY_M = 2.7;
/** Occhi del giocatore quando il visore nega `local-floor`. */
export const EYE_M = 1.6;

export const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

/** Angolo in [-π, π). */
export function wrapAngle(angle: number): number {
  const t = angle % (Math.PI * 2);
  if (t >= Math.PI) return t - Math.PI * 2;
  if (t < -Math.PI) return t + Math.PI * 2;
  return t;
}

/** Rotazione a scatti attorno al giocatore: il mondo gira, il corpo resta fermo. */
export function snapTurn(pose: Pose, feet: Point, direction: 1 | -1): Pose {
  const a = direction * SNAP_RAD;
  const dx = pose.x - feet.x;
  const dz = pose.z - feet.z;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return {
    x: feet.x + dx * cos + dz * sin,
    y: pose.y,
    z: feet.z - dx * sin + dz * cos,
    yaw: wrapAngle(pose.yaw + a),
  };
}

/** Il punto toccato finisce sotto i piedi del giocatore. */
export function teleport(pose: Pose, feet: Point, hit: Point): Pose {
  return {
    x: pose.x + feet.x - hit.x,
    y: pose.y + feet.y - hit.y,
    z: pose.z + feet.z - hit.z,
    yaw: pose.yaw,
  };
}

/** Modello centrato davanti al giocatore, con lo sguardo del visore come "avanti". */
export function recenter(feet: Point, yaw: number, distance: number): Pose {
  return {
    x: feet.x - Math.sin(yaw) * distance,
    y: feet.y,
    z: feet.z - Math.cos(yaw) * distance,
    yaw,
  };
}

/**
 * Scala reale del plastico. Il GLB AR è normalizzato a 1 m di lato: l'altezza
 * normalizzata dice quanti piani contiene, e ogni piano vale STOREY_M.
 * Il limite evita che un modello senza pareti diventi un edificio di 500 m.
 */
export function realScale(floors: number, heightM: number): number {
  const storeys = clamp(Number.isFinite(floors) ? Math.round(floors) : 1, 1, 6);
  return clamp((storeys * STOREY_M) / Math.max(heightM, 0.02), 3, 80);
}

/**
 * Scala reale dallo span verticale vero del modello (metri prima della
 * normalizzazione a 1 m, registrato dal bridge): fattore = span / altezza
 * normalizzata del GLB caricato, stesso clamp di `realScale`.
 * Null quando lo span manca o non è valido: il chiamante ripiega sui piani.
 */
export function realScaleFromSpan(
  spanM: number | null | undefined,
  heightM: number,
): number | null {
  if (spanM == null || !Number.isFinite(spanM) || spanM <= 0 || spanM > 200)
    return null;
  return clamp(spanM / Math.max(heightM, 0.02), 3, 80);
}

export function ratioLabel(scale: number): string {
  return `1:${Math.round(scale)}`;
}

/**
 * Punto della stanza in coordinate mondo. Stessa convenzione di `world`:
 * scala uniforme, poi rotazione Y, poi traslazione. `room.x/z` sono metri nelle
 * coordinate del GLB, con l'origine a terra al centro del modello.
 */
export function roomWorldTarget(
  room: Pick<GuideRoom, "x" | "z">,
  modelPosition: Point,
  modelScale: number,
  modelRotationY: number,
): Point {
  const x = room.x * modelScale;
  const z = room.z * modelScale;
  const cos = Math.cos(modelRotationY);
  const sin = Math.sin(modelRotationY);
  return {
    x: modelPosition.x + x * cos + z * sin,
    y: modelPosition.y,
    z: modelPosition.z - x * sin + z * cos,
  };
}
