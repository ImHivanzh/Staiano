/** Famiglia di ambiente dedotta da nome e destinazione: serve solo a colorare viste e planimetria. */
export const roomTones = [
  "living",
  "bedroom",
  "kitchen",
  "bath",
  "study",
  "passage",
  "service",
  "outdoor",
  "other",
] as const;
export type RoomTone = (typeof roomTones)[number];

const patterns: [RoomTone, RegExp][] = [
  // Famiglie specifiche prima: "Bagno-soggiorno" resta bagno, non soggiorno.
  // "antibagno" e "bagno di servizio" restano bagno: la regola precede corridoio/servizi.
  ["bath", /bagn|wc|serviz|lavander|lavandin|doccia|spogliatoio|bath|toilet/],
  // "cabina armadio" non è una camera: la regola corridoio la intercetta prima di "armadio".
  ["bedroom", /camer|letto|notte|suite|mansarda|bedroom|bed room/],
  ["study", /studio|uffici|lavoro|biblioteca|office/],
  [
    "passage",
    /corridoi|ingress|disimpegn|atrio|scala|scale|\bvano\b|ripostigli|guardaroba|armadi|cabina|tunnel|hall|corridor|stair/,
  ],
  ["outdoor", /veranda|terrazz|balcon|patio|terrace|balcony/],
  // "mansarda" è abitabile (camera); "sottotetto" e "soffitta" restano locali di servizio.
  [
    "service",
    /garage|autorimess|cantina|locale tecnic|centrale termic|sottotetto|soffitta|archivio|deposito|magazzino|tecnico|technical/,
  ],
  // Living prima di cucina: "Salone-Cucina" è soggiorno; "sala da pranzo"
  // contiene "pranzo" ma va letta come soggiorno.
  ["living", /sala da pranzo|tinello|salone|soggiorno/],
  ["kitchen", /cucin|cottura|pranzo|kitchen/],
  ["living", /soggiorn|salotto|sala|living|lounge|giorno|taverna/],
];

export function roomTone(name: string, usage = ""): RoomTone {
  const text = `${name} ${usage}`.toLowerCase();
  return patterns.find(([, pattern]) => pattern.test(text))?.[0] ?? "other";
}

/** Colore pieno (puntini, indicatori) e tinta chiara (riempimento della pianta). */
export const roomToneColors: Record<RoomTone, { solid: string; soft: string }> =
  {
    living: { solid: "#d98a3d", soft: "#fbf0e2" },
    bedroom: { solid: "#7a6bc4", soft: "#f0edfa" },
    kitchen: { solid: "#d4614d", soft: "#fbebe7" },
    bath: { solid: "#2f9bb5", soft: "#e6f4f8" },
    study: { solid: "#3f8f6b", soft: "#e8f4ee" },
    passage: { solid: "#8a97a4", soft: "#f1f3f5" },
    service: { solid: "#7d8471", soft: "#f2f3ee" },
    outdoor: { solid: "#5f9e4a", soft: "#eef6e9" },
    other: { solid: "#6b7f95", soft: "#eff3f7" },
  };

const parseHex = (hex: string) => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

const toHex = (rgb: number[]) =>
  `#${rgb
    .map((channel) =>
      Math.round(Math.min(255, Math.max(0, channel)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

const mix = (from: string, to: string, weight: number) => {
  const a = parseHex(from);
  const b = parseHex(to);
  return toHex(a.map((channel, i) => channel + (b[i] - channel) * weight));
};

/**
 * Colore di una stanza fra le omonime: `occurrence` è l'indice 0,1,2…
 * Alterna scurimento e schiarimento della stessa tinta, restando nella famiglia.
 */
export function roomToneShade(
  name: string,
  usage = "",
  occurrence = 0,
): { solid: string; soft: string } {
  const base = roomToneColors[roomTone(name, usage)];
  const level = Math.min(Math.max(occurrence, 0), 6);
  if (!level) return base;
  const pair = Math.ceil(level / 2);
  const darker = level % 2 === 1;
  const solid = mix(
    base.solid,
    darker ? "#0b1220" : "#ffffff",
    (darker ? 0.18 : 0.16) * pair,
  );
  return { solid, soft: mix(base.soft, solid, Math.min(0.15 + level * 0.1, 0.6)) };
}

/** Colori dell'intero elenco stanze: le omonime si distinguono, le altre tengono la tinta base. */
export function roomTonePalette(
  rooms: readonly { id: string; name: string; usage?: string }[],
): Map<string, { solid: string; soft: string }> {
  const seen = new Map<string, number>();
  const colors = new Map<string, { solid: string; soft: string }>();
  for (const room of rooms) {
    const key = room.name.trim().toLowerCase();
    const occurrence = seen.get(key) ?? 0;
    seen.set(key, occurrence + 1);
    colors.set(room.id, roomToneShade(room.name, room.usage, occurrence));
  }
  return colors;
}
