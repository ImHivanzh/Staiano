import type { Project } from "@/schemas/project";
import {
  airTerminalFamilyAtVersion,
  airTerminalMountings,
} from "@/domain/catalogs/air-terminals";
import { saveTerminalOnPlan } from "@/domain/ducted/graphic-installation";
import { terminalFinishChoices } from "./finishes";
import { linearRunMembers } from "./linear-run";
import { needsTerminalReconfiguration } from "./legacy";

/**
 * Copia modello, taglia, colore e finitura di una bocchetta configurata su
 * un'altra bocchetta o su un punto ancora da configurare. La posizione, la
 * parete e l'orientamento restano quelli del punto di destinazione.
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
  const widthMm = family.isLinearPerMeter ? members[0].widthMm : source.widthMm;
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
      systemId: target?.systemId ?? draft?.machineId ?? null,
      installationId: vent.installationId,
      familyCode: source.family,
      variantId: source.productId,
      operatingPointIndex: source.operatingPointIndex,
      use: source.use,
      mounting,
      lengthMm: widthMm,
      customLength:
        family.isLinearPerMeter &&
        !variant.commercialLengthsMm.includes(widthMm),
      ...(source.style ? { style: source.style } : {}),
      color,
      finish: source.finish,
      ...(source.manualDimensions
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
