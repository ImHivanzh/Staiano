"use client";
import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Plenum, Project, Selection } from "@/schemas/project";
import { placedPlenumGeometry, machinePlenum } from "@/domain/ducted/placement";
import { ductedMachineElevationM } from "@/domain/ducted/machine";
import {
  plenumConnectionSide,
  plenumPortLocal,
  type PlenumConnectionSide,
  ATTACHED_PLENUM_COLLAR_LENGTH_M,
  trapezoidalNeckForTerminal,
  withCatalogueBody,
} from "@/domain/ducted/attached-plenums";
import {
  trapezoidalPlenumPieces,
  usesTrapezoidalShell,
} from "./trapezoidal-plenum-shell";
import { plenumTransitionGeometry } from "./plenum-transition";
import {
  layoutFromMachineGeometry,
  portRotation,
  type PlenumLayout,
} from "./plenum-layout";
import { DuctedMachineBody } from "./DuctedMachineBody";
import {
  beamCasingPanels,
  casingPanels,
  isHollowBeam,
  isPanelled,
  pillarSpanM,
} from "@/domain/geometry/pillars";
import { plenumMaterial } from "@/domain/ducted/plenum-material";
import { directPlenumTerminal } from "@/domain/ducted/attached-plenums";
import {
  attachedPlenumFaces,
  plenumFaceGeometry,
  type PlenumOpening,
} from "./plenum-shell";
import { airTerminalFamilyAtVersion } from "@/domain/catalogs/air-terminals";
import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import { XRAY_TAG } from "./xray";

function AttachedPlenumShell({
  plenum,
  ports,
  green,
  selected,
  inlet,
  realistic = false,
}: {
  plenum: Plenum;
  ports: {
    side: PlenumConnectionSide;
    x: number;
    y: number;
    z: number;
    radius: number;
  }[];
  green: boolean;
  selected: boolean;
  inlet: PlenumOpening | null;
  realistic?: boolean;
}) {
  const w = plenum.widthMm / 1000,
    h = plenum.heightMm / 1000,
    d = plenum.depthMm / 1000;
  const faces = useMemo(
    () => attachedPlenumFaces(w, h, d, ports, inlet),
    [w, h, d, ports, inlet],
  );
  useEffect(
    () => () => {
      for (const face of faces) face.geometry.dispose();
    },
    [faces],
  );
  // Render: lamiera zincata chiara o isolamento bianco, mai il verde di modifica.
  const bodyColor = realistic
    ? green
      ? "#e5e5df"
      : "#c6cbcc"
    : selected
      ? "#67c8de"
      : green
        ? "#a6c77a"
        : "#aebbbd";
  const edgeColor = realistic ? "#bfc4c5" : selected ? "#67c8de" : "#b7bdbd";
  return (
    <group>
      {faces.map((face) => (
        <mesh
          key={face.side}
          geometry={face.geometry}
          position={face.position}
          rotation={face.rotation}
          castShadow
          receiveShadow
        >
          <meshStandardMaterial
            attach="material-0"
            color={bodyColor}
            metalness={realistic ? (green ? 0.05 : 0.62) : green ? 0.08 : 0.65}
            roughness={realistic ? (green ? 0.82 : 0.38) : green ? 0.85 : 0.4}
          />
          <meshStandardMaterial
            attach="material-1"
            color={edgeColor}
            metalness={realistic ? 0.62 : 0.65}
            roughness={realistic ? 0.38 : 0.45}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Plenum trapezoidale EDLS/EDLH: lamiere del profilo del disegno, bocca aperta sul diffusore. */
function TrapezoidalPlenumShell({
  plenum,
  mounting,
  neckMm,
  ports,
  green,
  selected,
  realistic = false,
}: {
  plenum: Plenum;
  mounting: "ceiling" | "wall";
  /** Larghezza di tabella del collo (65 FA, 75 FB). */
  neckMm: number;
  ports: { side: PlenumConnectionSide; x: number; radius: number }[];
  green: boolean;
  selected: boolean;
  realistic?: boolean;
}) {
  const length = plenum.widthMm / 1000;
  const endSide = mounting === "ceiling" ? "top" : "rear";
  const backSide = mounting === "ceiling" ? "rear" : "top";
  const pieces = useMemo(
    () =>
      trapezoidalPlenumPieces(
        length,
        mounting,
        ports.filter((p) => p.side === endSide),
        ports.filter((p) => p.side === backSide),
        neckMm,
      ),
    [length, mounting, neckMm, ports, endSide, backSide],
  );
  useEffect(
    () => () => {
      for (const piece of pieces) piece.geometry.dispose();
    },
    [pieces],
  );
  const bodyColor = realistic
    ? green
      ? "#e5e5df"
      : "#c6cbcc"
    : selected
      ? "#67c8de"
      : green
        ? "#a6c77a"
        : "#aebbbd";
  const edgeColor = realistic ? "#bfc4c5" : selected ? "#67c8de" : "#b7bdbd";
  return (
    <group>
      {pieces.map((piece, i) =>
        piece.kind === "cap" ? (
          <mesh key={i} geometry={piece.geometry} castShadow receiveShadow>
            <meshStandardMaterial
              color={edgeColor}
              metalness={realistic ? 0.62 : 0.65}
              roughness={realistic ? 0.38 : 0.45}
              side={THREE.DoubleSide}
            />
          </mesh>
        ) : (
          <mesh key={i} geometry={piece.geometry} castShadow receiveShadow>
            <meshStandardMaterial
              attach="material-0"
              color={bodyColor}
              metalness={
                realistic ? (green ? 0.05 : 0.62) : green ? 0.08 : 0.65
              }
              roughness={realistic ? (green ? 0.82 : 0.38) : green ? 0.85 : 0.4}
            />
            <meshStandardMaterial
              attach="material-1"
              color={edgeColor}
              metalness={realistic ? 0.62 : 0.65}
              roughness={realistic ? 0.38 : 0.45}
            />
          </mesh>
        ),
      )}
    </group>
  );
}

export function MachinePlenumShell({
  layout,
  selected,
  realistic = false,
  direct = null,
}: {
  layout: PlenumLayout;
  selected: boolean;
  realistic?: boolean;
  /** Bocchetta applicata direttamente: apertura sul fondo o sulla faccia frontale. */
  direct?: {
    side: "bottom" | "front";
    opening: { radius: number } | { width: number; height: number };
  } | null;
}) {
  const [w, h] = layout.body;
  const depth = layout.boxDepthM;
  // Apertura circolare o rettangolare della bocchetta diretta.
  const directSide = direct?.side;
  const directRadius =
    direct && "radius" in direct.opening ? direct.opening.radius : 0;
  const directWidth =
    direct && "width" in direct.opening ? direct.opening.width : 0;
  const directHeight =
    direct && "width" in direct.opening ? direct.opening.height : 0;
  const directHole =
    directRadius > 0 ? { x: 0, y: 0, radius: directRadius } : null;
  const directRect =
    directWidth > 0 && directHeight > 0
      ? { width: directWidth, height: directHeight }
      : null;
  const face = useMemo(
    () =>
      plenumFaceGeometry(
        w,
        h,
        [
          ...layout.ports
            .filter((port) => port.face === "front")
            .map((port) => ({
              x: port.position[0],
              y: port.position[1],
              radius: port.diameterM / 2,
            })),
          ...(directSide === "front" && directHole ? [directHole] : []),
        ],
        directSide === "front" ? (directRect ?? undefined) : undefined,
      ),
    [w, h, layout.ports, directSide, directRadius, directWidth, directHeight],
  );
  // Side walls: rotated ±90° about Y, so wall-local x runs along the box depth.
  const walls = useMemo(
    () =>
      ([-1, 1] as const).map((side) =>
        plenumFaceGeometry(
          depth,
          h,
          layout.ports
            .filter((port) => port.face === (side > 0 ? "right" : "left"))
            .map((port) => ({
              x:
                -side *
                (port.position[2] - layout.transitionDepthM - depth / 2),
              y: port.position[1],
              radius: port.diameterM / 2,
            })),
        ),
      ),
    [depth, h, layout.ports, layout.transitionDepthM],
  );
  useEffect(
    () => () => {
      face.dispose();
      for (const wall of walls) wall.dispose();
    },
    [face, walls],
  );
  // Fondo con foro per la bocchetta: la lamiera si interrompe sul collo.
  const bottom = useMemo(
    () =>
      directSide === "bottom"
        ? plenumFaceGeometry(
            w,
            depth,
            directHole ? [directHole] : [],
            directRect ?? undefined,
          )
        : null,
    [w, depth, directSide, directRadius, directWidth, directHeight],
  );
  useEffect(() => () => bottom?.dispose(), [bottom]);
  const color =
    selected && !realistic ? "#67c8de" : realistic ? "#c6cbcc" : "#aebdc0";
  const metalness = realistic ? 0.62 : 0.65;
  const roughness = realistic ? 0.38 : 0.4;
  return (
    <group position={[0, 0, layout.transitionDepthM]}>
      <mesh geometry={face} position={[0, 0, depth]} castShadow receiveShadow>
        <meshStandardMaterial
          color={color}
          metalness={metalness}
          roughness={roughness}
          side={THREE.DoubleSide}
        />
      </mesh>
      {([-1, 1] as const).map((side, i) => (
        <group key={side}>
          <mesh
            geometry={walls[i]}
            position={[(side * w) / 2, 0, depth / 2]}
            rotation={[0, (side * Math.PI) / 2, 0]}
          >
            <meshStandardMaterial
              color={color}
              metalness={metalness}
              roughness={roughness}
              side={THREE.DoubleSide}
            />
          </mesh>
          {side === -1 && bottom ? (
            <mesh
              geometry={bottom}
              position={[0, -h / 2, depth / 2]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <meshStandardMaterial
                color={color}
                metalness={metalness}
                roughness={roughness}
                side={THREE.DoubleSide}
              />
            </mesh>
          ) : (
            <mesh position={[0, (side * h) / 2, depth / 2]}>
              <boxGeometry args={[w, 0.0015, depth]} />
              <meshStandardMaterial
                color={color}
                metalness={metalness}
                roughness={roughness}
              />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}

function NumberLabel({
  label,
  position,
  width,
  rotation = 0,
}: {
  label: string;
  position: [number, number, number];
  width: number;
  /** Gira l'etichetta con il plenum: gli stacchi numerati restano allineati. */
  rotation?: number;
}) {
  const map = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 384;
    canvas.height = 128;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#123645";
    context.fillRect(0, 0, 384, 128);
    context.fillStyle = "#fff";
    context.font = "600 58px Arial";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, 192, 66);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }, [label]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <sprite position={position} scale={[width, width / 3, 1]} renderOrder={5}>
      <spriteMaterial
        map={map}
        depthTest={false}
        depthWrite={false}
        rotation={rotation}
      />
    </sprite>
  );
}

/** L'etichetta segue il plenum ma non appare mai capovolta. */
function readableRotation(rotation: number) {
  const degrees = ((((rotation * 180) / Math.PI) % 360) + 360) % 360;
  return degrees > 90 && degrees <= 270 ? rotation + Math.PI : rotation;
}

/** Saved custom body dimensions, real counted and numbered port geometry. */
export function PlenumBody({
  layout,
  labels = true,
  selected = false,
  labelRotation = 0,
  realistic = false,
  direct = null,
}: {
  layout: PlenumLayout;
  labels?: boolean;
  selected?: boolean;
  /** Rotazione del plenum: le etichette degli stacchi girano con il corpo. */
  labelRotation?: number;
  /** Render F4/dossier: lamiera fotografica, selezione ignorata. */
  realistic?: boolean;
  /** Bocchetta applicata direttamente: apertura sul corpo. */
  direct?: {
    side: "bottom" | "front";
    opening: { radius: number } | { width: number; height: number };
  } | null;
}) {
  const [width, height] = layout.body;
  const transition = useMemo(
    () =>
      plenumTransitionGeometry(
        layout.inlet,
        [width, height],
        layout.transitionDepthM,
      ),
    [layout.inlet, width, height, layout.transitionDepthM],
  );
  useEffect(() => () => transition.dispose(), [transition]);
  return (
    <group>
      {layout.transitionDepthM > 0 && (
        <mesh geometry={transition}>
          <meshStandardMaterial
            color={realistic ? "#b9c1c3" : "#aebfc6"}
            metalness={realistic ? 0.62 : 0.6}
            roughness={realistic ? 0.34 : 0.32}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      <MachinePlenumShell
        layout={layout}
        selected={selected}
        realistic={realistic}
        direct={direct}
      />
      {layout.ports.map((port) => {
        // 1,5 mm in meno della bocca del tubo: il flessibile ci scivola sopra
        // senza compenetrare il collare. Il foro nella lamiera resta pieno.
        const collar = Math.max(port.diameterM / 2 - 0.0015, 0.001);
        return (
          <group
            key={port.branch.id}
            position={port.position}
            rotation={portRotation(port)}
          >
            {/* Collare incassato: cilindro verso l'interno, anello sulla faccia. */}
            <mesh
              position={[0, 0, -port.collarLengthM / 2]}
              rotation={[Math.PI / 2, 0, 0]}
            >
              <cylinderGeometry
                args={[collar, collar, port.collarLengthM, 32, 1, true]}
              />
              <meshStandardMaterial
                color="#d1dde0"
                metalness={0.68}
                roughness={0.22}
                side={THREE.DoubleSide}
              />
            </mesh>
            <mesh position={[0, 0, 0]}>
              <ringGeometry args={[collar - 0.0015, collar, 32]} />
              <meshStandardMaterial
                color="#b8c6c8"
                metalness={0.7}
                side={THREE.DoubleSide}
              />
            </mesh>
            <mesh position={[0, 0, -port.collarLengthM * 0.35]}>
              <torusGeometry args={[collar, 0.002, 6, 32]} />
              <meshStandardMaterial
                color="#b8c6c8"
                metalness={0.7}
                roughness={0.35}
              />
            </mesh>
            {labels && (
              <NumberLabel
                label={`${port.number} · Ø${port.branch.diameterMm}`}
                position={[0, port.diameterM / 2 + 0.065, 0]}
                width={Math.max(port.diameterM * 1.4, 0.23)}
                rotation={labelRotation}
              />
            )}
          </group>
        );
      })}
    </group>
  );
}

type DirectPlenumOpening = {
  side: "bottom" | "front";
  opening: { radius: number } | { width: number; height: number };
};

function PlenumMesh({
  project,
  plenum: saved,
  selected,
  realistic = false,
}: {
  project: Project;
  plenum: Plenum;
  selected: boolean;
  realistic?: boolean;
}) {
  const plenum = useMemo(
    () => withCatalogueBody(project, saved),
    [project, saved],
  );
  const geometry = useMemo(
    () => placedPlenumGeometry(project, plenum),
    [project, plenum],
  );
  const layout = useMemo(
    () => (geometry ? layoutFromMachineGeometry(geometry) : null),
    [geometry],
  );
  const directTerminal = useMemo(
    () => directPlenumTerminal(project, plenum),
    [project, plenum],
  );
  const directSide = directTerminal
    ? directTerminal.mounting === "ceiling"
      ? ("bottom" as const)
      : ("front" as const)
    : undefined;
  const directLayout = useMemo(() => {
    if (!directTerminal || !layout) return layout;
    const total = Math.max(0.2, plenum.depthMm / 1000);
    const transition = Math.min(
      layout.transitionDepthM,
      Math.max(0.02, total - 0.15),
    );
    return {
      ...layout,
      body: [plenum.widthMm / 1000, plenum.heightMm / 1000, total] as [
        number,
        number,
        number,
      ],
      transitionDepthM: transition,
      boxDepthM: Math.max(0.02, total - transition),
      ports: layout.ports.filter(
        (port) => !port.branch.terminalIds.includes(directTerminal.id),
      ),
    };
  }, [directTerminal, layout, plenum.widthMm, plenum.heightMm, plenum.depthMm]);
  const direct = useMemo<DirectPlenumOpening | null>(() => {
    if (!directTerminal || !directSide) return null;
    const family = airTerminalFamilyAtVersion(
      directTerminal.family,
      directTerminal.catalogVersion,
    );
    const variant = family?.variants.find(
      (item) => item.id === directTerminal.productId,
    );
    const nominal =
      variant?.nominalDiameterMm ??
      directTerminal.commercialOptions?.mountingDuctDiameterMm;
    // Il foro non può superare la faccia: un cambio misura della bocchetta non
    // deve far sparire l'apertura in silenzio.
    const faceWidth = Math.max(0.01, plenum.widthMm / 1000 - 0.01);
    const faceHeight = Math.max(
      0.01,
      (directSide === "bottom"
        ? (directLayout?.boxDepthM ?? plenum.depthMm / 1000)
        : plenum.heightMm / 1000) - 0.01,
    );
    if (directTerminal.shape === "circle" && nominal) {
      const radius = Math.min(nominal / 2000, faceWidth / 2, faceHeight / 2);
      return radius > 0.005 ? { side: directSide, opening: { radius } } : null;
    }
    const width = Math.min(
      Math.max(0.02, airTerminalFaceWidthMm(directTerminal) / 1000 - 0.012),
      faceWidth,
    );
    const height = Math.min(
      Math.max(
        0.02,
        (directSide === "bottom"
          ? (directTerminal.depthMm ?? 0)
          : directTerminal.heightMm) /
          1000 -
          0.012,
      ),
      faceHeight,
    );
    return width > 0.005 && height > 0.005
      ? { side: directSide, opening: { width, height } }
      : null;
  }, [
    directTerminal,
    directSide,
    directLayout,
    plenum.widthMm,
    plenum.heightMm,
    plenum.depthMm,
  ]);
  if (plenum.attachmentId !== undefined && !geometry && !directTerminal) {
    const count = plenum.portCount ?? 1;
    const radius = (plenum.portDiameterMm ?? 160) / 2000;
    const sides = Array.from({ length: count }, (_, i) =>
      plenumConnectionSide(project, plenum, i),
    );
    const totals: Record<string, number> = {};
    for (const side of sides) totals[side] = (totals[side] ?? 0) + 1;
    const seen: Record<string, number> = {};
    const ordinals = sides.map((side) => {
      const ordinal = seen[side] ?? 0;
      seen[side] = ordinal + 1;
      return ordinal;
    });
    const ports = sides.map((side, i) => ({
      side,
      ...plenumPortLocal(plenum, side, ordinals[i], totals[side], 0),
      radius,
    }));
    const terminal = project.airTerminals.find(
      (terminal) => terminal.id === plenum.attachmentId,
    );
    const family =
      terminal &&
      airTerminalFamilyAtVersion(terminal.family, terminal.catalogVersion);
    const variant = family?.variants.find(
      (variant) => variant.id === terminal?.productId,
    );
    const side = terminal?.mounting === "ceiling" ? "bottom" : "front";
    const circular =
      terminal?.shape === "circle" || terminal?.family.startsWith("EDSC-");
    const nominal =
      variant?.nominalDiameterMm ??
      terminal?.commercialOptions?.mountingDuctDiameterMm;
    const inlet: PlenumOpening | null = !terminal
      ? null
      : circular
        ? nominal
          ? { side, radius: nominal / 2000 }
          : null
        : {
            side,
            width: Math.max(0.001, plenum.widthMm / 1000 - 0.024),
            height: Math.max(
              0.001,
              (side === "bottom" ? plenum.depthMm : plenum.heightMm) / 1000 -
                0.024,
            ),
          };
    const renderPorts =
      inlet && "radius" in inlet
        ? [
            ...ports,
            {
              side: inlet.side,
              ...plenumPortLocal(plenum, inlet.side, 0, 1, 0),
              radius: inlet.radius,
            },
          ]
        : ports;
    const green = plenumMaterial(plenum) === "insulated";
    return (
      <group>
        {terminal && usesTrapezoidalShell(plenum, terminal) ? (
          <TrapezoidalPlenumShell
            neckMm={trapezoidalNeckForTerminal(terminal)}
            plenum={plenum}
            mounting={terminal.mounting === "ceiling" ? "ceiling" : "wall"}
            ports={ports}
            green={green}
            selected={selected}
            realistic={realistic}
          />
        ) : (
          <AttachedPlenumShell
            plenum={plenum}
            ports={ports}
            green={green}
            selected={selected}
            inlet={inlet}
            realistic={realistic}
          />
        )}
        {renderPorts.map((local, i) => {
          const side = local.side;
          // 1,5 mm in meno della bocca del tubo: il flessibile ci scivola sopra
          // senza compenetrare il collare (le superfici coincidenti sfarfallano).
          const radius = Math.max(local.radius - 0.0015, 0.001);
          // Collare incassato dentro il corpo: l'asse locale del gruppo punta
          // fuori solo su alcune facce, quindi il verso va scelto per lato.
          const inward =
            side === "right" || side === "rear" || side === "bottom" ? 1 : -1;
          return (
            <group
              key={i}
              position={[local.x, local.z, local.y]}
              rotation={
                side === "top" || side === "bottom"
                  ? [0, 0, 0]
                  : side === "left" || side === "right"
                    ? [0, 0, Math.PI / 2]
                    : [Math.PI / 2, 0, 0]
              }
            >
              <mesh
                position={[
                  0,
                  (inward * ATTACHED_PLENUM_COLLAR_LENGTH_M) / 2,
                  0,
                ]}
              >
                <cylinderGeometry
                  args={[
                    radius,
                    radius,
                    ATTACHED_PLENUM_COLLAR_LENGTH_M,
                    40,
                    1,
                    true,
                  ]}
                />
                <meshStandardMaterial
                  color="#b8c1c2"
                  metalness={0.7}
                  roughness={0.35}
                  side={THREE.DoubleSide}
                />
              </mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
                <ringGeometry args={[radius - 0.0015, radius, 40]} />
                <meshStandardMaterial
                  color="#d0d4d4"
                  metalness={0.7}
                  roughness={0.3}
                  side={THREE.DoubleSide}
                />
              </mesh>
              <mesh
                rotation={[Math.PI / 2, 0, 0]}
                position={[0, inward * ATTACHED_PLENUM_COLLAR_LENGTH_M, 0]}
              >
                <ringGeometry args={[radius - 0.0015, radius, 40]} />
                <meshStandardMaterial
                  color="#d0d4d4"
                  metalness={0.7}
                  roughness={0.3}
                  side={THREE.DoubleSide}
                />
              </mesh>
            </group>
          );
        })}
      </group>
    );
  }
  return (
    <group position={[0, 0, -plenum.depthMm / 2000]}>
      {directLayout ? (
        <PlenumBody
          layout={directLayout}
          selected={selected}
          labels={selected && !realistic}
          labelRotation={readableRotation(-plenum.rotation)}
          realistic={realistic}
          direct={direct}
        />
      ) : (
        <mesh position={[0, 0, plenum.depthMm / 2000]}>
          <boxGeometry
            args={[
              plenum.widthMm / 1000,
              plenum.heightMm / 1000,
              plenum.depthMm / 1000,
            ]}
          />
          <meshStandardMaterial color="#9abac6" wireframe />
        </mesh>
      )}
    </group>
  );
}

export function SystemMeshes({
  project,
  activeFloorId,
  selection,
  onSelect,
  isolatedRoomId,
  hideDuctedMachines = false,
  ghostBeams = false,
  realistic = false,
}: {
  project: Project;
  activeFloorId: string;
  selection: Selection[];
  onSelect: (s: Selection) => void;
  isolatedRoomId?: string;
  hideDuctedMachines?: boolean;
  ghostBeams?: boolean;
  /** Render F4/dossier: materiali fotografici. */
  realistic?: boolean;
}) {
  const chosen = (id: string) => selection.some((s) => s.id === id);
  const { gl } = useThree();
  // Solo i plenum salvati sono oggetti fisici: né la macchina né la bocchetta
  // ne mostrano uno finché l'operatore non lo crea con lo strumento Plenum.
  // Il plenum di catalogo resta nella distinta, senza corpo nel modello 3D.
  const plenums = project.plenums;
  const plenumCount = plenums.filter(
    (plenum) =>
      plenum.floorId === activeFloorId &&
      (!isolatedRoomId || plenum.roomId === isolatedRoomId),
  ).length;
  useEffect(() => {
    gl.domElement.setAttribute("data-plenum-count", String(plenumCount));
    return () => {
      gl.domElement.removeAttribute("data-plenum-count");
    };
  }, [gl, plenumCount]);
  return (
    <group userData={{ [XRAY_TAG]: "system" }}>
      {(project.pillars ?? [])
        .filter((c) => c.floorId === activeFloorId && isPanelled(c))
        .map((c) => {
          const [low, high] = pillarSpanM(project, c);
          const hollow = isHollowBeam(c);
          const panels = hollow
            ? beamCasingPanels(c, low, high)
            : casingPanels(c);
          // Elemento cavo a pannelli: l'interno resta libero.
          const name = hollow ? "Falsa trave" : "Finto pilastro";
          return (
            <group
              key={c.id}
              name={`${name} ${c.id}`}
              userData={{ sketchupGroup: true }}
              position={[c.position.x, (low + high) / 2, c.position.y]}
              rotation={[0, -c.rotation, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelect({ kind: "device", id: c.id });
              }}
            >
              {(panels.length
                ? panels
                : [
                    {
                      x: 0,
                      y: 0,
                      widthM: c.widthMm / 1000,
                      depthM: c.depthMm / 1000,
                    },
                  ]
              ).map((panel, index) => {
                const panelLow = panel.lowM ?? low,
                  panelHigh = panel.highM ?? high;
                return (
                  <mesh
                    key={index}
                    position={[
                      panel.x,
                      (panelLow + panelHigh) / 2 - (low + high) / 2,
                      panel.y,
                    ]}
                    castShadow
                    receiveShadow
                  >
                    <boxGeometry
                      args={[panel.widthM, panelHigh - panelLow, panel.depthM]}
                    />
                    <meshStandardMaterial
                      color={chosen(c.id) ? "#8fbbc4" : "#e8e1d1"}
                      roughness={0.91}
                    />
                  </mesh>
                );
              })}
            </group>
          );
        })}
      {(project.pillars ?? [])
        .filter((c) => c.floorId === activeFloorId && !isPanelled(c))
        .map((c) => {
          // Nel render le travi piene non si mostrano affatto: come vetro il
          // tracer le fa lastre piene e il raster le tinge sopra gli impianti.
          // La falsa trave è cartongesso vero e resta visibile.
          if (ghostBeams && c.kind === "beam") return null;
          const [low, high] = pillarSpanM(project, c);
          return (
            <mesh
              key={c.id}
              name={`${c.kind === "beam" ? "Trave" : "Pilastro"} ${c.id}`}
              userData={{ sketchupGroup: true }}
              position={[c.position.x, (low + high) / 2, c.position.y]}
              rotation={[0, -c.rotation, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelect({ kind: "device", id: c.id });
              }}
              castShadow
              receiveShadow
            >
              <boxGeometry
                args={[c.widthMm / 1000, high - low, c.depthMm / 1000]}
              />
              <meshStandardMaterial
                color={
                  chosen(c.id)
                    ? "#8fbbc4"
                    : c.kind === "beam"
                      ? "#b9b2a6"
                      : "#adb4ad"
                }
                roughness={0.85}
              />
            </mesh>
          );
        })}
      {!hideDuctedMachines &&
        project.hvacSystems
          .filter((s) => s.type === "ducted" && !s.fanCoilId)
          .flatMap((s) =>
            s.indoorUnits
              .filter(
                (u) =>
                  u.floorId === activeFloorId &&
                  (!isolatedRoomId || u.roomId === isolatedRoomId),
              )
              .map((u) => (
                <group
                  key={u.id}
                  name={`Unità canalizzata ${u.productId}`}
                  userData={{ sketchupGroup: true }}
                  position={[
                    u.position.x,
                    ductedMachineElevationM(project, s, u),
                    u.position.y,
                  ]}
                  rotation={[0, -u.rotation, 0]}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect({ kind: "device", id: u.id });
                  }}
                >
                  <DuctedMachineBody item={u} selected={chosen(u.id)} />
                  {/* Fronte visibile dall'alto: distingue 0° da 180°. */}
                  <mesh
                    position={[
                      0,
                      u.heightMm / 2000 + 0.002,
                      u.depthMm / 2000 - 0.03,
                    ]}
                  >
                    <boxGeometry
                      args={[(u.widthMm / 1000) * 0.8, 0.004, 0.03]}
                    />
                    <meshStandardMaterial color="#00aeef" />
                  </mesh>
                </group>
              )),
          )}
      {plenums
        .filter(
          (pl) =>
            pl.floorId === activeFloorId &&
            (!isolatedRoomId || pl.roomId === isolatedRoomId),
        )
        .map((pl) => {
          // La posa salvata può essere stantia: i plenum macchina "proposed"
          // seguono la geometria calcolata, gli altri restano come sono.
          const pose =
            pl.status === "proposed" &&
            pl.systemId !== null &&
            !project.airTerminals.some(
              (terminal) => terminal.id === pl.attachmentId,
            )
              ? machinePlenum(project, pl.systemId, pl.use)
              : null;
          const position = pose?.position ?? pl.position;
          const rotation = pose?.rotation ?? pl.rotation;
          return (
            <group
              key={pl.id}
              name={`Plenum ${pl.id}`}
              userData={{ sketchupGroup: true }}
              position={[
                position.x,
                pose?.elevationM ?? pl.elevationM ?? 2,
                position.y,
              ]}
              rotation={[0, -rotation, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelect({
                  kind: "device",
                  id: pl.id.startsWith("terminal-plenum:")
                    ? pl.attachmentId!
                    : pl.id.startsWith("machine-plenum:")
                      ? project.hvacSystems.find((s) => s.id === pl.systemId)!
                          .indoorUnits[0].id
                      : pl.id,
                });
              }}
            >
              <PlenumMesh
                project={project}
                plenum={pl}
                selected={chosen(pl.id)}
                realistic={realistic}
              />
            </group>
          );
        })}
    </group>
  );
}
