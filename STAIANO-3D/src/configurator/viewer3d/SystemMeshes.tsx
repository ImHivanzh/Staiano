"use client";
import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Pillar, Plenum, Project, Selection } from "@/schemas/project";
import { placedPlenumGeometry, machinePlenum } from "@/domain/ducted/placement";
import { ductedMachineElevationM } from "@/domain/ducted/machine";
import {
  plenumConnectionSide,
  plenumPortLocal,
  type PlenumConnectionSide,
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
  frontOpeningForCasing,
  isHollowBeam,
  isPanelled,
  pillarInRoom,
  pillarSpanM,
} from "@/domain/geometry/pillars";
import { plenumMaterial } from "@/domain/ducted/plenum-material";
import { directCeilingElevationM, directPlenumTerminal } from "@/domain/ducted/attached-plenums";
import {
  attachedPlenumFaces,
  attachedPlenumInlet,
  directPlenumNeckCenterZ,
  directPlenumOpening,
  plenumFaceGeometry,
  plenumOpeningFaceMm,
  type DirectPlenumOpening,
  type PlenumOpening,
} from "./plenum-shell";
import { airTerminalFamilyAtVersion } from "@/domain/catalogs/air-terminals";
import { airTerminalFaceWidthMm, airTerminalRenderDepthMm } from "@/domain/air-terminals/geometry";
import { XRAY_TAG } from "./xray";
import { isSlotOnlyTerminal } from "./wall-penetrations";

/** Lamiera zincata del render: anche il plenum isolato è zincato, mai verde. */
const INSULATED_GREEN = "#c6cbcc";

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
  // Render: lamiera zincata chiara o isolamento verde, mai il ciano di modifica.
  const bodyColor = realistic
    ? green
      ? INSULATED_GREEN
      : "#c6cbcc"
    : selected
      ? "#67c8de"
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
            metalness={realistic ? 0.62 : 0.65}
            roughness={realistic ? 0.38 : 0.4}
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
      ? INSULATED_GREEN
      : "#c6cbcc"
    : selected
      ? "#67c8de"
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
              metalness={realistic ? 0.62 : 0.65}
              roughness={realistic ? 0.38 : 0.4}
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
  insulated = false,
}: {
  layout: PlenumLayout;
  selected: boolean;
  realistic?: boolean;
  /** Corpo isolato: zincato come la lamiera, anche in F4. */
  insulated?: boolean;
  /** Bocchetta applicata direttamente: apertura sul fondo del corpo. */
  direct?: DirectPlenumOpening | null;
}) {
  const [w, h] = layout.body;
  const depth = layout.boxDepthM;
  // Apertura circolare o rettangolare della bocchetta diretta.
  const face = useMemo(
    () =>
      plenumFaceGeometry(
        w,
        h,
        layout.ports
          .filter((port) => port.face === "front")
          .map((port) => ({
            x: port.position[0],
            y: port.position[1],
            radius: port.diameterM / 2,
          })),
      ),
    [w, h, layout.ports],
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
  // Il centro del foro segue quello dell'apertura diretta (sfalsato dal
  // centro del box quando c'è transizione).
  const bottom = useMemo(
    () =>
      direct
        ? plenumFaceGeometry(
            w,
            depth,
            "radius" in direct.opening
              ? [
                  {
                    x: direct.opening.center.x,
                    y: direct.opening.center.y,
                    radius: direct.opening.radius,
                  },
                ]
              : [],
            "width" in direct.opening
              ? {
                  width: direct.opening.width,
                  height: direct.opening.height,
                  center: direct.opening.center,
                }
              : undefined,
          )
        : null,
    [w, depth, direct],
  );
  useEffect(() => () => bottom?.dispose(), [bottom]);
  const color =
    selected && !realistic
      ? "#67c8de"
      : realistic
        ? insulated
          ? INSULATED_GREEN
          : "#c6cbcc"
        : "#aebdc0";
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
  insulated = false,
}: {
  layout: PlenumLayout;
  labels?: boolean;
  selected?: boolean;
  /** Rotazione del plenum: le etichette degli stacchi girano con il corpo. */
  labelRotation?: number;
  /** Render F4/dossier: lamiera fotografica, selezione ignorata. */
  realistic?: boolean;
  /** Corpo isolato: zincato come la lamiera, anche in F4. */
  insulated?: boolean;
  /** Bocchetta applicata direttamente: apertura sul fondo del corpo. */
  direct?: DirectPlenumOpening | null;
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
            color={
              selected && !realistic
                ? "#67c8de"
                : realistic
                  ? insulated
                    ? INSULATED_GREEN
                    : "#c6cbcc"
                  : "#aebdc0"
            }
            metalness={realistic ? 0.62 : 0.65}
            roughness={realistic ? 0.38 : 0.4}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      <MachinePlenumShell
        layout={layout}
        selected={selected}
        realistic={realistic}
        direct={direct}
        insulated={insulated}
      />
      {layout.ports.map((port) => {
        return (
          <group
            key={port.branch.id}
            position={port.position}
            rotation={portRotation(port)}
          >
            {/* Bocca incassata: solo il foro nella lamiera. Il collare non si
                disegna perché il flessibile lo attraversa e riempie la bocca;
                una boccola sporgente lascerebbe un anello bianco nel tubo. */}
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
    if (!directTerminal) return null;
    const family = airTerminalFamilyAtVersion(
      directTerminal.family,
      directTerminal.catalogVersion,
    );
    const variant = family?.variants.find(
      (item) => item.id === directTerminal.productId,
    );
    return directPlenumOpening({
      shape: directTerminal.shape,
      nominalDiameterMm:
        variant?.nominalDiameterMm ??
        directTerminal.commercialOptions?.mountingDuctDiameterMm,
      faceWidthMm: airTerminalFaceWidthMm(directTerminal),
      faceHeightMm: directTerminal.heightMm,
      plenumWidthMm: plenum.widthMm,
      boxDepthM: directLayout?.boxDepthM ?? plenum.depthMm / 1000,
      transitionM: directLayout?.transitionDepthM ?? 0,
    });
  }, [directTerminal, directLayout, plenum.widthMm, plenum.depthMm]);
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
    const terminal = project.airTerminals.find(
      (terminal) => terminal.id === plenum.attachmentId,
    );
    const ports = sides.map((side, i) => ({
      side,
      ...plenumPortLocal(
        plenum,
        side,
        ordinals[i],
        totals[side],
        0,
        // Stessa regola di attachedPlenumPorts: flag reale della bocchetta,
        // euristica dimensionale solo senza bocchetta risolvibile.
        terminal ? !!terminal.wallVertical : undefined,
        plenum.portPositions?.[i],
      ),
      radius,
    }));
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
    const faceMm = plenumOpeningFaceMm({
      side,
      faceWidthMm: terminal ? airTerminalFaceWidthMm(terminal) : 0,
      faceHeightMm: terminal?.heightMm ?? 0,
      wallVertical: terminal?.wallVertical,
    });
    const inlet: PlenumOpening | null = !terminal
      ? null
      : attachedPlenumInlet({
          side,
          plenumWidthMm: plenum.widthMm,
          plenumCrossMm: side === "bottom" ? plenum.depthMm : plenum.heightMm,
          faceWidthMm: faceMm.widthMm,
          faceHeightMm: faceMm.heightMm,
          circular: !!circular,
          nominalDiameterMm: nominal,
        });
    const green = plenumMaterial(plenum) === "insulated";
    // Collo fino alla griglia: il corpo sta sopra il controsoffitto, ma la
    // griglia resta appesa alla quota del soffitto. Senza questo pezzo si vede
    // lo spazio vuoto fra plenum e griglia.
    const neck = (() => {
      if (
        !terminal ||
        !inlet ||
        inlet.side !== "bottom" ||
        terminal.mounting !== "ceiling" ||
        // EDSC incassata: il suo collo riempie già il distacco plenum-faccia;
        // il cilindro del plenum lo duplica e il tappo copre la piastra recessed.
        terminal.family === "EDSC-C" ||
        // Slot-only a soffitto: il tappo inferiore del collo sta al piano del
        // controsoffitto e copre backing e gola (in F4 la lastra è opaca).
        isSlotOnlyTerminal(project, terminal) ||
        usesTrapezoidalShell(plenum, terminal)
      )
        return null;
      const bottom = (plenum.elevationM ?? 0) - plenum.heightMm / 2000;
      const face = terminal.elevationM;
      if (face === null || face === undefined) return null;
      const length = bottom - face;
      if (!(length > 0.005)) return null;
      return "radius" in inlet
        ? { length, radius: inlet.radius }
        : { length, width: inlet.width, depth: inlet.height };
    })();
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
        {neck && (
          <mesh
            position={[0, -plenum.heightMm / 2000 - neck.length / 2, 0]}
            castShadow
            receiveShadow
          >
            {"radius" in neck ? (
              <cylinderGeometry
                args={[neck.radius, neck.radius, neck.length, 32]}
              />
            ) : (
              <boxGeometry args={[neck.width, neck.length, neck.depth]} />
            )}
            <meshStandardMaterial
              color={
                realistic
                  ? green
                    ? INSULATED_GREEN
                    : "#c6cbcc"
                  : selected
                    ? "#67c8de"
                    : "#aebbbd"
              }
              metalness={realistic ? 0.62 : 0.65}
              roughness={realistic ? 0.38 : 0.4}
              side={THREE.DoubleSide}
            />
          </mesh>
        )}
        {/* Bocca incassata: resta il solo foro della lamiera. Il flessibile lo
            attraversa e lo riempie; una boccola sporgente o un collare interno
            lascerebbe un anello bianco visibile dentro il tubo. */}
      </group>
    );
  }
  // Collo fino alla griglia diretta: fondo del plenum sopra il
  // controsoffitto, griglia appesa alla quota del soffitto (posa in
  // syncAttachedPlenums). Senza questo pezzo fra fondo e griglia si vede il
  // vuoto e in F4 la griglia resta incassata dietro il foro del cartongesso.
  const directNeck = (() => {
    if (!direct || !directTerminal || !directLayout) return null;
    // Bloccati e proposed mai sincronizzati: posa salvata, niente collo
    // (il drop in DeviceMeshes ha gli stessi gate).
    if (plenum.locked || directTerminal.locked || plenum.status === "proposed")
      return null;
    // Slot-only: il tappo del collo coprirebbe backing e gola (come nel
    // collo attached). EDSC-C: il collo proprio basta finché il distacco
    // non supera la sua profondità resa; oltre, tubo cavo senza tappo.
    if (isSlotOnlyTerminal(project, directTerminal)) return null;
    const bottom = (plenum.elevationM ?? 0) - plenum.heightMm / 2000;
    // Quota effettiva della griglia: al soffitto se il fondo è sopra il
    // controsoffitto, anche prima che il sync congeli la quota salvata.
    const ceilingM = directCeilingElevationM(project, directTerminal);
    const face =
      directTerminal.elevationM == null
        ? null
        : ceilingM !== null
          ? Math.min(directTerminal.elevationM, ceilingM)
          : directTerminal.elevationM;
    if (face === null) return null;
    const length = bottom - face;
    if (!(length > 0.005)) return null;
    const edsc = directTerminal.family === "EDSC-C";
    if (
      edsc &&
      length <= airTerminalRenderDepthMm(directTerminal) / 1000
    )
      return null;
    const cz = directPlenumNeckCenterZ({
      transitionDepthM: directLayout.transitionDepthM,
      boxDepthM: directLayout.boxDepthM,
      openingCenterY: direct.opening.center.y,
    });
    return { length, cz, opening: direct.opening, hollow: edsc };
  })();
  const neckRect =
    directNeck && "width" in directNeck.opening ? directNeck.opening : null;
  const neckMaterial = (
    <meshStandardMaterial
      color={
        realistic
          ? plenumMaterial(plenum) === "insulated"
            ? INSULATED_GREEN
            : "#c6cbcc"
          : selected
            ? "#67c8de"
            : "#aebbbd"
      }
      metalness={realistic ? 0.62 : 0.65}
      roughness={realistic ? 0.38 : 0.4}
      side={THREE.DoubleSide}
    />
  );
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
          insulated={plenumMaterial(plenum) === "insulated"}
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
          <meshStandardMaterial
            color={
              selected && !realistic
                ? "#67c8de"
                : realistic
                  ? "#c6cbcc"
                  : "#9abac6"
            }
            wireframe={!realistic}
            metalness={realistic ? 0.62 : 0}
            roughness={realistic ? 0.38 : 1}
          />
        </mesh>
      )}
      {/* Collo cavo (niente tappo pieno): il tappo a filo soffitto dietro le
          lamelle, da angolazione radente, si proietta sfalsato oltre la
          griglia e la copre come un componente disallineato. Il tubo aperto
          lascia vedere l'interno del plenum attraverso le feritoie. */}
      {directNeck &&
        ("radius" in directNeck.opening ? (
          <mesh
            position={[
              0,
              -plenum.heightMm / 2000 - directNeck.length / 2,
              directNeck.cz,
            ]}
            castShadow
            receiveShadow
          >
            <cylinderGeometry
              args={[
                directNeck.opening.radius,
                directNeck.opening.radius,
                directNeck.length,
                32,
                1,
                true,
              ]}
            />
            {neckMaterial}
          </mesh>
        ) : (
          neckRect && (
            <>
              {([-1, 1] as const).map((side) => (
                <mesh
                  key={`x${side}`}
                  position={[
                    side * (neckRect.width / 2 - 0.001),
                    -plenum.heightMm / 2000 - directNeck.length / 2,
                    directNeck.cz,
                  ]}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry
                    args={[0.002, directNeck.length, neckRect.height]}
                  />
                  {neckMaterial}
                </mesh>
              ))}
              {([-1, 1] as const).map((side) => (
                <mesh
                  key={`z${side}`}
                  position={[
                    0,
                    -plenum.heightMm / 2000 - directNeck.length / 2,
                    directNeck.cz + side * (neckRect.height / 2 - 0.001),
                  ]}
                  castShadow
                  receiveShadow
                >
                  <boxGeometry
                    args={[neckRect.width, directNeck.length, 0.002]}
                  />
                  {neckMaterial}
                </mesh>
              ))}
            </>
          ))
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
  onSelect: (s: Selection, activate?: boolean) => void;
  isolatedRoomId?: string;
  hideDuctedMachines?: boolean;
  ghostBeams?: boolean;
  /** Render F4/dossier: materiali fotografici. */
  realistic?: boolean;
}) {
  const chosen = (id: string) =>
    !realistic && selection.some((s) => s.id === id);
  const isolatedRoom = isolatedRoomId
    ? project.rooms.find((r) => r.id === isolatedRoomId)
    : undefined;
  const pillarVisible = (c: Pillar) =>
    !isolatedRoomId || (!!isolatedRoom && pillarInRoom(c, isolatedRoom));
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
  // Nomi gruppo SketchUp leggibili e univoci, contatori nell'ordine di render.
  const serialNames = (() => {
    const counters = new Map<string, number>();
    const serial = (prefix: string) => {
      const n = (counters.get(prefix) ?? 0) + 1;
      counters.set(prefix, n);
      return n;
    };
    const next = (prefix: string) => `${prefix}_${serial(prefix)}`;
    const token = (value: string) =>
      value.replace(/[^a-zA-Z0-9àèéìòù]+/g, "_").replace(/^_+|_+$/g, "") || "X";
    const pillars = new Map<string, string>();
    const pillarList = (project.pillars ?? []).filter(
      (c) => c.floorId === activeFloorId && pillarVisible(c),
    );
    for (const c of pillarList.filter(isPanelled))
      pillars.set(
        c.id,
        next(isHollowBeam(c) ? "Trave" : "FintoPilastro"),
      );
    for (const c of pillarList.filter((c) => !isPanelled(c)))
      pillars.set(c.id, next(c.kind === "beam" ? "Trave" : "Pilastro"));
    const units = new Map<string, string>();
    for (const s of project.hvacSystems.filter(
      (s) => s.type === "ducted" && !s.fanCoilId,
    ))
      for (const u of s.indoorUnits.filter(
        (u) =>
          u.floorId === activeFloorId &&
          (!isolatedRoomId || u.roomId === isolatedRoomId),
      ))
        units.set(u.id, `Unita_canalizzata_${token(u.productId)}_${serial("Unita_canalizzata")}`);
    const plenumsById = new Map<string, string>();
    for (const pl of plenums.filter(
      (pl) =>
        pl.floorId === activeFloorId &&
        (!isolatedRoomId || pl.roomId === isolatedRoomId),
    ))
      plenumsById.set(
        pl.id,
        `Plenum_${serial("Plenum")}_${pl.use === "return" ? "ripresa" : "mandata"}`,
      );
    return { pillars, units, plenumsById };
  })();
  return (
    <group userData={{ [XRAY_TAG]: "system" }}>
      {(project.pillars ?? [])
        .filter(
          (c) =>
            c.floorId === activeFloorId && isPanelled(c) && pillarVisible(c),
        )
        .map((c) => {
          const [low, high] = pillarSpanM(project, c);
          const hollow = isHollowBeam(c);
          const opening = frontOpeningForCasing(project, c);
          const panels = hollow
            ? beamCasingPanels(
                c,
                low,
                high,
                (project.pillars ?? []).filter(
                  (peer) => peer.chainId && peer.chainId === c.chainId,
                ),
                opening,
              )
            : casingPanels(c, project.walls, opening);
          // Elemento cavo a pannelli: l'interno resta libero.
          return (
            <group
              key={c.id}
              name={serialNames.pillars.get(c.id)}
              userData={{
                sketchupGroup: true,
                sketchupId: c.id,
                componentColorDisabled: chosen(c.id),
                [XRAY_TAG]: "ceiling",
              }}
              position={[c.position.x, (low + high) / 2, c.position.y]}
              rotation={[0, -c.rotation, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelect({ kind: "device", id: c.id });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelect({ kind: "device", id: c.id }, true);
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
                    rotation={[0, -(panel.rotation ?? 0), 0]}
                    castShadow
                    receiveShadow
                  >
                    <boxGeometry
                      args={[panel.widthM, panelHigh - panelLow, panel.depthM]}
                    />
                    {/* polygonOffset solo depth: schiena complanare col muro e
                        sommità col soffitto non sfarfalla; il fronte resta in posa. */}
                    <meshStandardMaterial
                      color={chosen(c.id) ? "#8fbbc4" : "#e8e1d1"}
                      roughness={0.91}
                      polygonOffset
                      polygonOffsetFactor={-2}
                      polygonOffsetUnits={-2}
                    />
                  </mesh>
                );
              })}
            </group>
          );
        })}
      {(project.pillars ?? [])
        .filter(
          (c) =>
            c.floorId === activeFloorId && !isPanelled(c) && pillarVisible(c),
        )
        .map((c) => {
          // Nel render le travi piene non si mostrano affatto: come vetro il
          // tracer le fa lastre piene e il raster le tinge sopra gli impianti.
          // La falsa trave è cartongesso vero e resta visibile.
          if (ghostBeams && c.kind === "beam") return null;
          const [low, high] = pillarSpanM(project, c);
          return (
            <mesh
              key={c.id}
              name={serialNames.pillars.get(c.id)}
              userData={{ sketchupGroup: true, sketchupId: c.id, componentColorDisabled: chosen(c.id) }}
              position={[c.position.x, (low + high) / 2, c.position.y]}
              rotation={[0, -c.rotation, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelect({ kind: "device", id: c.id });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelect({ kind: "device", id: c.id }, true);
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
                  name={serialNames.units.get(u.id)}
                  userData={{ sketchupGroup: true, sketchupId: u.id, componentColorDisabled: chosen(u.id) }}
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
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onSelect({ kind: "device", id: u.id }, true);
                  }}
                >
                  <DuctedMachineBody item={u} selected={chosen(u.id)} />
                  {/* Fronte visibile dall'alto: distingue 0° da 180°. */}
                  {!realistic && (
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
                  )}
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
          // Dirette escluse: collo e foro usano posa/quota salvate in
          // PlenumMesh; con la pose ricalcolata risulterebbero sfalsati.
          const pose =
            pl.status === "proposed" &&
            !pl.directTerminalId &&
            pl.systemId !== null &&
            !project.airTerminals.some(
              (terminal) => terminal.id === pl.attachmentId,
            )
              ? machinePlenum(project, pl.systemId, pl.use)
              : null;
          const position = pose?.position ?? pl.position;
          const rotation = pose?.rotation ?? pl.rotation;
          // Il clic seleziona il titolare (bocchetta/unità specifica), non il
          // corpo: l'highlight segue lo stesso id del clic. I plenum salvati
          // hanno id opachi: attachmentId è il titolare vero.
          const ownerId =
            typeof pl.attachmentId === "string"
              ? pl.attachmentId
              : pl.attachmentId === undefined && pl.systemId
                ? project.hvacSystems.find((s) => s.id === pl.systemId)
                    ?.indoorUnits[0]?.id
                : undefined;
          // EDLS a parete: il plenum sta dietro la griglia, dentro la parete.
          // Si mostra solo scegliendo proprio lui (serve per modificarlo).
          const behindGrille =
            !chosen(pl.id) &&
            project.airTerminals.some(
              (t) =>
                t.id === pl.attachmentId &&
                t.mounting === "wall" &&
                t.family === "EDLS",
            );
          return (
            <group
              key={pl.id}
              visible={!behindGrille}
              name={serialNames.plenumsById.get(pl.id)}
              userData={{ sketchupGroup: true, sketchupId: pl.id, componentColorDisabled: chosen(pl.id) || chosen(ownerId ?? "") }}
              position={[
                position.x,
                pose?.elevationM ?? pl.elevationM ?? 2,
                position.y,
              ]}
              rotation={[0, -rotation, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelect({ kind: "device", id: ownerId ?? pl.id });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelect({ kind: "device", id: ownerId ?? pl.id }, true);
              }}
            >
              <PlenumMesh
                project={project}
                plenum={pl}
                selected={chosen(pl.id) || chosen(ownerId ?? "")}
                realistic={realistic}
              />
            </group>
          );
        })}
    </group>
  );
}
