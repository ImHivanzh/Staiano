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
import { ceilingOpenings } from "@/domain/geometry/ceiling-openings";
import { roomCeilingHeightM } from "@/domain/air-conditioning/elevation";
import { RAL9016 } from "./use-surface-materials";
import type { Point } from "@/schemas/project";

function CeilingShell({
  project,
  room,
  band,
  transparent,
  openings = [],
}: {
  project: Project;
  room: Room;
  band?: CeilingBand;
  transparent: boolean;
  /** Fori della faccia inferiore di fascia: il collo passa nella bocca della bocchetta. */
  openings?: Point[][];
}) {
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
          band ? openings : [],
        ),
        3,
      ),
    );
    geometry.computeVertexNormals();
    return geometry;
  }, [project, room, band, openings]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh
      geometry={geometry}
      name={
        band?.name ??
        `${room.roof ? "Tetto a due falde" : "Soffitto"} ${room.name}`
      }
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
  const hasCeilingPlant =
    project.airTerminals.some(
      (t) =>
        t.roomId === room.id &&
        t.mounting === "ceiling" &&
        !t.legacyUnverified,
    ) ||
    project.plenums.some(
      (pl) =>
        pl.roomId === room.id &&
        pl.elevationM !== undefined &&
        pl.elevationM >= roomCeilingHeightM(room) - 0.7,
    );
  return (
    <group userData={{ [XRAY_TAG]: "ceiling" }}>
      {(room.roof ||
        (!transparent &&
          room.ceilingBands?.length &&
          room.ceilingHeightM === null)) && (
        <CeilingShell project={project} room={room} transparent={transparent} />
      )}
      {showCeiling && (
        <>
          {room.ceilingHeightM !== null && (
            <SuspendedCeiling
              room={room}
              polygon={net}
              transparent={transparent}
              openings={openings}
            />
          )}
          {occluder &&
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
              />
            )}
          {room.ceilingBands?.map((band) => (
            <CeilingShell
              key={band.id}
              project={project}
              room={room}
              band={band}
              transparent={transparent}
              openings={openings}
            />
          ))}
        </>
      )}
    </group>
  );
}
