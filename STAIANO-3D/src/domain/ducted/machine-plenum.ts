import type {
  HvacProduct,
  DischargeConnection,
} from "@/domain/catalogs/hvac-schema";
import { hvacDischargeConnection } from "@/domain/catalogs/hvac";
import { flexibleDuctInsulationMm } from "@/domain/catalogs/flexible-ducts";
import type { PlenumBranch } from "./plenum";
import type { ManualDuctedMachine } from "@/schemas/project";
export type PlenumInlet = Omit<DischargeConnection, "sourceMetadata"> & {
  sourceMetadata: DischargeConnection["sourceMetadata"] | null;
  declaredManually?: boolean;
};

/** Fabricator inputs; these values are design choices, never OEM dimensions. */
export type MachinePlenumDesignSettings = {
  edgeClearanceMm: number;
  portClearanceMm: number;
  collarLengthMm: number;
  minimumBoxDepthMm: number;
  expansionHalfAngleDeg: number;
  faceWidthMm: number | null;
  /** Altezza scelta nel configuratore; assente = calcolata sugli stacchi. */
  faceHeightMm?: number | null;
};
export const DEFAULT_MACHINE_PLENUM_DESIGN: MachinePlenumDesignSettings = {
  edgeClearanceMm: 25,
  portClearanceMm: 30,
  collarLengthMm: 60,
  minimumBoxDepthMm: 300,
  expansionHalfAngleDeg: 7.5,
  faceWidthMm: null,
};
export const MACHINE_PLENUM_DESIGN_BASIS = {
  title: "Fantech · Do’s and Don’ts · fan duct connections",
  url: "https://www.fantech.com.au/Content.aspx?ContentID=L5&category=dos-and-donts",
  description:
    "Transizione centrata con angolo totale massimo15°: criterio geometrico proposto, derivato dalla guida dei collegamenti ventilatori. Applicazione al canalizzato e perdite da verificare. Margini, collari e profondità sono parametri di fabbricazione modificabili, non quote del produttore.",
};
export type MachinePlenumPort = {
  branch: PlenumBranch;
  number: number;
  diameterMm: number;
  collarLengthMm: number;
  /** Origin is centre of machine outlet; +Z follows discharge. */
  centerMm: [number, number, number];
  /** Faccia del plenum da cui esce il collare; assente = frontale. +X = destra. */
  face?: "front" | "left" | "right";
};

/** Asse uscente del collare nelle coordinate locali del plenum. */
export function portAxis(port: Pick<MachinePlenumPort, "face">) {
  return port.face === "right"
    ? ([1, 0, 0] as const)
    : port.face === "left"
      ? ([-1, 0, 0] as const)
      : ([0, 0, 1] as const);
}

/** Bocca del collare (centro + collare lungo l'asse della faccia), mm locali. */
export function portMouthMm(
  port: Pick<MachinePlenumPort, "face" | "centerMm" | "collarLengthMm">,
): [number, number, number] {
  const axis = portAxis(port);
  return port.centerMm.map(
    (value, i) => value + axis[i] * port.collarLengthMm,
  ) as [number, number, number];
}
export type MachinePlenumGeometry = {
  machineModel: string | null;
  status: "proposed" | "pending" | "unavailable";
  inlet: PlenumInlet | null;
  bodyWidthMm: number | null;
  bodyHeightMm: number | null;
  /** Box after transition; total length includes transition and outlet collars. */
  boxDepthMm: number | null;
  transitionDepthMm: number | null;
  totalDepthMm: number | null;
  rows: number;
  ports: MachinePlenumPort[];
  settings: MachinePlenumDesignSettings;
  issues: string[];
};
const roundUp10 = (value: number) => Math.ceil((value - 1e-8) / 10) * 10;
function validSettings(s: MachinePlenumDesignSettings) {
  return (
    Number.isFinite(s.edgeClearanceMm) &&
    s.edgeClearanceMm >= 10 &&
    s.edgeClearanceMm <= 200 &&
    Number.isFinite(s.portClearanceMm) &&
    s.portClearanceMm >= 10 &&
    s.portClearanceMm <= 300 &&
    Number.isFinite(s.collarLengthMm) &&
    s.collarLengthMm >= 20 &&
    s.collarLengthMm <= 300 &&
    Number.isFinite(s.minimumBoxDepthMm) &&
    s.minimumBoxDepthMm >= 100 &&
    s.minimumBoxDepthMm <= 2000 &&
    Number.isFinite(s.expansionHalfAngleDeg) &&
    s.expansionHalfAngleDeg >= 1 &&
    s.expansionHalfAngleDeg <= 7.5 &&
    (s.faceWidthMm === null ||
      (Number.isFinite(s.faceWidthMm) &&
        s.faceWidthMm >= 100 &&
        s.faceWidthMm <= 10000))
  );
}

/** Machine-specific, dimensioned custom fabrication proposal. No OEM plenum is inferred. */
export function machinePlenumGeometry(
  branches: readonly PlenumBranch[],
  machine: HvacProduct | null,
  override?: Partial<MachinePlenumDesignSettings>,
  manual?: ManualDuctedMachine,
  use: "supply" | "return" = "supply",
  returnConnection?: ManualDuctedMachine["returnConnection"],
  /** Ripresa: scatola sul solo raccordo dichiarato se le griglie non quotano gli stacchi. */
  allowBareInlet = false,
  /** Faccia chiesta per ogni stacco (indice = numero stacco): comanda l'impacchettamento. */
  requestedSides?: readonly ("front" | "left" | "right" | undefined)[],
): MachinePlenumGeometry {
  const settings = { ...DEFAULT_MACHINE_PLENUM_DESIGN, ...override };
  const returnDeclared = manual?.returnConnection ?? returnConnection;
  // Ripresa senza quote dichiarate: attacco provvisorio uguale alla mandata, così
  // il plenum si può posare subito; le quote reali si inseriscono dopo.
  const provisional = use === "return" && !returnDeclared && allowBareInlet;
  const declared =
    use === "supply"
      ? manual?.dischargeConnection
      : (returnDeclared ??
        (provisional ? manual?.dischargeConnection : undefined));
  const inlet: PlenumInlet | null = declared
    ? {
        connectionWidthMm: declared.connectionWidthMm,
        connectionHeightMm: declared.connectionHeightMm,
        dimensionBasis: declared.dimensionBasis ?? "ductOpening",
        clearOpeningWidthMm:
          declared.clearOpeningWidthMm ??
          (declared.dimensionBasis === "flangeMountingSpan"
            ? null
            : declared.connectionWidthMm),
        clearOpeningHeightMm:
          declared.clearOpeningHeightMm ??
          (declared.dimensionBasis === "flangeMountingSpan"
            ? null
            : declared.connectionHeightMm),
        collarDepthMm: declared.collarDepthMm ?? null,
        flangeOuterWidthMm: declared.flangeOuterWidthMm ?? null,
        flangeOuterHeightMm: declared.flangeOuterHeightMm ?? null,
        holePattern: declared.holePattern
          ? {
              ...declared.holePattern,
              verticalPitchMm: declared.holePattern.verticalPitchMm ?? null,
            }
          : null,
        drawingReference: provisional
          ? "Provvisorio: uguale alla mandata"
          : "Quote inserite dall’operatore",
        conditions: provisional
          ? "Attacco di ripresa non dichiarato: uguale alla mandata finché non si inseriscono le quote reali."
          : "Attacco dichiarato manualmente; verificare sul disegno della macchina.",
        sourceMetadata: null,
        declaredManually: !provisional,
      }
    : use === "supply" || provisional
      ? hvacDischargeConnection(machine)
      : null;
  const result: MachinePlenumGeometry = {
    machineModel: manual?.model ?? machine?.indoorModel ?? null,
    status: "unavailable",
    inlet,
    bodyWidthMm: null,
    bodyHeightMm: null,
    boxDepthMm: null,
    transitionDepthMm: null,
    totalDepthMm: null,
    rows: 0,
    ports: [],
    settings,
    issues: [],
  };
  if (!inlet) {
    result.issues.push(
      use === "supply"
        ? "Disegno del raccordo di mandata della macchina non disponibile."
        : "Raccordo di ripresa della macchina non dichiarato: inserisci larghezza e altezza dell’attacco.",
    );
    return result;
  }
  if (!validSettings(settings)) {
    result.issues.push("Parametri geometrici del plenum fuori intervallo.");
    return result;
  }
  const valid = branches.flatMap((branch, index) =>
    (branch.geometryVerified ?? branch.verified) &&
    branch.diameterMm !== null &&
    Number.isFinite(branch.diameterMm) &&
    branch.diameterMm > 0
      ? [{ branch, number: index + 1, diameterMm: branch.diameterMm }]
      : [],
  );
  if (provisional)
    result.issues.push(
      "Attacco di ripresa provvisorio, uguale alla mandata: inserisci le quote reali.",
    );
  if (!valid.length) {
    if (allowBareInlet && inlet) {
      const width = roundUp10(inlet.connectionWidthMm);
      const height = roundUp10(inlet.connectionHeightMm);
      result.bodyWidthMm = width;
      result.bodyHeightMm = height;
      result.transitionDepthMm = 0;
      result.boxDepthMm = settings.minimumBoxDepthMm;
      result.totalDepthMm =
        settings.minimumBoxDepthMm + settings.collarLengthMm;
      result.status = "pending";
      result.issues.push(
        `Nessuno stacco ${use === "supply" ? "di mandata" : "di ripresa"} con diametro pubblicato: plenum quotato sul solo raccordo macchina. Diametri degli stacchi da verificare prima della fabbricazione.`,
      );
      return result;
    }
    result.issues.push(
      "Configurare stacchi verificati dei terminali prima di quotare il plenum.",
    );
    return result;
  }
  if (valid.length !== branches.length)
    result.issues.push(
      "Stacchi incompleti: geometria parziale, non distinta di fabbricazione completa.",
    );
  const edge = settings.edgeClearanceMm,
    gap = settings.portClearanceMm;
  // Il collare è nudo, il flessibile no: due stacchi affiancati devono lasciare
  // anche l'isolante (2×25 mm di serie) fra i diametri nominali, altrimenti i
  // tubi si compenetrano già sul raccordo e la collisione è inevitabile.
  // shortcut: riserva l'isolante del tubo generico, non quello del prodotto scelto.
  const hoseGap = Math.max(gap, 2 * flexibleDuctInsulationMm());
  // Facce chieste dall'operatore: gli stacchi laterali vanno in colonna lungo la
  // profondità, quelli frontali restano a file (con overflow se non entrano).
  const explicitSides =
    requestedSides?.some((side) => side !== undefined) ?? false;
  const wantedSide = (port: { number: number }) =>
    explicitSides ? requestedSides![port.number - 1] : undefined;
  // Il corpo non si allarga oltre la macchina: la fila frontale non concorre
  // alla larghezza minima, gli stacchi in eccesso passano sui lati. Un collare
  // solo laterale chiede altezza, non larghezza.
  const frontPort = (port: { number: number }) => {
    const side = wantedSide(port);
    return side !== "left" && side !== "right";
  };
  const portWidth = valid.some(frontPort)
    ? Math.max(...valid.map((p) => p.diameterMm)) + edge * 2
    : 0;
  const minimumWidth = Math.max(inlet.connectionWidthMm, portWidth);
  if (settings.faceWidthMm !== null && settings.faceWidthMm < minimumWidth) {
    result.issues.push(
      `Larghezza scelta insufficiente: minimo${roundUp10(minimumWidth)}mm per macchina e collari.`,
    );
    return result;
  }
  // L'attacco macchina è una quota esatta; si arrotonda solo la misura che
  // nasce dai collari, e mai oltre l'ingombro se il minimo ci sta.
  const envelopeWidth = machine?.widthMm ?? manual?.widthMm;
  // Fino a 10 mm oltre l'ingombro valgono le quote di lamiera: meglio il corpo
  // a filo della macchina che un arrotondamento che lo fa sporgere.
  const fitting = (value: number, limit: number | undefined) =>
    limit !== undefined && value <= limit + 10 && roundUp10(value) > limit
      ? limit
      : roundUp10(value);
  const width =
    settings.faceWidthMm ??
    (minimumWidth === inlet.connectionWidthMm
      ? inlet.connectionWidthMm
      : fitting(minimumWidth, envelopeWidth));
  const fits = (row: typeof valid, diameterMm: number) =>
    row.reduce((sum, p) => sum + p.diameterMm, 0) +
      hoseGap * row.length +
      diameterMm <=
    width - edge * 2;
  // Pack actual unequal diameters; changing count never silently changes a diameter.
  const rows: (typeof valid)[] = [];
  // Default: one front row as wide as the machine, overflow alternates right/left
  // sides. A face width chosen by the operator keeps the stacked rows. A face
  // requested per port wins: side stacchi run in a column along the box depth.
  const sides: Record<"right" | "left", typeof valid> = { right: [], left: [] };
  for (const port of valid) {
    const wanted = wantedSide(port);
    if (wanted === "left" || wanted === "right") {
      sides[wanted].push(port);
      continue;
    }
    const row = rows.at(-1);
    if (settings.faceWidthMm === null && row && !fits(row, port.diameterMm)) {
      const overflow = sides.right.length + sides.left.length;
      sides[overflow % 2 ? "left" : "right"].push(port);
    } else if (!row || !fits(row, port.diameterMm)) rows.push([port]);
    else row.push(port);
  }
  const columnLength = (column: typeof valid) =>
    column.reduce((sum, p) => sum + p.diameterMm, 0) +
    hoseGap * Math.max(0, column.length - 1) +
    edge * 2;
  const heights = rows.map((row) => Math.max(...row.map((p) => p.diameterMm)));
  const requiredHeight =
    heights.reduce((a, b) => a + b, 0) +
    hoseGap * Math.max(0, rows.length - 1) +
    edge * 2;
  const minimumHeight = Math.max(
    inlet.connectionHeightMm,
    requiredHeight,
    ...[...sides.right, ...sides.left].map((p) => p.diameterMm + edge * 2),
  );
  const envelopeHeight = machine?.heightMm ?? manual?.heightMm;
  const height =
    settings.faceHeightMm ??
    (minimumHeight === inlet.connectionHeightMm
      ? inlet.connectionHeightMm
      : fitting(minimumHeight, envelopeHeight));
  // Tolleranza di lamiera: 3-7 mm di arrotondamento su un corpo vecchio non
  // meritano un avviso, un collare fuori misura sì.
  const excess = (value: number, limit: number | undefined) =>
    limit !== undefined && value > limit + 10;
  if (excess(width, envelopeWidth) || excess(height, envelopeHeight))
    result.issues.push(
      "Corpo più largo/alto della macchina: verificare ingombro e quote di fabbricazione.",
    );
  const transition = roundUp10(
    Math.max(
      (width - inlet.connectionWidthMm) / 2,
      (height - inlet.connectionHeightMm) / 2,
    ) / Math.tan((settings.expansionHalfAngleDeg * Math.PI) / 180),
  );
  // La profondità cresce solo per gli stacchi laterali (che corrono lungo di
  // essa): un collare frontale non impone una scatola profonda quanto il tubo.
  const depth = roundUp10(
    Math.max(
      settings.minimumBoxDepthMm,
      columnLength(sides.right),
      columnLength(sides.left),
    ),
  );
  const packedHeight = requiredHeight - edge * 2;
  // Su una faccia grande i collari non restano ammassati al centro: si
  // distribuiscono sulla parte utile (lato meno i margini) con passo uniforme,
  // mai sotto la distanza minima fra i diametri.
  const spread = (sizes: readonly number[], span: number) => {
    if (sizes.length < 2) return [0];
    const occupied = sizes.reduce((sum, size) => sum + size, 0);
    const step = Math.max(hoseGap, (span - occupied) / (sizes.length - 1));
    const centers: number[] = [];
    let edgePos = -span / 2;
    for (const size of sizes) {
      centers.push(edgePos + size / 2);
      edgePos += size + step;
    }
    return centers;
  };
  let top = packedHeight / 2;
  rows.forEach((row, index) => {
    const centers = spread(
      row.map((port) => port.diameterMm),
      width - edge * 2,
    );
    const y = top - heights[index] / 2;
    row.forEach((port, position) => {
      result.ports.push({
        ...port,
        collarLengthMm: settings.collarLengthMm,
        centerMm: [centers[position], y, transition + depth],
      });
    });
    top -= heights[index] + hoseGap;
  });
  for (const face of ["right", "left"] as const) {
    const column = sides[face];
    // Stessi margini dal bordo anteriore e posteriore della scatola, a metà altezza.
    const span = depth - edge * 2;
    const centers = spread(
      column.map((port) => port.diameterMm),
      span,
    );
    const middle = transition + depth / 2;
    column.forEach((port, position) => {
      result.ports.push({
        ...port,
        face,
        collarLengthMm: settings.collarLengthMm,
        centerMm: [
          ((face === "right" ? 1 : -1) * width) / 2,
          0,
          middle - centers[position],
        ],
      });
    });
  }
  result.ports.sort((a, b) => a.number - b.number);
  result.bodyWidthMm = width;
  result.bodyHeightMm = height;
  result.transitionDepthMm = transition;
  result.boxDepthMm = depth;
  result.totalDepthMm = transition + depth + settings.collarLengthMm;
  // Tutti gli stacchi laterali: la fila frontale non c'è, ma il corpo resta uno.
  result.rows = Math.max(1, rows.length);
  if (inlet.dimensionBasis === "flangeMountingSpan")
    result.issues.push(
      "Daikin: raccordo sulle quote di flangia; altezza netta della luce da confermare sul componente.",
    );
  if (
    !inlet.holePattern ||
    inlet.holePattern.verticalPitchMm === null ||
    inlet.flangeOuterWidthMm === null ||
    inlet.flangeOuterHeightMm === null
  )
    result.issues.push(
      "Foratura e ingombro esterno flangia: quote mancanti da rilevare prima della costruzione.",
    );
  result.status =
    valid.length === branches.length &&
    valid.every((port) => port.branch.verified)
      ? "proposed"
      : "pending";
  return result;
}
