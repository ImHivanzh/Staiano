"use client";
import { useEffect, useMemo } from "react";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { Point, Room } from "@/schemas/project";
import { ceilingOpenings } from "@/domain/geometry/ceiling-openings";
import { clipOpeningToPolygon } from "@/domain/geometry/ceiling-shell";
import { XRAY_TAG } from "./xray";

/** Toggleable suspended-ceiling layer; visible only where the operator measured one. */
export function SuspendedCeiling({
  room,
  polygon = room.polygon,
  transparent = true,
  openings = [],
  fallbackHeightM,
  color = "#eef4f5",
  serial,
}: {
  room: Room;
  polygon?: Room["polygon"];
  transparent?: boolean;
  /** Fori delle bocchette a soffitto: senza, il piano taglia le griglie. */
  openings?: Point[][];
  /** Quota standard quando la stanza non ha controsoffitto misurato (lastra occludente F4). */
  fallbackHeightM?: number;
  color?: string;
  /** Ordinale stanza 1-based (lista rooms del chiamante): disambigua i nomi gruppo SketchUp. */
  serial?: number;
}) {
  const height = room.ceilingHeightM ?? fallbackHeightM ?? null;
  const geometry = useMemo(() => {
    if (height === null) return null;
    const shape = new THREE.Shape();
    polygon.forEach((p, i) =>
      i ? shape.lineTo(p.x, -p.y) : shape.moveTo(p.x, -p.y),
    );
    shape.closePath();
    // Fori ritagliati sul poligono netto: un foro a cavallo del bordo (lining)
    // romperebbe ShapeGeometry. Stesso clip delle fasce in ceiling-shell.
    const clipped = openings.flatMap((hole) => {
      const cut = clipOpeningToPolygon(hole, polygon);
      return cut ? [cut] : [];
    });
    for (const points of clipped) {
      const hole = new THREE.Path();
      points.forEach((p, i) =>
        i ? hole.lineTo(p.x, -p.y) : hole.moveTo(p.x, -p.y),
      );
      hole.closePath();
      shape.holes.push(hole);
    }
    return new THREE.ShapeGeometry(shape);
  }, [polygon, height, openings]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  if (height === null || !geometry) return null;
  const points = polygon.map(
    (p) => [p.x, height, p.y] as [number, number, number],
  );
  points.push(points[0]);
  return (
    <group
      name={`Controsoffitto_${room.name.replace(/[^a-zA-Z0-9àèéìòù]+/g, "_").replace(/^_+|_+$/g, "")}${serial ? `_${serial}` : ""}`}
      userData={{ sketchupGroup: true, [XRAY_TAG]: "ceiling" }}
    >
      <mesh
        geometry={geometry}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, height, 0]}
        raycast={() => undefined}
      >
        <meshStandardMaterial
          color={color}
          transparent={transparent}
          opacity={transparent ? 0.1 : 1}
          side={THREE.DoubleSide}
          depthWrite={!transparent}
        />
      </mesh>
      <Line
        points={points}
        color="#4f7f8c"
        transparent
        opacity={0.65}
        lineWidth={1.1}
        dashed
        dashSize={0.12}
        gapSize={0.06}
        raycast={() => undefined}
      />
    </group>
  );
}

/** A section reference at the measured room height; never a fabricated suspended ceiling. */
export function CeilingReference({ room }: { room: Room }) {
  const geometry = useMemo(() => {
    const shape = new THREE.Shape();
    room.polygon.forEach((p, i) =>
      i ? shape.lineTo(p.x, -p.y) : shape.moveTo(p.x, -p.y),
    );
    shape.closePath();
    return new THREE.ShapeGeometry(shape);
  }, [room.polygon]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const points = room.polygon.map(
    (p) => [p.x, room.heightM, p.y] as [number, number, number],
  );
  points.push(points[0]);
  return (
    <group>
      <mesh
        geometry={geometry}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, room.heightM + 0.003, 0]}
        raycast={() => undefined}
      >
        <meshBasicMaterial
          color="#f9fcff"
          transparent
          opacity={0.085}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>
      <Line
        points={points}
        color="#718891"
        transparent
        opacity={0.32}
        lineWidth={0.8}
        dashed
        dashSize={0.09}
        gapSize={0.08}
        raycast={() => undefined}
      />
    </group>
  );
}
