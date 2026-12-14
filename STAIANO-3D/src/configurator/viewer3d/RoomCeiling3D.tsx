"use client";
import { useEffect, useMemo } from "react";
import { Edges } from "@react-three/drei";
import * as THREE from "three";
import type { CeilingBand, Project, Room } from "@/schemas/project";
import { ceilingBandPolygon } from "@/domain/geometry/ceilings";
import { roomNetPolygon } from "@/domain/geometry/drywall";
import { ceilingShellPositions } from "@/domain/geometry/ceiling-shell";
import { SuspendedCeiling } from "./CeilingReference";
import { XRAY_TAG } from "./xray";
import {
  ceilingOpenings,
  measuredCeilingOpenings,
} from "@/domain/geometry/ceiling-openings";
import { roomCeilingHeightM } from "@/domain/air-conditioning/elevation";
import { RAL9016 } from "./use-surface-materials";
import type { Point } from "@/schemas/project";

const nameToken = (value: string) =>
  value.replace(/[^a-zA-Z0-9àèéìòù]+/g, "_").replace(/^_+|_+$/g, "");

function CeilingShell({
  project,
  room,
  band,
  bandIndex = 0,
  transparent,
  openings = [],
  topHoles = false,
}: {
  project: Project;
  room: Room;
  band?: CeilingBand;
  /** Indice 0-based della fascia nella stanza: seriale del nome gruppo. */
  bandIndex?: number;
  transparent: boolean;
  /** Fori della faccia inferiore di fascia: il collo passa nella bocca della bocchetta. */
  openings?: Point[][];
  /** Piano piatto senza misure: gli stessi fori tagliano l'unica faccia. */
  topHoles?: boolean;
}) {
  // Nome gruppo SketchUp: prefisso Fascia/Tetto/Soffitto (tag Soffitti),
  // token di banda utente sanificati, stanza con ordinale 1-based stabile.
  const roomOrdinal = project.rooms.findIndex((r) => r.id === room.id) + 1;
  const stanza = `${nameToken(room.name)}${roomOrdinal > 0 ? `_${roomOrdinal}` : ""}`;
  const bandToken = band ? nameToken(band.name ?? "") : "";
  const shellName = band
    ? `Fascia_${bandToken ? `${bandToken}_` : ""}${stanza}_${bandIndex + 1}`
    : `${room.roof ? "Tetto" : "Soffitto"}_${stanza}`;
  const geometry = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        ceilingShellPositions(
          project,
          room,
          band ? ceilingBandPolygon(project, room, band) : room.polygon,
          band?.elevationM,
          band?.id,
          band || topHoles ? openings : [],
        ),
        3,
      ),
    );
    geometry.computeVertexNormals();
    return geometry;
  }, [project, room, band, openings, topHoles]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh
      geometry={geometry}
      name={shellName}
      userData={{ sketchupGroup: true }}
      raycast={() => undefined}
      receiveShadow
    >
      <meshStandardMaterial
        color="#f0f0eb"
        transparent={transparent}
        opacity={transparent ? 0.14 : 1}
        depthWrite={!transparent}
        roughness={0.85}
        side={THREE.DoubleSide}
      />
      <Edges
        color={transparent ? "#4f7f8c" : "#c1c7c5"}
        transparent
        opacity={transparent ? 0.6 : 0.35}
      />
    </mesh>
  );
}

export function RoomCeiling3D({
  project,
  room,
  transparent = true,
  showCeiling = true,
  occluder = false,
}: {
  project: Project;
  room: Room;
  transparent?: boolean;
  showCeiling?: boolean;
  /** F4: lastra opaca standard dove manca la misura ma c'è impianto a soffitto. */
  occluder?: boolean;
}) {
  const net = useMemo(
    () => roomNetPolygon({ walls: project.walls, rooms: project.rooms }, room),
    [project.walls, project.rooms, room],
  );
  const openings = useMemo(
    () => ceilingOpenings(project, room),
    [project, room],
  );
  // B2: impronte fascia ritagliate dal piano misurato (vedi
  // measuredCeilingOpenings): niente doppio piano complanare sul top fascia.
  const measuredOpenings = useMemo(
    () => measuredCeilingOpenings(project, room),
    [project, room],
  );
  const hasCeilingPlant =
    project.airTerminals.some(
      (t) =>
        t.roomId === room.id &&
        (t.mounting === "ceiling" ||
          project.plenums.some((pl) => pl.directTerminalId === t.id)) &&
        !t.legacyUnverified,
    ) ||
    project.plenums.some(
      (pl) =>
        pl.roomId === room.id &&
        pl.elevationM !== undefined &&
        pl.elevationM >= roomCeilingHeightM(room) - 0.7,
    );
  const roomOrdinal = project.rooms.findIndex((r) => r.id === room.id) + 1;
  // Stanza piatta senza misura (niente falde, niente controsoffitto misurato):
  // chiusura di default a heightM. `roofHeightAt` senza roof è già heightM,
  // quindi è lo stesso CeilingShell del tetto, con la trasparenza del ramo.
  const flatCeiling = !room.roof && room.ceilingHeightM === null;
  // Guscio storico fuori da `showCeiling`: tetto con falde, oppure piano a
  // heightM che chiude le fasce quando il soffitto è opaco. Resta com'è.
  const legacyBandShell =
    !transparent &&
    !!room.ceilingBands?.length &&
    room.ceilingHeightM === null;
  const shellOutside = !!room.roof || legacyBandShell;
  // Nuovo ramo: copre anche il caso senza fasce e quello trasparente. Se il
  // ramo storico ha già montato il guscio, niente secondo piano identico.
  const flatShell = flatCeiling && !legacyBandShell;
  return (
    <group userData={{ [XRAY_TAG]: "ceiling" }}>
      {shellOutside && (
        <CeilingShell
          project={project}
          room={room}
          transparent={transparent}
          openings={room.roof ? openings : measuredOpenings}
          topHoles={flatCeiling || (!!room.roof && room.ceilingHeightM === null)}
        />
      )}
      {showCeiling && (
        <>
          {flatShell && (
            <CeilingShell
              project={project}
              room={room}
              transparent={transparent}
              openings={measuredOpenings}
              topHoles
            />
          )}
          {room.ceilingHeightM !== null && (
            <SuspendedCeiling
              room={room}
              polygon={net}
              transparent={transparent}
              openings={measuredOpenings}
              serial={roomOrdinal > 0 ? roomOrdinal : undefined}
            />
          )}
          {/* Con il guscio piatto presente la lastra F4 sarebbe un secondo
              piano complanare a heightM: esclusa. */}
          {occluder &&
            !flatShell &&
            !transparent &&
            room.ceilingHeightM === null &&
            !room.roof &&
            !room.ceilingBands?.length &&
            hasCeilingPlant && (
              <SuspendedCeiling
                room={room}
                polygon={net}
                transparent={false}
                openings={openings}
                fallbackHeightM={roomCeilingHeightM(room)}
                color={RAL9016}
                serial={roomOrdinal > 0 ? roomOrdinal : undefined}
              />
            )}
          {room.ceilingBands?.map((band, bandIndex) => (
            <CeilingShell
              key={band.id}
              project={project}
              room={room}
              band={band}
              bandIndex={bandIndex}
              transparent={transparent}
              openings={openings}
            />
          ))}
        </>
      )}
    </group>
  );
}
