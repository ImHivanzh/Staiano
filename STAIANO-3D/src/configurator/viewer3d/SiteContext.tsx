"use client";
import { useEffect, useMemo } from "react";
import type { Room } from "@/schemas/project";
import {
  foundationGeometry,
  GROUND_EXTENT,
  groundDetailTexture,
  groundTexture,
  type GroundKind,
} from "./site-geometry";

/** Illustrative surroundings give the measured architecture a ground plane and scale. */
export function SiteContext({
  rooms,
  x,
  z,
  span,
  showGround = true,
  ground = "garden",
}: {
  rooms: readonly Room[];
  x: number;
  z: number;
  span: number;
  showGround?: boolean;
  ground?: GroundKind;
}) {
  const texture = useMemo(() => groundTexture(ground), [ground]);
  // Circa due mattonelle di dettaglio per metro: la grana regge anche a 20 m.
  const detail = useMemo(
    () => groundDetailTexture(Math.max(24, Math.round(span * 16))),
    [span],
  );
  const foundations = useMemo(
    () =>
      rooms
        .filter((r) => r.geometryStatus === "closed")
        .map((r) => foundationGeometry(r.polygon)),
    [rooms],
  );
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => () => detail.dispose(), [detail]);
  useEffect(() => () => foundations.forEach((g) => g.dispose()), [foundations]);
  return (
    <group>
      {showGround && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[x, -0.34, z]}
          receiveShadow
        >
          <planeGeometry args={[span * GROUND_EXTENT, span * GROUND_EXTENT]} />
          <meshStandardMaterial
            map={texture}
            bumpMap={detail}
            bumpScale={0.35}
            roughness={1}
            color="#c9c9c4"
            transparent
          />
        </mesh>
      )}
      {foundations.map((geometry, index) => (
        <mesh key={index} geometry={geometry} castShadow receiveShadow>
          <meshStandardMaterial color="#b9ad98" roughness={0.94} />
        </mesh>
      ))}
    </group>
  );
}
