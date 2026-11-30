// Vista interna: sguardo in prima persona col trascinamento del mouse, al posto
// dell'orbita attorno a un target lontano (che non lascia guardare il soffitto).

/** Appena sotto lo zenit: a 90° esatti lo sguardo si ribalterebbe. */
export const INTERIOR_PITCH_LIMIT = Math.PI / 2 - 0.02;

export type InteriorLook = { yaw: number; pitch: number };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** Trascinare in su (dy negativo) guarda in alto, verso destra (dx positivo) gira a destra. */
export function interiorLookFromDrag(
  look: InteriorLook,
  dx: number,
  dy: number,
  sensitivity = 0.0045,
): InteriorLook {
  return {
    yaw: look.yaw - dx * sensitivity,
    pitch: clamp(
      look.pitch - dy * sensitivity,
      -INTERIOR_PITCH_LIMIT,
      INTERIOR_PITCH_LIMIT,
    ),
  };
}

/** Direzione di sguardo in coordinate three (a sguardo orizzontale yaw 0 punta a -Z). */
export function interiorForward(look: InteriorLook): [number, number, number] {
  const flat = Math.cos(look.pitch);
  return [
    -Math.sin(look.yaw) * flat,
    Math.sin(look.pitch),
    -Math.cos(look.yaw) * flat,
  ];
}
