import type { Project } from "@/schemas/project";
import {
  addTerminalPlenum,
  syncAttachedPlenums,
} from "@/domain/ducted/attached-plenums";
import {
  defaultTerminalPlenumSpecification,
  terminalPlenumBody,
} from "@/domain/air-terminals/commercial-bom";
import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { linearRunMembers } from "@/domain/air-terminals/linear-run";
import { usesTrapezoidalDrawing } from "@/domain/air-terminals/trapezoidal-plenum";
import { flexibleDuctOuterRadiusM } from "@/domain/catalogs/flexible-ducts";
import {
  wallLevelOf,
  wallTerminalExtentMm,
} from "@/domain/air-terminals/wall-level";
import { minimumCeilingHeightM } from "./ceilings";
import { addDrywallFromOutline } from "./drywall-outline";
import {
  addPillar,
  beamCasingTooThin,
  DRYWALL_PANEL_M,
  isPanelled,
  pillarFootprint,
  pillarSpanM,
} from "./pillars";
import { roomWallSpan } from "./placement";
import { add, distance, pointInPolygon, scale, subtract } from "./primitives";

/** Giro terminale↔faccia: stessa convenzione di snapTerminalPose (20 mm). */
const SNAP_GAP_M = 0.02;
/** Margine laterale minimo della cassa oltre l'ingombro: come setWallDrywall. */
const SIDE_MARGIN_MM = 75;
/** Gioco di fondo oltre la profondità di fit, prima dell'arrotondamento. */
const BACK_PLAY_MM = 15;
/** I flessibili in cassa hanno bisogno dello spazio del raggio più questo margine: termine di plenumFitsCasing. */
const BEND_CLEARANCE_MM = 20;
/** Margine minimo dai vertici dello span, come setWallDrywall (20 mm). */
const SPAN_MARGIN_M = 0.02;

export type TerminalCasingResult = {
  project: Project;
  notice: string;
  variant: "casing" | "beam";
  casingId: string;
  /** Larghezza della cassa lungo la parete. */
  widthMm: number;
  /** Sporgenza dal filo interno del muro. */
  protrusionMm: number;
  heightMm: number;
  /** Profondità minima del corpo plenum perché i flessibili upper stiano in cassa. */
  fitDepthMm: number;
};

/**
 * Finto pilastro da bocchetta a parete: costruisce la cassa dimensionata sul
 * plenum superiore della bocchetta, crea il plenum se manca e sposta la
 * bocchetta esplicitamente sulla faccia frontale. Con `variant: "beam"` la
 * cassa è una falsa trave cava appesa al soffitto, solo per bocchette in alto.
 * Pura: l'input non è mai mutato; ogni rifiuto è un Error prima di qualsiasi
 * costruzione.
 */
export function addTerminalCasing(
  project: Project,
  terminalId: string,
  variant: "casing" | "beam" = "casing",
): TerminalCasingResult {
  const terminal = project.airTerminals.find((t) => t.id === terminalId);
  if (!terminal)
    throw new Error(
      "Bocchetta non configurata: il finto pilastro da bocchetta si crea solo su una bocchetta in pianta (le bozze non hanno ancora una posa a parete).",
    );
  if (terminal.locked)
    throw new Error(
      "Bocchetta bloccata: sbloccala prima di creare il finto pilastro.",
    );
  if (terminal.mounting === "ceiling")
    throw new Error(
      "Finto pilastro da bocchetta solo per bocchette a parete: questa è a soffitto.",
    );
  if (terminal.mounting !== "wall" || needsTerminalReconfiguration(terminal))
    throw new Error(
      "Bocchetta non configurata: servono montaggio a parete, quota e punto di catalogo verificati.",
    );
  // La falsa trave pende dal soffitto alla faccia della bocchetta: in basso
  // (bordo inferiore sotto 1 m, soglia wallLevelOf) diventerebbe un divisorio,
  // non una trave. Per quelle bocchette vale il finto pilastro.
  if (
    variant === "beam" &&
    wallLevelOf(terminal.elevationM, wallTerminalExtentMm(terminal)) === "low"
  )
    throw new Error(
      "Falsa trave da bocchetta solo per bocchette a parete in alto: questa è in basso, usa il finto pilastro da bocchetta.",
    );
  if (terminal.wallVertical)
    throw new Error(
      "Bocchetta a parete in verticale: fuori scope in questa versione del finto pilastro da bocchetta.",
    );
  if (terminal.ceilingBandId)
    throw new Error(
      "Bocchetta su fascia di controsoffitto: il finto pilastro da bocchetta vale solo a parete.",
    );
  if (!terminal.wallId)
    throw new Error(
      "Bocchetta non agganciata a una parete: agganciala al muro, poi crea il finto pilastro.",
    );

  const runMembers = linearRunMembers(project, terminal);
  if (runMembers.length > 1)
    throw new Error(
      "Punto composto da più moduli: il finto pilastro da bocchetta in questa versione vale per la singola bocchetta.",
    );
  if (runMembers.some((t) => t.locked))
    throw new Error(
      "Un modulo del punto è bloccato: sbloccalo prima di creare il finto pilastro.",
    );

  const directPlenum = project.plenums.find(
    (p) => p.directTerminalId === terminal.id,
  );
  if (directPlenum)
    throw new Error(
      "Bocchetta applicata direttamente al corpo macchina: non ha un plenum proprio da mettere in cassa.",
    );
  const existingPlenum = project.plenums.find(
    (p) => p.attachmentId === terminal.id,
  );
  if (existingPlenum?.locked)
    throw new Error(
      "Plenum bloccato: sbloccalo prima di creare il finto pilastro.",
    );
  if (existingPlenum?.shape === "trapezoidal")
    throw new Error(
      "Plenum trapezoidale: il finto pilastro da bocchetta in questa versione non vale per i profili trapezoidali.",
    );

  const upperSpec = defaultTerminalPlenumSpecification(
    terminal,
    undefined,
    "upper",
  );
  if (!upperSpec || upperSpec.connectionPosition !== "upper")
    throw new Error(
      "Nessun plenum con stacco superiore pubblicato per questa bocchetta: il finto pilastro da bocchetta richiede la faccia superiore.",
    );
  if (!upperSpec.lengthMm || !upperSpec.widthMm || !upperSpec.heightMm)
    throw new Error(
      "Plenum superiore senza misure di catalogo per questa bocchetta.",
    );
  if (usesTrapezoidalDrawing(terminal.family, upperSpec))
    throw new Error(
      "Plenum trapezoidale: il finto pilastro da bocchetta in questa versione non vale per i profili trapezoidali.",
    );

  const room = project.rooms.find((r) => r.id === terminal.roomId);
  if (!room) throw new Error("Stanza della bocchetta non trovata.");
  const wall = project.walls.find((w) => w.id === terminal.wallId);
  if (!wall) throw new Error("Parete della bocchetta non trovata.");
  const span = roomWallSpan(room, wall);
  if (!span)
    throw new Error(
      "Parete non associata al contorno interno della stanza: impossibile misurare lo span per la cassa.",
    );
  if (
    (project.pillars ?? []).some((pillar) => {
      if (!isPanelled(pillar) || pillar.floorId !== terminal.floorId)
        return false;
      if (!pointInPolygon(terminal.position, pillarFootprint(pillar)))
        return false;
      // Vale solo se la quota della bocchetta sta davvero nel vano: una trave
      // sopra la sua faccia non è «già in cassa».
      const elevationM = terminal.elevationM;
      if (elevationM === null) return true;
      const [low, high] = pillarSpanM(project, pillar);
      return elevationM >= low - 1e-9 && elevationM <= high + 1e-9;
    })
  )
    throw new Error(
      variant === "beam"
        ? "La bocchetta è già dentro una cassa o una falsa trave: non se ne crea una seconda sullo stesso punto."
        : "La bocchetta è già dentro un finto pilastro: non se ne crea un secondo sullo stesso punto.",
    );

  // Geometria dai dati della spec UPPER (non dal default laterale a parete).
  const upperBody = terminalPlenumBody(terminal, {
    lengthMm: upperSpec.lengthMm,
    widthMm: upperSpec.widthMm,
    heightMm: upperSpec.heightMm,
  });
  const faceWidthMm = airTerminalFaceWidthMm(terminal);
  const bodyWidthMm = Math.max(upperBody.widthMm, existingPlenum?.widthMm ?? 0);
  const desiredWidthMm = Math.round(
    Math.max(faceWidthMm, bodyWidthMm) + 2 * SIDE_MARGIN_MM,
  );
  if (span.lengthM * 1000 < desiredWidthMm + 2 * SPAN_MARGIN_M * 1000)
    throw new Error(
      `Parete troppo corta per il finto pilastro: servono almeno ${desiredWidthMm + 40} mm (${desiredWidthMm} mm di cassa più 20 mm per lato), lo span interno è ${Math.round(span.lengthM * 1000)} mm.`,
    );
  const widthMm = Math.min(
    desiredWidthMm,
    Math.round(span.lengthM * 1000 - 2 * SPAN_MARGIN_M * 1000),
  );

  // Profondità di fit: gli stessi termini di plenumFitsCasing. Il fronte del
  // corpo sta a SNAP_GAP dal pannello frontale, la curva del flessibile ha
  // bisogno di raggio + 20 mm dal lato interno del pannello; il corpo si
  // allunga verso il fondo quel tanto che basta (il fit dimezza la distanza
  // fronte→pannello perché il centro si sposta indietro di metà allungamento).
  const radiusMm = flexibleDuctOuterRadiusM(upperSpec.portDiameterMm) * 1000;
  const requiredDepthMm = Math.round(
    2 * ((SNAP_GAP_M + DRYWALL_PANEL_M) * 1000 + radiusMm + BEND_CLEARANCE_MM),
  );
  const existingManualDepthMm =
    existingPlenum && existingPlenum.catalogueBody === false
      ? existingPlenum.depthMm
      : 0;
  const fitDepthMm = Math.max(
    upperBody.depthMm,
    requiredDepthMm,
    existingManualDepthMm,
  );
  const protrusionMm =
    Math.ceil(
      (fitDepthMm + SNAP_GAP_M * 1000 + DRYWALL_PANEL_M * 1000 + BACK_PLAY_MM) /
        10,
    ) * 10;

  // Da qui in poi si lavora su una copia: l'input resta intatto anche se un
  // passaggio successivo (creazione plenum, sync) solleva.
  let working = structuredClone(project);
  if (!existingPlenum) working = addTerminalPlenum(working, terminal.id);
  const plenum = working.plenums.find((p) => p.attachmentId === terminal.id);
  if (!plenum)
    throw new Error(
      "Impossibile creare il plenum della bocchetta per la cassa.",
    );
  if (plenum.locked)
    throw new Error(
      "Plenum bloccato: sbloccalo prima di creare il finto pilastro.",
    );
  working = {
    ...working,
    plenums: working.plenums.map((p) =>
      p.id === plenum.id
        ? {
            ...p,
            connectionPosition: "upper" as const,
            ...(p.connectionPositions
              ? {
                  connectionPositions: p.connectionPositions.map(
                    () => "upper" as const,
                  ),
                }
              : {}),
          }
        : p,
    ),
  };

  const tangent = scale(subtract(span.end, span.start), 1 / span.lengthM);
  // Normale verso l'interno della stanza (il lato della bocchetta), ricavata
  // dal centroide del contorno così il verso del poligono non conta.
  const centroid = room.polygon.reduce((sum, point) => add(sum, point), {
    x: 0,
    y: 0,
  });
  centroid.x /= room.polygon.length;
  centroid.y /= room.polygon.length;
  const leftNormal = { x: -tangent.y, y: tangent.x };
  const inward =
    (centroid.x - span.start.x) * leftNormal.x +
      (centroid.y - span.start.y) * leftNormal.y >=
    0
      ? leftNormal
      : { x: -leftNormal.x, y: -leftNormal.y };

  const widthM = widthMm / 1000;
  const alongTerminal =
    (terminal.position.x - span.start.x) * tangent.x +
    (terminal.position.y - span.start.y) * tangent.y;
  const centerAlong = Math.max(
    widthM / 2 + SPAN_MARGIN_M,
    Math.min(span.lengthM - widthM / 2 - SPAN_MARGIN_M, alongTerminal),
  );
  const at = (alongM: number, inwardM: number) =>
    add(add(span.start, scale(tangent, alongM)), scale(inward, inwardM));
  const protrusionM = protrusionMm / 1000;
  const ring = [
    at(centerAlong - widthM / 2, 0),
    at(centerAlong + widthM / 2, 0),
    at(centerAlong + widthM / 2, protrusionM),
    at(centerAlong - widthM / 2, protrusionM),
  ];
  if (distance(ring[0], ring[3]) < 1e-9)
    throw new Error("Geometria della cassa non valida sulla parete.");

  // Altezza della fascia: dal soffitto (stesso top di pillarSpanM/drywall) al
  // bordo inferiore più basso fra bocchetta e corpo plenum, meno 10 mm, così
  // la faccia frontale resta sempre coperta dal pannello della trave.
  let beamHeightMm = 0;
  if (variant === "beam") {
    const terminalBottomM =
      (terminal.elevationM ?? 0) - wallTerminalExtentMm(terminal) / 2000;
    const plenumBottomM =
      (existingPlenum?.elevationM ?? terminal.elevationM ?? 0) -
      (existingPlenum?.heightMm ?? upperBody.heightMm) / 2000;
    const bottomM = Math.min(terminalBottomM, plenumBottomM) - 0.01;
    const ceilingM = minimumCeilingHeightM(project, room, ring);
    const topM =
      ceilingM > 0
        ? ceilingM
        : (room.ceilingHeightM ?? project.projectSettings.defaultHeightM);
    beamHeightMm =
      Math.ceil(Math.round((topM - bottomM) * 1000) / 10) * 10;
    if (beamCasingTooThin(protrusionMm, beamHeightMm))
      throw new Error(
        `Falsa trave troppo sottile: sporgenza ${protrusionMm} mm e altezza ${beamHeightMm} mm devono superare 25 mm (bocchetta troppo vicina al soffitto per la variante trave).`,
      );
  }

  if (variant === "beam") {
    working = addPillar(working, terminal.floorId, {
      kind: "beam",
      hollow: true,
      position: at(centerAlong, protrusionM / 2),
      rotation: Math.atan2(tangent.y, tangent.x),
      widthMm,
      depthMm: protrusionMm,
      heightMm: beamHeightMm,
    });
  } else {
    working = addDrywallFromOutline(working, terminal.floorId, ring);
  }
  const casing = working.pillars!.at(-1)!;

  // Spostamento esplicito sulla faccia frontale: centro a profondità/2 + 20 mm
  // dal filo esterno del pannello (convenzione di terminal-snap), stessa quota
  // e rotazione, più agganciata al muro.
  const frontPoint = at(centerAlong, protrusionM);
  const terminalCenter = add(
    frontPoint,
    scale(inward, (terminal.depthMm ?? 0) / 2000 + SNAP_GAP_M),
  );
  working = {
    ...working,
    airTerminals: working.airTerminals.map((t) =>
      t.id === terminal.id
        ? { ...t, position: terminalCenter, wallId: null }
        : t,
    ),
  };
  working = syncAttachedPlenums(working);
  // Il fit ha allungato il corpo oltre la scheda (catalogueBody false): se il
  // plenum era ancora in proposta, la scheda lo riporterebbe a 200 mm a ogni
  // lettura e il foro Ø248 tornerebbe "impossibile". Manuale lo conserva.
  working = {
    ...working,
    plenums: working.plenums.map((p) =>
      p.id === plenum.id && p.status === "proposed" && p.catalogueBody === false
        ? { ...p, status: "manual" as const }
        : p,
    ),
  };

  const savedCasing =
    working.pillars?.find((p) => p.id === casing.id) ?? casing;
  const notice =
    variant === "beam"
      ? `Falsa trave creata: ${widthMm} × ${protrusionMm} mm, alta ${savedCasing.heightMm} mm. Bocchetta spostata sulla faccia frontale; il corpo plenum verrà allungato dal fit in cassa (non più di catalogo) per far passare i flessibili.`
      : `Finto pilastro creato: ${widthMm} × ${protrusionMm} mm, alto ${savedCasing.heightMm} mm. Bocchetta spostata sulla faccia frontale; il corpo plenum verrà allungato dal fit in cassa (non più di catalogo) per far passare i flessibili.`;
  return {
    project: working,
    notice,
    variant,
    casingId: casing.id,
    widthMm,
    protrusionMm,
    heightMm: savedCasing.heightMm,
    fitDepthMm,
  };
}
