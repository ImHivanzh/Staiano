/** Modello del configuratore grafico: stacchi per faccia, in millimetri. */
import type { Plenum, Project } from "@/schemas/project";
import {
  plenumConnectionSide,
  plenumPortLocal,
  type PlenumConnectionSide,
} from "./attached-plenums";
import { DEFAULT_MACHINE_PLENUM_DESIGN } from "./machine-plenum";
import { placedPlenumGeometry } from "./placement";

export type EditorPort = {
  index: number;
  face: PlenumConnectionSide;
  u: number;
  v: number;
  diameterMm: number;
  terminalId?: string;
};
export type PlenumLayout = {
  /** Corpo macchina: stacchi spostabili fra frontale e fianchi. */
  machine: boolean;
  widthMm: number;
  heightMm: number;
  depthMm: number;
  /** Macchina: scatola più raccordo e collari, l'ingombro da ordinare. */
  totalDepthMm: number;
  ports: EditorPort[];
};

export const replacePlenum = (project: Project, plenum: Plenum): Project => ({
  ...project,
  plenums: project.plenums.map((item) =>
    item.id === plenum.id ? plenum : item,
  ),
});

/** Misure della faccia: lato orizzontale e verticale del disegno. */
export function faceSize(
  face: PlenumConnectionSide,
  body: Pick<PlenumLayout, "widthMm" | "heightMm" | "depthMm">,
): { a: number; b: number } {
  return face === "left" || face === "right"
    ? { a: body.depthMm, b: body.heightMm }
    : face === "top" || face === "bottom"
      ? { a: body.widthMm, b: body.depthMm }
      : { a: body.widthMm, b: body.heightMm };
}

export function plenumLayout(project: Project, plenum: Plenum): PlenumLayout {
  const geometry = placedPlenumGeometry(
    replacePlenum(project, plenum),
    plenum,
  );
  if (geometry) {
    const widthMm = geometry.bodyWidthMm!,
      heightMm = geometry.bodyHeightMm!,
      depthMm = geometry.boxDepthMm!;
    return {
      machine: true,
      widthMm,
      heightMm,
      depthMm,
      totalDepthMm: geometry.totalDepthMm!,
      ports: geometry.ports.map((port) => {
        const face = port.face ?? "front";
        return {
          index: port.number - 1,
          face,
          u:
            face === "front"
              ? port.centerMm[0] / widthMm
              : (port.centerMm[2] - geometry.transitionDepthMm!) / depthMm -
                0.5,
          v: port.centerMm[1] / heightMm,
          diameterMm: port.diameterMm,
          terminalId: port.branch.terminalIds[0],
        };
      }),
    };
  }
  const count = plenum.portCount ?? 1;
  const faces = Array.from({ length: count }, (_, i) =>
    plenumConnectionSide(project, plenum, i),
  );
  const terminal = project.airTerminals.find(
    (item) => item.id === plenum.attachmentId,
  );
  const ports = faces.map((face, index) => {
    const same = faces.filter((other) => other === face).length;
    const local = plenumPortLocal(
      plenum,
      face,
      faces.slice(0, index).filter((other) => other === face).length,
      same,
      0,
      terminal ? !!terminal.wallVertical : undefined,
      plenum.portPositions?.[index],
    );
    const side = face === "left" || face === "right",
      flat = face === "top" || face === "bottom";
    return {
      index,
      face,
      u: side ? (local.y * 1000) / plenum.depthMm : (local.x * 1000) / plenum.widthMm,
      v: flat ? (local.y * 1000) / plenum.depthMm : (local.z * 1000) / plenum.heightMm,
      diameterMm: plenum.portDiameterMm ?? 160,
    };
  });
  return {
    machine: false,
    widthMm: plenum.widthMm,
    heightMm: plenum.heightMm,
    depthMm: plenum.depthMm,
    totalDepthMm: plenum.depthMm,
    ports,
  };
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/**
 * Scrive nel plenum il disegno corrente con le modifiche: misure e posizioni di
 * tutti gli stacchi restano ferme, così ne cambia solo quello toccato.
 */
export function editPlenum(
  layout: PlenumLayout,
  plenum: Plenum,
  change: {
    port?: { index: number; face: PlenumConnectionSide; u: number; v: number };
    size?: Partial<Pick<PlenumLayout, "widthMm" | "heightMm" | "depthMm">>;
  },
): Plenum {
  const size = (key: "widthMm" | "heightMm" | "depthMm") =>
    Math.round(
      clamp(
        change.size?.[key] ?? layout[key],
        100,
        key === "depthMm" ? 2000 : 5000,
      ),
    );
  const widthMm = size("widthMm"),
    heightMm = size("heightMm"),
    depthMm = size("depthMm");
  const ports = layout.ports.map((port) =>
    port.index === change.port?.index ? { ...port, ...change.port } : port,
  );
  const length = Math.max(0, ...ports.map((port) => port.index + 1));
  const at = (index: number) => ports.find((port) => port.index === index);
  const portPositions = Array.from({ length }, (_, i) => {
    const port = at(i);
    return port
      ? { u: clamp(port.u, -0.5, 0.5), v: clamp(port.v, -0.5, 0.5) }
      : null;
  });
  const base: Plenum = {
    ...plenum,
    portPositions,
    status: "manual",
    catalogueBody: false,
  };
  // Cambiare solo le misure non fissa gli stacchi di bocchetta.
  if (!layout.machine)
    return {
      ...base,
      portPositions: change.port ? portPositions : plenum.portPositions,
      widthMm,
      heightMm,
      depthMm,
    };
  const faces = Array.from({ length }, (_, i) => {
    const face = at(i)?.face;
    return face === "left" || face === "right" ? face : "front";
  });
  const designSettings = {
    ...DEFAULT_MACHINE_PLENUM_DESIGN,
    ...plenum.designSettings,
    faceWidthMm: widthMm,
    faceHeightMm: heightMm,
    minimumBoxDepthMm: depthMm,
  };
  return {
    ...base,
    widthMm,
    heightMm,
    depthMm,
    designSettings,
    connectionPositions: faces,
    connectionPosition: faces.every((face) => face === faces[0])
      ? faces[0]
      : undefined,
  };
}

/** Stacchi che escono dalla faccia o si toccano: da segnalare prima di applicare. */
export function portIssues(layout: PlenumLayout): Set<number> {
  const bad = new Set<number>();
  for (const port of layout.ports) {
    const face = faceSize(port.face, layout);
    const radius = port.diameterMm / 2;
    if (
      Math.abs(port.u) * face.a + radius > face.a / 2 + 0.5 ||
      Math.abs(port.v) * face.b + radius > face.b / 2 + 0.5
    )
      bad.add(port.index);
    for (const other of layout.ports)
      if (
        other.index > port.index &&
        other.face === port.face &&
        Math.hypot((other.u - port.u) * face.a, (other.v - port.v) * face.b) <
          (port.diameterMm + other.diameterMm) / 2 - 0.5
      )
        bad.add(port.index).add(other.index);
  }
  return bad;
}
