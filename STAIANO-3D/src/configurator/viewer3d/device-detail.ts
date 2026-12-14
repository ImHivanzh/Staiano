import type { Project } from "@/schemas/project";
import type { RadiatorVariant } from "@/domain/catalogs/radiator-schema";
import {
  TOWEL_PROFILES,
  type TowelProfile,
} from "@/domain/catalogs/towel-profiles";
import { globalSectionFor } from "@/domain/catalogs/global-sections";
import { radiatorSectionFor } from "@/domain/catalogs/radiator-sections";
import { radiatorProductAtVersion } from "@/domain/catalogs/radiators";
import { zehnderSectionFor } from "@/domain/catalogs/zehnder-sections";
export { linearTerminalSlots } from "@/domain/air-terminals/geometry";

export type DetailPart = {
  position: [number, number, number];
  scale: [number, number, number];
  rotation?: [number, number, number];
};
export type RadiatorDetail = {
  tubes: DetailPart[];
  caps: DetailPart[];
  sections: DetailPart[];
  bars: DetailPart[];
  headers: DetailPart[];
  fins: DetailPart[];
  plugs: DetailPart[];
  mirrors: DetailPart[];
};

/**
 * Backing nero di una feritoia slot-only. A parete: faccia 15 mm dietro la
 * faccia del corpo (oltre la lastra frontale 12,5 mm: ombra di gola) e
 * allargato 15 mm per lato, così in obliquo la parallasse non esce dal backing.
 * A soffitto: faccia 8,5 mm dietro la faccia del corpo, cioè 10 mm sotto il
 * piano del controsoffitto con l'offset di posa da 1,5 mm (DeviceMeshes), e
 * +30 mm per lato in lunghezza e larghezza, così il foro resta pieno di nero.
 */
export function slotOnlyBacking(
  slot: DetailPart,
  bodyDepthM: number,
  ceiling: boolean,
  ceilingRecessM = 0.007,
): DetailPart {
  const frontFace = bodyDepthM / 2 - (ceiling ? 0.0015 + ceilingRecessM : 0.015);
  const grow = ceiling ? 0.06 : 0.03;
  return {
    position: [slot.position[0], slot.position[1], frontFace - 0.01],
    scale: [slot.scale[0] + grow, slot.scale[1] + grow, 0.02],
  };
}

/** Quattro spallette della gola EDLS: dall'apertura nel soffitto al fondo incassato. */
export function slotOnlyCeilingWalls(slot: DetailPart, bodyDepthM: number, recessM = 0.007): DetailPart[] {
  const thickness = 0.001;
  // Il gruppo della bocchetta è traslato di -1,5 mm rispetto al piano.
  const ceiling = bodyDepthM / 2 - 0.0015;
  const backingFace = slotOnlyBacking(slot, bodyDepthM, true, recessM).position[2] + 0.01;
  // Piccola sovrapposizione col fondo e con il bordo del foro, senza facce
  // complanari al piano orizzontale del cartongesso.
  const back = backingFace - 0.001;
  const front = ceiling + 0.0005;
  const z = (back + front) / 2;
  const depth = front - back;
  const [x, y] = slot.position;
  const [width, height] = slot.scale;
  return [
    { position: [x, y - height / 2 - thickness / 2, z], scale: [width + thickness * 2, thickness, depth] },
    { position: [x, y + height / 2 + thickness / 2, z], scale: [width + thickness * 2, thickness, depth] },
    { position: [x - width / 2 - thickness / 2, y, z], scale: [thickness, height, depth] },
    { position: [x + width / 2 + thickness / 2, y, z], scale: [thickness, height, depth] },
  ];
}

/** Garda's reversible collector pair is shown on the right in its standard installation. */
export function radiatorConnectionXs(
  item: Pick<
    Project["radiators"][number],
    "widthMm" | "manufacturer" | "family"
  >,
  variant: RadiatorVariant | null,
): [number, number] {
  const edge = Math.max(0, item.widthMm / 2000 - 0.025);
  if (
    variant?.manufacturer === "Lazzarini" &&
    item.manufacturer === "Lazzarini" &&
    variant.family.startsWith("Garda ") &&
    item.family === variant.family &&
    item.widthMm === variant.pitchMm
  )
    return [edge - variant.interaxisMm / 1000, edge];
  // Empoli scheda p.2: coppia centrale 50 mm (N3) sotto lo specchio, oltre ai laterali N1.
  if (
    variant?.manufacturer === "Lazzarini" &&
    item.manufacturer === "Lazzarini" &&
    variant.family.startsWith("Empoli ") &&
    item.family === variant.family &&
    item.widthMm === variant.pitchMm
  )
    return [-0.025, 0.025];
  // Coppia di collettori Cordivari (Federica SX): le valvole stanno sotto i due collettori.
  const pair =
    item.manufacturer === "Cordivari" && variant?.manufacturer === "Cordivari"
      ? TOWEL_PROFILES[item.family]?.collectorPair
      : undefined;
  if (pair && variant?.family === item.family) {
    const first =
      (pair.side === "left" ? -item.widthMm / 2000 : item.widthMm / 2000) +
      (pair.side === "left" ? 1 : -1) * (pair.firstCenterMm / 1000);
    const second = first + (pair.side === "left" ? 1 : -1) * (pair.interaxisMm / 1000);
    return pair.side === "left" ? [first, second] : [second, first];
  }
  return [-edge, edge];
}

export type RadiatorHardwareStub = {
  x: number;
  y: number;
  z: number;
  radius: number;
  length: number;
  axis: "x" | "y" | "z";
  materialIndex: number;
  segments: number;
  castShadow: boolean;
};

type HdweItem = Pick<
  Project["radiators"][number],
  "widthMm" | "heightMm" | "depthMm" | "elements" | "manufacturer" | "family"
> &
  Partial<
    Pick<Project["radiators"][number], "productId" | "catalogVersion">
  >;

/** Ardesia/Charleston hanno le porte laterali assiali sui collettori: niente stub verticale frontale. */
export function hasAxialRadiatorConnections(
  item: HdweItem,
  variant: RadiatorVariant | null,
): boolean {
  if (radiatorSectionFor(item, variant) || zehnderSectionFor(item, variant))
    return true;
  const variantFamily = variant?.family ?? "";
  if (
    item.manufacturer === "Cordivari" &&
    (/^Ardesia [2-6] colonne$/.test(item.family) ||
      /^Ardesia [2-6] colonne$/.test(variantFamily))
  )
    return true;
  if (
    item.manufacturer === "Zehnder" &&
    (/^Charleston \d+ colonne$/.test(item.family) ||
      variantFamily.startsWith("Charleston "))
  )
    return true;
  return false;
}

/** Step Global [offset dalla faccia, lunghezza, raggio] riusati anche dagli stub assiali Ardesia/Charleston. */
const AXIAL_SEGMENTS = [
  [0.006, 0.012, 0.016],
  [0.027, 0.03, 0.0125],
  [0.051, 0.018, 0.02],
] as const;

function axialStubs(
  faceAbsM: number,
  y: number,
): RadiatorHardwareStub[] {
  const stubs: RadiatorHardwareStub[] = [];
  for (const [side, materialIndex] of [
    [-1, 0],
    [1, 1],
  ] as const)
    for (const [offset, length, radius] of AXIAL_SEGMENTS)
      stubs.push({
        x: side * (faceAbsM + offset),
        y,
        z: 0,
        radius,
        length,
        axis: "x",
        materialIndex,
        segments: 24,
        castShadow: true,
      });
  return stubs;
}

/**
 * Stub valvola/detentore (metri, origine al centro del corpo). Global e generico
 * conservano le posizioni storiche; Ardesia/Charleston solo assiali a z=0
 * all'altezza del collettore inferiore, sporgenti dalla faccia del corpo.
 */
export function radiatorHardwareStubs(
  item: HdweItem,
  variant?: RadiatorVariant | null,
): RadiatorHardwareStub[] {
  const resolved =
    variant === undefined
      ? radiatorProductAtVersion(
          item.productId ?? "",
          item.catalogVersion ?? "",
        )
      : variant;
  const h = item.heightMm / 1000;
  const depth = item.depthMm / 1000;
  const globalSection = globalSectionFor(item, resolved);
  if (globalSection) {
    const z = Math.min(depth / 2 - 0.0325, 0.04);
    const y = -h / 2 + globalSection.connectionAboveBottomM;
    return [
      ...axialStubs(item.widthMm / 2000, y).map((s) => ({ ...s, z })),
      // Tappo cieco assiale in alto a sinistra (kit scheda A020/A089), opposto allo sfiato.
      {
        x: -(item.widthMm / 2000 + 0.006),
        y: h / 2 - globalSection.connectionAboveBottomM,
        z,
        radius: 0.016,
        length: 0.012,
        axis: "x",
        materialIndex: 0,
        segments: 24,
        castShadow: true,
      },
      {
        x: item.widthMm / 2000 - 0.04,
        y: h / 2 + 0.004,
        z: 0,
        radius: 0.01,
        length: 0.016,
        axis: "y",
        materialIndex: 0,
        segments: 16,
        castShadow: false,
      },
    ];
  }
  if (hasAxialRadiatorConnections(item, resolved)) {
    const ardesiaSection = radiatorSectionFor(item, resolved);
    const zehnderSection = ardesiaSection
      ? null
      : zehnderSectionFor(item, resolved);
    const glb = ardesiaSection ?? zehnderSection;
    const connectionAboveBottomM = ardesiaSection
      ? ardesiaSection.connectionOffsetMm / 2000
      : zehnderSection
        ? zehnderSection.connectionAboveBottomM
        : resolved
          ? (item.heightMm - resolved.interaxisMm) / 2000
          : /^Charleston 2\b/.test(item.family)
            ? 0.029
            : item.manufacturer === "Zehnder"
              ? 0.033
              : 0.028;
    // GLB: faccia a ±n·passo/2; schizzo: faccia di catalogo ±larghezza/2.
    const faceAbsM = glb
      ? (item.elements * (resolved?.pitchMm ?? 46)) / 2000
      : item.widthMm / 2000;
    return axialStubs(faceAbsM, -h / 2 + connectionAboveBottomM);
  }
  const z =
    item.manufacturer === "Lazzarini" && item.family.startsWith("Garda ")
      ? 0
      : item.manufacturer === "Cordivari" && item.family === "Federica"
        ? -0.019
        : Math.min(depth / 2, 0.04);
  const stubs: RadiatorHardwareStub[] = [];
  radiatorConnectionXs(item, resolved).forEach((x, materialIndex) => {
    const side = x >= 0 ? 1 : -1;
    stubs.push(
      {
        x,
        y: -h / 2 + 0.008,
        z,
        radius: 0.017,
        length: 0.045,
        axis: "y",
        materialIndex,
        segments: 16,
        castShadow: true,
      },
      {
        x: x + side * 0.018,
        y: -h / 2 + 0.012,
        z,
        radius: 0.011,
        length: 0.035,
        axis: "x",
        materialIndex,
        segments: 12,
        castShadow: true,
      },
    );
  });
  // Garda scheda p.2: 4×1/2" — coppia bassa In/Out + sfiato/tappo in asse ai collettori in alto.
  if (
    resolved?.manufacturer === "Lazzarini" &&
    item.manufacturer === "Lazzarini" &&
    resolved.family.startsWith("Garda ") &&
    item.family === resolved.family &&
    item.widthMm === resolved.pitchMm
  ) {
    radiatorConnectionXs(item, resolved).forEach((x, materialIndex) => {
      const side = x >= 0 ? 1 : -1;
      stubs.push(
        {
          x,
          y: h / 2 - 0.008,
          z,
          radius: 0.017,
          length: 0.045,
          axis: "y",
          materialIndex,
          segments: 16,
          castShadow: true,
        },
        {
          x: x + side * 0.018,
          y: h / 2 - 0.012,
          z,
          radius: 0.011,
          length: 0.035,
          axis: "x",
          materialIndex,
          segments: 12,
          castShadow: true,
        },
      );
    });
  }
  return stubs;
}

/** Scaldasalviette Cordivari: profili di collettore e barra dalle schede tecniche. */
function towelProfileDetail(
  profile: TowelProfile,
  w: number,
  h: number,
  d: number,
  result: RadiatorDetail,
) {
  if (profile.collectorPair && profile.tubeGroups) {
    // Layout misurato da OBJ (Federica SX): collettori piatti a coppia su un lato,
    // tubi orizzontali a gruppi davanti, tangenti ai collettori. Corpo centrato in z.
    const collectorR = profile.collector.widthMm / 2000;
    const collectorRD = profile.collector.depthMm / 2000;
    const tubeR = profile.bar.heightMm / 2000;
    const tubeRD = profile.bar.depthMm / 2000;
    const frontOffset = profile.tubeGroups.frontOffsetMm / 1000;
    // Centro del corpo a metà tra retro dei collettori e fronte dei tubi.
    const shift = -(-collectorRD + frontOffset + tubeRD) / 2;
    const collectorCenterZ = shift;
    const tubeCenterZ = collectorCenterZ + frontOffset;
    const pair = profile.collectorPair;
    const anchor =
      (pair.side === "left" ? -w / 2 : w / 2) +
      (pair.side === "left" ? 1 : -1) * (pair.firstCenterMm / 1000);
    const xs = [
      anchor,
      anchor + (pair.side === "left" ? 1 : -1) * (pair.interaxisMm / 1000),
    ];
    for (const x of xs)
      // Estremità piatte a y=±H/2: un solo cilindro chiuso, niente calotte.
      result.tubes.push({
        position: [x, 0, collectorCenterZ],
        scale: [collectorR, h, collectorRD],
      });
    const groups = profile.tubeGroups;
    // Ultimo centro alla stessa distanza dal bordo superiore del primo da quello inferiore.
    const groupCount = Math.max(
      1,
      Math.round(
        (h * 1000 -
          2 * groups.firstCenterMm -
          (groups.groupSize - 1) * groups.intraPitchMm) /
          groups.groupModuleMm,
      ) + 1,
    );
    for (let g = 0; g < groupCount; g++)
      for (let i = 0; i < groups.groupSize; i++) {
        const centerMm =
          groups.firstCenterMm +
          g * groups.groupModuleMm +
          i * groups.intraPitchMm;
        if (centerMm > h * 1000) continue;
        result.tubes.push({
          position: [0, -h / 2 + centerMm / 1000, tubeCenterZ],
          scale: [tubeR, w, tubeRD],
          rotation: [0, 0, Math.PI / 2],
        });
      }
    return;
  }
  if (profile.layout) {
    // Griglia slot misurata da OBJ: passo e gap a fasce dal descrittore layout.
    const layout = profile.layout;
    const heightMm = h * 1000;
    const slotCount = Math.max(
      1,
      layout.firstCenterMm === undefined
        ? Math.round(heightMm / layout.pitchMm)
        : Math.round((heightMm - 2 * layout.firstCenterMm) / layout.pitchMm) + 1,
    );
    const marginMm =
      layout.firstCenterMm ??
      (heightMm - (slotCount - 1) * layout.pitchMm) / 2;
    const omitted = new Set<number>();
    const gaps = layout.gaps;
    if (gaps) {
      const gapStarts = (): number[] => {
        if (gaps.atFraction !== undefined) {
          const start =
            Math.floor(slotCount * gaps.atFraction) -
            Math.floor(gaps.slots / 2);
          return start >= 0 && start < slotCount ? [start] : [];
        }
        const bands =
          gaps.bands ??
          (gaps.bandModuleMm
            ? Math.max(1, Math.round(heightMm / gaps.bandModuleMm))
            : undefined);
        const period =
          gaps.periodSlots ??
          (bands
            ? Math.floor(slotCount / bands) + (gaps.periodAdjustSlots ?? 0)
            : 0);
        if (period < 1) return [];
        const maxGaps = gaps.periodSlots ? Infinity : Math.max(0, (bands ?? 1) - 1);
        let start = gaps.firstSlot ?? period - gaps.slots;
        let step = period;
        let prevEnd = -Infinity;
        const starts: number[] = [];
        while (start < slotCount && starts.length < maxGaps) {
          if (step < 1) break;
          let s = start;
          const far = slotCount - (s + gaps.slots);
          if (gaps.minFarBars !== undefined && far < gaps.minFarBars)
            s -= gaps.minFarBars - far;
          if (s <= prevEnd || s + gaps.slots >= slotCount || s < 0) break;
          starts.push(s);
          prevEnd = s + gaps.slots;
          start = s + step;
          step = Math.max(
            step + (gaps.periodDeltaSlots ?? 0),
            gaps.periodMinSlots ?? 1,
          );
        }
        return starts;
      };
      for (const start of gapStarts())
        for (let k = start; k < start + gaps.slots; k++) {
          const slot =
            gaps.anchor === "top" && gaps.atFraction === undefined
              ? slotCount - 1 - k
              : k;
          if (slot >= 0 && slot < slotCount) omitted.add(slot);
        }
    }
    const collectorW = Math.min(profile.collector.widthMm / 1000, w);
    const collectorD = Math.min(profile.collector.depthMm / 1000, d);
    const barH = Math.min(profile.bar.heightMm / 1000, h);
    const barD = Math.min(profile.bar.depthMm / 1000, d);
    const requestedOffset = (layout.frontOffsetMm ?? 0) / 1000;
    // Offset limitato all'involucro: con la profondità misurata il corpo riempie d.
    const maxOffset = profile.double
      ? Math.max(0, (d - barD) / 2)
      : Math.max(0, d - (collectorD + barD) / 2);
    const offset = Math.min(requestedOffset, maxOffset);
    const barZs = profile.double ? [-offset, offset] : [offset];
    const zMin = Math.min(-collectorD / 2, ...barZs.map((z) => z - barD / 2));
    const zMax = Math.max(collectorD / 2, ...barZs.map((z) => z + barD / 2));
    const shift = -(zMin + zMax) / 2;
    const collectorZ = shift;
    const x = w / 2 - collectorW / 2;
    for (const side of [-1, 1]) {
      if (profile.collector.shape === "box") {
        result.sections.push({
          position: [side * x, 0, collectorZ],
          scale: [collectorW, h - 0.004, collectorD],
        });
        continue;
      }
      const capY = Math.min(collectorW / 2, h / 2);
      result.tubes.push({
        position: [side * x, 0, collectorZ],
        scale: [collectorW / 2, Math.max(0, h - 2 * capY), collectorD / 2],
      });
      for (const y of [-h / 2 + capY, h / 2 - capY])
        result.caps.push({
          position: [side * x, y, collectorZ],
          scale: [collectorW / 2, capY, collectorD / 2],
        });
    }
    const barLength = Math.max(0, w - collectorW);
    for (let i = 0; i < slotCount; i++) {
      if (omitted.has(i)) continue;
      const y = -h / 2 + (marginMm + i * layout.pitchMm) / 1000;
      for (const z of barZs) {
        if (profile.bar.shape === "round")
          result.tubes.push({
            position: [0, y, collectorZ + z],
            scale: [barH / 2, barLength, barD / 2],
            rotation: [0, 0, Math.PI / 2],
          });
        else
          result.bars.push({
            position: [0, y, collectorZ + z],
            scale: [barLength, barH, barD],
          });
      }
    }
    return;
  }
  const collectorW = Math.min(profile.collector.widthMm / 1000, w);
  const collectorD = Math.min(profile.collector.depthMm / 1000, d);
  const barH = Math.min(profile.bar.heightMm / 1000, h);
  const barD = Math.min(profile.bar.depthMm / 1000, d);
  const x = w / 2 - collectorW / 2;
  for (const side of [-1, 1]) {
    if (profile.collector.shape === "box") {
      result.sections.push({
        position: [side * x, 0, 0],
        scale: [collectorW, h - 0.004, collectorD],
      });
      continue;
    }
    const capY = Math.min(collectorW / 2, h / 2);
    result.tubes.push({
      position: [side * x, 0, 0],
      scale: [collectorW / 2, Math.max(0, h - 2 * capY), collectorD / 2],
    });
    for (const y of [-h / 2 + capY, h / 2 - capY])
      result.caps.push({
        position: [side * x, y, 0],
        scale: [collectorW / 2, capY, collectorD / 2],
      });
  }
  const barLength = Math.max(0, w - collectorW);
  const bands = Math.max(1, profile.bands);
  const bandGap = bands > 1 ? 0.05 : 0;
  const margin = Math.max(0.025, barH / 2 + 0.01);
  // Sui prodotti corti le fasce effettive sono meno di quelle del profilo: non si sottraggono
  // interstizi che poi non verrebbero usati.
  const provisionalUsable = Math.max(0, h - 2 * margin - bandGap * (bands - 1));
  const provisionalCount = Math.max(
    2,
    Math.round(provisionalUsable / (profile.pitchMm / 1000)) + 1,
  );
  const usedBands = Math.min(bands, provisionalCount);
  const usable = Math.max(0, h - 2 * margin - bandGap * (usedBands - 1));
  const barCount = Math.max(
    2,
    Math.round(usable / (profile.pitchMm / 1000)) + 1,
  );
  const bandCount = Math.min(usedBands, barCount);
  const spacing = usable / (barCount - 1);
  // Due file: se la profondità di catalogo non basta si assottigliano le barre, senza
  // sovrapporle e senza uscire dall'ingombro.
  const rowDepth = profile.double
    ? Math.min(barD, Math.max(0, (d - 0.004) / 2))
    : barD;
  const rowZ = profile.double ? rowDepth / 2 + 0.002 : 0;
  const zs = profile.double ? [-rowZ, rowZ] : [0];
  for (let i = 0; i < barCount; i++) {
    const y =
      -h / 2 +
      margin +
      i * spacing +
      Math.floor((i * bandCount) / barCount) * bandGap;
    for (const z of zs) {
      if (profile.bar.shape === "round")
        result.tubes.push({
          position: [0, y, z],
          scale: [barH / 2, barLength, rowDepth / 2],
          rotation: [0, 0, Math.PI / 2],
        });
      else
        result.bars.push({
          position: [0, y, z],
          scale: [barLength, barH, rowDepth],
        });
    }
  }
}

/** Rosy Mirror: barre verticali 50×10, collettori Ø38 e specchio centrale. */
function rosyMirrorDetail(
  w: number,
  h: number,
  d: number,
  result: RadiatorDetail,
) {
  const collectorR = Math.min(0.019, d / 2, h / 2);
  const barW = Math.min(0.05, w);
  const barD = Math.min(0.01, d);
  const count = Math.max(2, Math.round(w / 0.056));
  const pitch = w / count;
  for (let i = 0; i < count; i++)
    result.bars.push({
      position: [(i - (count - 1) / 2) * pitch, 0, 0],
      scale: [barW, Math.max(0, h - 2 * collectorR), barD],
    });
  for (const y of [-h / 2 + collectorR, h / 2 - collectorR])
    result.headers.push({
      position: [0, y, 0],
      scale: [collectorR, w, collectorR],
      rotation: [0, 0, Math.PI / 2],
    });
  // shortcut: specchio centrale largo 180 mm (letto dalla foto); le varianti laterali MD50/MS50 non sono selezionabili nel progetto.
  result.mirrors.push({
    position: [0, 0, d / 2 - 0.002],
    scale: [Math.min(0.18, w * 0.4), Math.max(0, h - 0.12), 1],
  });
}

/** Visual construction only. Installed catalogue dimensions remain authoritative. */
export function radiatorDetail(
  radiator: Pick<
    Project["radiators"][number],
    "widthMm" | "heightMm" | "depthMm" | "elements" | "manufacturer" | "family"
  >,
  variant: RadiatorVariant | null,
): RadiatorDetail {
  const w = radiator.widthMm / 1000,
    h = radiator.heightMm / 1000,
    d = radiator.depthMm / 1000,
    count = radiator.elements,
    pitch = Math.min(
      variant?.pitchMm ? variant.pitchMm / 1000 : w / count,
      w / count,
    ),
    result: RadiatorDetail = {
      tubes: [],
      caps: [],
      sections: [],
      bars: [],
      headers: [],
      fins: [],
      plugs: [],
      mirrors: [],
    };
  if (
    radiator.manufacturer === "Cordivari" &&
    radiator.family === "Rosy Mirror"
  ) {
    rosyMirrorDetail(w, h, d, result);
    return result;
  }
  if (variant?.construction === "fixed") {
    const nova =
      variant.manufacturer === "Zehnder"
        ? variant.code?.match(/^ZNV(LV|V|L)?-\d{3}-(\d{3})-/)
        : null;
    if (nova) {
      const profiles = Number(nova[2]);
      const double = nova[1] === "V" || nova[1] === "LV";
      const finned = nova[1] === "L" || nova[1] === "LV";
      const profileWidth = Math.min(0.07, (w - 0.004) / profiles);
      const profileDepth = Math.min(0.008, d / 4);
      const rows = double
        ? [d / 2 - profileDepth / 2, -d / 2 + profileDepth / 2]
        : [d / 2 - profileDepth / 2];
      for (const z of rows) {
        for (let i = 0; i < profiles; i++)
          result.sections.push({
            position: [
              (i / (profiles - 1) - 0.5) * (w - profileWidth - 0.004),
              0,
              z,
            ],
            scale: [profileWidth, h - 0.004, profileDepth],
          });
      }
      for (const y of [-h / 2 + 0.019, h / 2 - 0.019])
        result.headers.push({
          position: [0, y, 0],
          scale: [Math.min(0.019, d / 2), w, Math.min(0.019, d / 2)],
          rotation: [0, 0, Math.PI / 2],
        });
      if (finned)
        for (let i = 0; i < profiles * 4; i++)
          result.fins.push({
            position: [
              ((i + 0.5) / (profiles * 4) - 0.5) * w,
              0,
              -profileDepth / 2,
            ],
            scale: [0.001, h - 0.08, Math.max(0.001, d - profileDepth * 2)],
          });
      return result;
    }
    const garda =
      variant.manufacturer === "Lazzarini" &&
      variant.family.startsWith("Garda ");
    const sanremo =
      variant.manufacturer === "Lazzarini" &&
      variant.family.startsWith("Sanremo ");
    const barCounts: Record<number, number> = garda
      ? { 700: 17, 1132: 25, 1708: 35 }
      : { 690: 14, 803: 17, 1110: 22, 1230: 25, 1420: 28, 1703: 35 };
    const bars = barCounts[variant.heightMm];
    if ((garda || sanremo) && bars) {
      const radius = garda ? 0.0175 : 0.02;
      const xs = garda
        ? radiatorConnectionXs(radiator, variant)
        : [-w / 2 + 0.025, w / 2 - 0.025];
      // Sanremo scheda p.2: collettore a D 40×30 interpretato accoppiando gli estremi dei
      // range in scheda (fronte 90–105 meno asse 70–85 = 20 mm di semiprofundità):
      // 30 mm di larghezza fronte × 40 mm di profondità (D=47,5 sul Light).
      // Validazione su Garda entro 2,5 mm; non una misura diretta.
      for (const x of xs)
        result.tubes.push({
          position: [x, 0, 0],
          scale: [garda ? radius : 0.015, h, garda ? radius : 0.02],
        });
      const tubeRadius = garda ? 0.0125 : 0.011;
      const groups = garda
        ? (
            { 700: [9, 8], 1132: [9, 7, 9], 1708: [10, 5, 5, 5, 10] } as Record<
              number,
              number[]
            >
          )[variant.heightMm]
        : [Math.ceil(bars * 0.65), bars - Math.ceil(bars * 0.65)];
      // shortcut: tube counts and diameters are documented; gap spacing is illustrative until pitch drawings are available.
      const gap = Math.min(0.09, h * 0.09);
      const spacing =
        (h - 0.05 - tubeRadius * 2 - gap * (groups.length - 1)) / (bars - 1);
      let ordinal = 0;
      groups.forEach((size, group) => {
        for (let i = 0; i < size; i++, ordinal++) {
          const y =
            -h / 2 + 0.025 + tubeRadius + ordinal * spacing + group * gap;
          result.tubes.push({
            position: [0, y, 0],
            scale: [tubeRadius, w - tubeRadius * 2, tubeRadius],
            rotation: [0, 0, Math.PI / 2],
          });
          for (const x of [-w / 2 + tubeRadius, w / 2 - tubeRadius])
            result.caps.push({
              position: [x, y, 0],
              scale: [tubeRadius, tubeRadius, tubeRadius],
            });
        }
      });
      return result;
    }
    const empoliProfiles =
      variant.manufacturer === "Lazzarini" &&
      variant.family.startsWith("Empoli ")
        ? variant.pitchMm === 600
          ? 4
          : variant.pitchMm === 750
            ? 6
            : 0
        : 0;
    if (empoliProfiles) {
      // Empoli sheet p.2: 70×11 mm profiles, Ø35 collectors, 4/6 elements; mirror gaps are illustrative.
      const profileWidth = 0.07,
        profileDepth = 0.011,
        gap = 0.005;
      const sideCount = empoliProfiles / 2;
      for (const side of [-1, 1])
        for (let i = 0; i < sideCount; i++)
          result.sections.push({
            position: [
              side * (w / 2 - profileWidth / 2 - i * (profileWidth + gap)),
              0,
              d / 2 - profileDepth / 2,
            ],
            scale: [profileWidth, h, profileDepth],
          });
      const radius = 0.0175;
      for (const y of [-h / 2 + radius, h / 2 - radius])
        result.headers.push({
          position: [0, y, d / 2 - profileDepth - radius],
          scale: [radius, w - profileWidth, radius],
          rotation: [0, 0, Math.PI / 2],
        });
      result.mirrors.push({
        position: [0, 0, d / 2 - 0.001],
        scale: [w - empoliProfiles * (profileWidth + gap), h - gap * 2, 1],
      });
      return result;
    }
    if (variant.visualShape === "towel") {
      const profile =
        radiator.manufacturer === "Cordivari"
          ? TOWEL_PROFILES[radiator.family]
          : undefined;
      if (profile) {
        towelProfileDetail(profile, w, h, d, result);
        return result;
      }
      const radius = Math.min(d * 0.22, w * 0.025, 0.018);
      for (const x of [-w / 2 + radius, w / 2 - radius]) {
        // Foto Cordivari (Claudia): collettori laterali piatti, più profondi che larghi.
        const collectorDepth = Math.min(radius * 1.6, d / 2);
        result.tubes.push({
          position: [x, 0, 0],
          scale: [radius, h - 2 * radius, collectorDepth],
        });
        for (const y of [-h / 2 + radius, h / 2 - radius])
          result.caps.push({
            position: [x, y, 0],
            scale: [radius, radius, collectorDepth],
          });
      }
      const bars = Math.max(4, Math.round(h / 0.055));
      // shortcut: foto Cordivari Naike/Anna/Lucy/Gloria (barre a fasce) e Samira (lamelle piatte); numero e passo delle fasce sono illustrativi, le schede non li riportano.
      const flat = variant.family.startsWith("Samira");
      const bands = flat
        ? 3
        : /^(Naike|Anna|Lucy|Gloria)/.test(variant.family)
          ? 5
          : 1;
      const bandGap = bands > 1 ? 0.05 : 0;
      const spacing = (h - radius * 4 - bandGap * (bands - 1)) / (bars - 1);
      for (let i = 0; i < bars; i++) {
        const y =
          -h / 2 +
          radius * 2 +
          i * spacing +
          Math.floor((i * bands) / bars) * bandGap;
        if (flat)
          result.sections.push({
            position: [0, y, 0],
            scale: [
              w - radius * 2,
              Math.min(radius * 4, spacing * 0.8),
              d * 0.5,
            ],
          });
        else
          result.tubes.push({
            position: [0, y, 0],
            scale: [radius * 0.7, w - radius * 2, radius * 0.7],
            rotation: [0, 0, Math.PI / 2],
          });
      }
      return result;
    }
    const slats = Math.max(1, Math.round(w / 0.055)),
      spacing = w / slats;
    for (let i = 0; i < slats; i++)
      result.sections.push({
        position: [(i - (slats - 1) / 2) * spacing, 0, 0],
        scale: [spacing * 0.82, h, d],
      });
    return result;
  }
  if (
    variant?.manufacturer === "Global" &&
    ["VIP", "OSCAR", "OSCAR TONDO"].includes(variant.family)
  ) {
    const headHeight = Math.min(0.04, h * 0.08);
    for (const y of [-h / 2 + headHeight / 2, h / 2 - headHeight / 2])
      result.headers.push({
        position: [0, y, 0],
        scale: [headHeight / 2, w, d / 2],
        rotation: [0, 0, Math.PI / 2],
      });
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * pitch;
      result.sections.push({
        position: [x, 0, d / 2 - 0.008],
        scale: [pitch - 0.0015, h - headHeight, 0.016],
      });
      // Schizzo di riserva: pannelli piani. Il GLB OSCAR TONDO ha la testata tonda superiore (foto ufficiale).
      for (const y of [-h / 2 + headHeight / 2, h / 2 - headHeight / 2])
        result.sections.push({
          position: [x, y, 0],
          scale: [pitch - 0.0015, headHeight, d],
        });
      for (const side of [-1, 1])
        result.fins.push({
          position: [x + side * pitch * 0.3, 0, -0.004],
          scale: [0.003, h - headHeight * 2, d - 0.008],
        });
    }
    return result;
  }
  const ardesia = radiator.family.toLowerCase().includes("ardesia");
  const charleston =
    variant?.manufacturer === "Zehnder" &&
    variant.family.startsWith("Charleston ");
  const tandem = variant?.family.includes("Tandem") ?? false;
  const tamara = (variant?.family.startsWith("Tamara") ?? false) && !tandem;
  const tubular = ardesia || variant?.visualShape === "tubular";
  // A missing historic column count is never inferred from the product identifier.
  // Tandem verticali: due file di tubi in profondità (lo schizzo precede il modello Blender).
  const columns =
    tandem && variant?.construction === "sectional"
      ? 2
      : tubular
        ? variant?.columns
        : null;
  // Schede Cordivari Ardesia 2–6 colonne, p.1: tubi Ø25 mm.
  const radius = Math.min(
    (ardesia && radiator.manufacturer === "Cordivari") || charleston
      ? 0.0125
      : pitch * 0.24,
    pitch / 2,
    d / ((columns ?? 1) * 2),
    h / 8,
  );
  const headerRadius = Math.min(h * 0.03, d / 2, pitch * 0.35);
  const headerY = variant
    ? variant.interaxisMm / 2000
    : h / 2 - headerRadius;
  for (const y of tamara || tandem ? [] : [-headerY, headerY])
    result.headers.push({
      position: [0, y, 0],
      scale: [headerRadius, w, Math.min(d / 2, headerRadius * 1.5)],
      rotation: [0, 0, Math.PI / 2],
    });
  // Visible end plugs stay inside the source envelope; no invented external piping.
  // Ardesia: corpo GLB n×46, i tappi coprono widthAdditionMm (24) -> 12 mm/lato, totale di catalogo.
  const plugHalf =
    ardesia && variant
      ? (variant.widthAdditionMm || 24) / 2000
      : headerRadius / 4;
  const plugX =
    ardesia && variant
      ? Math.min((count * pitch) / 2, w / 2 - plugHalf)
      : w / 2 - plugHalf;
  for (const x of tamara || tandem ? [] : [-plugX, plugX])
    result.plugs.push({
      position: [x, headerY, 0],
      scale: [headerRadius * 0.7, plugHalf * 2, headerRadius * 0.7],
      rotation: [0, 0, Math.PI / 2],
    });
  // Ardesia/Charleston: stub assiali inferiori al posto dei tappi inferiori (già assenti qui: solo +headerY).
  if (hasAxialRadiatorConnections(radiator, variant))
    result.plugs = result.plugs.filter((plug) => plug.position[1] >= 0);
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * pitch;
    if (columns) {
      if (charleston)
        for (const y of [-h / 2 + 0.0225, h / 2 - 0.0225])
          result.sections.push({
            position: [x, y, 0],
            scale: [pitch * 0.78, 0.045, d],
          });
      for (let j = 0; j < columns; j++) {
        const z =
          columns === 1
            ? 0
            : -d / 2 + radius + (j * (d - radius * 2)) / (columns - 1);
        result.tubes.push({
          position: [x, 0, z],
          scale: [radius, h - 2 * radius, radius],
        });
        for (const y of [-h / 2 + radius, h / 2 - radius])
          result.caps.push({
            position: [x, y, z],
            scale: [radius, radius, radius],
          });
      }
    } else if (tamara) {
      // Foto Cordivari Tamara: tubi ovali verticali a testa tonda, separati, senza collettori tondi.
      result.tubes.push({
        position: [x, 0, 0],
        scale: [pitch * 0.42, h - d, d / 2],
      });
      for (const y of [-1, 1])
        result.caps.push({
          position: [x, y * (h / 2 - d / 2), 0],
          scale: [pitch * 0.42, d / 2, d / 2],
        });
    } else {
      result.sections.push({
        position: [x, 0, d * 0.22],
        scale: [pitch * 0.78, h, d * 0.56],
      });
      // Rear convection fins and inter-element gaps make aluminium sections legible.
      for (const z of [-d * 0.48, -d * 0.24, 0])
        result.fins.push({
          position: [x, 0, z],
          scale: [pitch * 0.93, h * 0.88, d * 0.04],
        });
    }
  }
  return result;
}
