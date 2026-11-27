/**
 * Un movimento del puntatore senza tasto premuto non sposta la camera: è solo
 * passaggio. Trattarlo come un gesto farebbe lampeggiare la scena fra la resa
 * con occlusione e quella veloce.
 */
export function isSceneGesture(event: Pick<Event, "type"> & { buttons?: number }) {
  return event.type !== "pointermove" || (event.buttons ?? 0) !== 0;
}
