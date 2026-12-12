import type { Project } from "@/schemas/project";
import {
  airTerminalFamilyAtVersion,
  airTerminalMountings,
} from "@/domain/catalogs/air-terminals";
import { saveTerminalOnPlan } from "@/domain/ducted/graphic-installation";
import { ductedRoomAllocation } from "@/domain/ducted/apply";
import { terminalSizingFlow } from "./airflow-balance";
import { acousticUpperBound, sizeAirTerminal } from "./size";
import { terminalFinishChoices } from "./finishes";
import { linearRunMembers } from "./linear-run";
import { needsTerminalReconfiguration } from "./legacy";

/** Portata destinazione non derivabile dal sistema del punto destinazione. */
const DESTINATION_FLOW_ERROR =
  "Impossibile ridimensionare: punto destinazione senza portata richiesta.";

/**
 * Sistema aeraulico del punto destinazione, come lo risolve
 * saveTerminalOnPlan: sistema del salvato (o il pendingSystemId se non
 * ancora collegato); per il draft, la macchina collegata se è un sistema
 * configurato, altrimenti il sistema canalizzato del suo impianto.
 * Una macchina draft non configurata non ha ancora un sistema: null.
 */
function destinationSystemId(
  project: Project,
  target: Project["airTerminals"][number] | undefined,
  draft: NonNullable<Project["ductedDrafts"]>[number] | undefined,
): string | null {
  if (target?.systemId) return target.systemId;
  if (target?.pendingSystemId) return target.pendingSystemId;
  if (!draft) return null;
  const machineId = draft.machineId;
  if (machineId) {
    const bySystem = project.hvacSystems.find((s) => s.id === machineId);
    if (bySystem) return bySystem.id;
    const byUnit = project.hvacSystems.find((s) =>
      s.indoorUnits.some((u) => u.id === machineId),
    );
    return byUnit?.id ?? null;
  }
  const inInstallation = project.hvacSystems.filter(
    (s) => s.type === "ducted" && s.installationId === draft.installationId,
  );
  const byInstallation =
    inInstallation.find((s) => s.roomIds.includes(draft.roomId))?.id ??
    inInstallation[0]?.id;
  if (byInstallation) return byInstallation;
  // Draft creato dalla UI in un impianto nuovo non ancora agganciato alla
  // macchina (load senza ensureInstallations): come il pannello bocchette,
  // il sistema di riferimento è quello canalizzato che serve la sua stanza.
  const servingRoom = project.hvacSystems.filter(
    (s) => s.type === "ducted" && s.roomIds.includes(draft.roomId),
  );
  return servingRoom.length === 1 ? servingRoom[0].id : null;
}

/**
 * Portata richiesta del punto destinazione con la stessa derivazione di
 * addOperatorTerminal (operator.ts): allocazione stanza del sistema
 * destinazione (roomIds aumentati come in saveTerminalOnPlan) e residuo
 * terminalSizingFlow a destinazione rimossa (i moduli del punto salvato
 * non contano come installato). Sistema assente, allocazione assente o
 * residuo zero: errore bloccante, nessuna scrittura.
 */
function destinationRequiredAirflow(
  project: Project,
  sourceUse: "supply" | "return",
  vent: { roomId: string },
  destSystemId: string,
  destRunIds: ReadonlySet<string>,
): number {
  const prepared: Project = {
    ...project,
    hvacSystems: project.hvacSystems.map((s) =>
      s.id === destSystemId
        ? { ...s, roomIds: [...new Set([...s.roomIds, vent.roomId])] }
        : s,
    ),
    airTerminals: project.airTerminals.filter((t) => !destRunIds.has(t.id)),
  };
  const destSystem = prepared.hvacSystems.find((s) => s.id === destSystemId);
  if (!destSystem) throw new Error(DESTINATION_FLOW_ERROR);
  let allocation: ReturnType<typeof ductedRoomAllocation>;
  try {
    allocation = ductedRoomAllocation(
      prepared,
      vent.roomId,
      destSystem.installationId,
      destSystemId,
    );
  } catch {
    throw new Error(DESTINATION_FLOW_ERROR);
  }
  if (!allocation) throw new Error(DESTINATION_FLOW_ERROR);
  const totalAirflowM3h =
    sourceUse === "supply"
      ? allocation.airflowM3h
      : (allocation.system.airflowM3h ?? allocation.airflowM3h);
  const ctx = terminalSizingFlow({
    project: prepared,
    systemId: destSystemId,
    use: sourceUse,
    roomId: vent.roomId,
    totalAirflowM3h,
  });
  const required =
    ctx.remainingAirflowM3h > 0
      ? ctx.remainingAirflowM3h / ctx.sizingPoints
      : 0;
  if (!Number.isFinite(required) || required <= 0)
    throw new Error(DESTINATION_FLOW_ERROR);
  return required;
}

/**
 * Copia lo stile di una bocchetta configurata (famiglia/variante, colore,
 * finitura) su un'altra bocchetta o su un punto ancora da configurare, ma
 * ricalcola la taglia sulla portata richiesta del punto destinazione
 * (stessa variante del modello): punto di funzionamento minimo che copre
 * per i puntuali, lunghezza/composizione da sizeAirTerminal per i lineari.
 * Se la variante non copre, errore prima di saveTerminalOnPlan: la
 * destinazione resta intatta. La posizione, la parete e l'orientamento
 * restano quelli del punto di destinazione.
 */
export function copyTerminalConfiguration(
  project: Project,
  sourceId: string,
  targetId: string,
): Project {
  if (sourceId === targetId)
    throw new Error("Scegli un’altra bocchetta come destinazione.");
  const source = project.airTerminals.find((item) => item.id === sourceId);
  if (!source || needsTerminalReconfiguration(source))
    throw new Error("La bocchetta modello deve essere già configurata.");
  const target = project.airTerminals.find((item) => item.id === targetId);
  const draft = project.ductedDrafts?.find(
    (item) => item.id === targetId && item.kind === "terminal",
  );
  if (!target && !draft)
    throw new Error("Clicca una bocchetta o un punto bocchetta da configurare.");
  const vent = target ?? draft!;
  if (vent.use !== source.use)
    throw new Error(
      "Copia solo fra bocchette dello stesso tipo: mandata o ripresa.",
    );
  if (vent.floorId !== source.floorId)
    throw new Error("Copia solo fra bocchette dello stesso piano.");
  const family = airTerminalFamilyAtVersion(
    source.family,
    source.catalogVersion,
  );
  const variant = family?.variants.find((item) => item.id === source.productId);
  if (!family || !variant || source.operatingPointIndex === null)
    throw new Error(
      "Configurazione della bocchetta modello non verificabile nel catalogo.",
    );
  const members = linearRunMembers(project, source);
  if (members.length > 1)
    // shortcut: le composizioni lineari si copiano solo come misura unica.
    throw new Error(
      "Le bocchette lineari composte da più moduli vanno configurate una per una.",
    );
  const sourceWidthMm = family.isLinearPerMeter
    ? members[0].widthMm
    : source.widthMm;
  // Taglia ricalcolata sulla destinazione, prima di qualsiasi scrittura:
  // saveTerminalOnPlan è l'unica mutazione e viene chiamata solo a scelta
  // riuscita, quindi destinazione intatta se la variante non copre.
  const destSystemId = destinationSystemId(project, target, draft);
  if (!destSystemId) throw new Error(DESTINATION_FLOW_ERROR);
  const destRunIds = new Set(
    (target ? linearRunMembers(project, target) : []).map((t) => t.id),
  );
  const requiredAirflowM3h = destinationRequiredAirflow(
    project,
    source.use,
    vent,
    destSystemId,
    destRunIds,
  );
  const insufficient = () =>
    new Error(
      `Il modello ${source.family} non copre la portata richiesta della destinazione (${Math.round(requiredAirflowM3h)} m³/h): nemmeno nella taglia massima della stessa variante.`,
    );
  let operatingPointIndex: number;
  let widthMm = sourceWidthMm;
  let moduleLengthsMm: number[] | undefined;
  if (family.isLinearPerMeter) {
    // Prima soluzione di sizeAirTerminal ristretta alla variante sorgente
    // (la composizione copre sempre la portata richiesta per punto).
    const solution = sizeAirTerminal(
      requiredAirflowM3h,
      1,
      family,
      source.use,
    ).find((item) => item.variant.id === source.productId);
    if (!solution?.moduleLengthsMm || solution.totalLengthMm === null)
      throw insufficient();
    operatingPointIndex = variant.operatingPoints.indexOf(
      solution.operatingPoint,
    );
    widthMm = solution.totalLengthMm;
    if (solution.moduleLengthsMm.length > 1)
      moduleLengthsMm = solution.moduleLengthsMm;
  } else {
    // Punto di minima portata (minima velocità) che copre da solo la
    // richiesta: validi, uso coerente e, in mandata, rumore ≤ 37 dB(A).
    const covering = variant.operatingPoints
      .map((point, index) => ({ point, index }))
      .filter(
        ({ point }) =>
          point.quality === "valid" &&
          (!point.use || point.use === source.use) &&
          !(
            source.use === "supply" &&
            (acousticUpperBound(point) ?? Infinity) > 37
          ) &&
          point.airflowM3h >= requiredAirflowM3h,
      )
      .sort((a, b) => a.point.airflowM3h - b.point.airflowM3h || a.index - b.index);
    if (!covering[0]) throw insufficient();
    operatingPointIndex = covering[0].index;
  }
  // manualDimensions sorgente solo a equivalenza esatta di taglia (stesso
  // punto e, per i lineari, stesso modulo singolo): se la taglia cambia si
  // ricreano le misure da catalogo della variante.
  const sameSize =
    operatingPointIndex === source.operatingPointIndex &&
    (!family.isLinearPerMeter ||
      (!moduleLengthsMm && widthMm === sourceWidthMm));
  const sourceMounting: "wall" | "ceiling" =
    source.mounting === "wall" ? "wall" : "ceiling";
  const mountings = airTerminalMountings(family);
  const mounting =
    target &&
    (target.mounting === "wall" || target.mounting === "ceiling") &&
    (!mountings || mountings.includes(target.mounting))
      ? target.mounting
      : sourceMounting;
  // Le bocchette legacy possono non avere finitura: si usa la prima di catalogo.
  const color = source.color.trim() || terminalFinishChoices(family)[0] || "";
  return saveTerminalOnPlan(
    project,
    {
      roomId: vent.roomId,
      systemId: destSystemId,
      installationId: vent.installationId,
      familyCode: source.family,
      variantId: source.productId,
      operatingPointIndex,
      use: source.use,
      mounting,
      lengthMm: widthMm,
      customLength:
        family.isLinearPerMeter &&
        !moduleLengthsMm &&
        !variant.commercialLengthsMm.includes(widthMm),
      ...(moduleLengthsMm ? { moduleLengthsMm } : {}),
      ...(source.style ? { style: source.style } : {}),
      color,
      finish: source.finish,
      ...(sameSize && source.manualDimensions
        ? {
            manualDimensions: {
              widthMm: source.widthMm,
              heightMm: source.heightMm,
              depthMm: source.depthMm,
            },
          }
        : {}),
    },
    vent.position,
    target?.id,
    draft?.id,
  );
}
