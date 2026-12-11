/**
 * Testi e geometria della guida di navigazione 3D. Modulo puro, così la
 * didascalia contestuale e la bussola si provano senza WebGL.
 */
export type ViewerMode = "perspective" | "interior" | "top";

export function viewerMode(mode: {
  interior: boolean;
  top: boolean;
}): ViewerMode {
  if (mode.top) return "top";
  return mode.interior ? "interior" : "perspective";
}

export function viewerModeLabel(mode: ViewerMode) {
  return mode === "top"
    ? "Vista dall'alto"
    : mode === "interior"
      ? "Vista interna"
      : "Vista prospettiva";
}

/** Riga sempre visibile accanto alla bussola: cambia con la modalità. */
export function navigationHint(mode: ViewerMode, coarsePointer: boolean) {
  if (coarsePointer)
    return mode === "interior"
      ? "Un dito: guarda intorno · due dita: avanti/indietro"
      : mode === "top"
        ? "Un dito: sposta la pianta · pizzica: zoom"
        : "Un dito: orbita · due dita: sposta · pizzica: zoom";
  return mode === "interior"
    ? "Trascina o frecce: guarda intorno · WASD: cammina · rotella: avanti/indietro"
    : mode === "top"
      ? "Trascina: sposta la pianta · rotella: zoom · clic: seleziona"
      : "Trascina: orbita · destro: sposta · rotella: zoom · WASD: muovi";
}

/** Righe del pannello esteso, nella lingua del prodotto. */
export function navigationRows(mode: ViewerMode, coarsePointer: boolean) {
  const common = [
    { keys: "L", action: "accendi/spegni le luci interne" },
    {
      keys: "F4",
      action: "anteprima del render — secondo F4: render completo",
    },
  ];
  if (coarsePointer)
    return mode === "interior"
      ? [
          { keys: "Un dito", action: "guarda intorno" },
          { keys: "Due dita", action: "avanti e indietro" },
          ...common,
        ]
      : [
          { keys: "Un dito", action: "orbita o sposta" },
          { keys: "Due dita", action: "sposta la scena" },
          { keys: "Pizzica", action: "zoom" },
          ...common,
        ];
  if (mode === "interior")
    return [
      { keys: "Trascina", action: "guarda intorno" },
      { keys: "Frecce", action: "ruota in asse e guarda il soffitto" },
      { keys: "WASD", action: "cammina · Shift per correre" },
      { keys: "Rotella", action: "avanti e indietro" },
      { keys: "Q / E", action: "sali e scendi di quota" },
      { keys: "1 / 2 / 3", action: "prospettiva, interna, dall'alto" },
      ...common,
    ];
  if (mode === "top")
    return [
      { keys: "Trascina", action: "sposta la pianta" },
      { keys: "Rotella", action: "zoom" },
      { keys: "Clic", action: "seleziona" },
      { keys: "1 / 2 / 3", action: "prospettiva, interna, dall'alto" },
      ...common,
    ];
  return [
    { keys: "Trascina", action: "orbita" },
    { keys: "Tasto destro", action: "sposta" },
    { keys: "Rotella", action: "zoom" },
    { keys: "WASD", action: "muoviti · Shift per accelerare" },
    { keys: "1 / 2 / 3", action: "prospettiva, interna, dall'alto" },
    ...common,
  ];
}

/**
 * Direzione della camera nel piano: 0° = nord (-Z), 90° = est (+X).
 * Con lo sguardo verticale (dall'alto) il nord resta 0.
 */
export function cameraHeading(forward: readonly [number, number, number]) {
  // Sguardo verticale: il nord resta in alto, non a 180° per colpa di atan2(+0, -0).
  if (Math.hypot(forward[0], forward[2]) < 1e-6) return 0;
  const degrees = (Math.atan2(forward[0], -forward[2]) * 180) / Math.PI;
  return (degrees + 360) % 360;
}
