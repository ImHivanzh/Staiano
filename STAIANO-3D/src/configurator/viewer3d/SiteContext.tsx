"use client";
import { useEffect, useMemo } from "react";
import type { Room } from "@/schemas/project";
import {
  foundationGeometry,
  GROUND_EXTENT,
  groundDetailTexture,
  groundTexture,
  streetBands,
  streetFadeTexture,
  streetLength,
  streetMarkTexture,
  STREET,
  type GroundKind,
} from "./site-geometry";

const BAND_COLOR = {
  "near-sidewalk": "#cfccc4",
  "far-sidewalk": "#c6c3bb",
  road: "#4b4f55",
  mark: "#e6e3da",
} as const;

/** Illustrative surroundings give the measured architecture a ground plane and scale. */
export function SiteContext({
  rooms,
  x,
  z,
  span,
  showGround = true,
  ground = "paved",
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
  const bands = useMemo(() => streetBands(rooms, span), [rooms, span]);
  const fade = useMemo(() => streetFadeTexture(), []);
  const marks = useMemo(() => {
    const texture = streetMarkTexture();
    const length = streetLength(span);
    texture.repeat.set(Math.max(1, Math.round(length / STREET.markStepM)), 1);
    return texture;
  }, [span]);
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => () => detail.dispose(), [detail]);
  useEffect(() => () => fade.dispose(), [fade]);
  useEffect(() => () => marks.dispose(), [marks]);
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
      {showGround &&
        bands.map((band) => (
          <mesh
            key={band.key}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[band.x, band.y, band.z]}
            renderOrder={band.key === "mark" ? 2 : 1}
            receiveShadow
          >
            <planeGeometry args={[band.length, band.depth]} />
            <meshStandardMaterial
              map={band.key === "mark" ? marks : undefined}
              color={BAND_COLOR[band.key]}
              alphaMap={fade}
              transparent
              depthWrite={false}
              roughness={band.key === "road" ? 0.98 : 0.9}
              metalness={0}
            />
          </mesh>
        ))}
      {foundations.map((geometry, index) => (
        <mesh key={index} geometry={geometry} castShadow receiveShadow>
          <meshStandardMaterial color="#b9ad98" roughness={0.94} />
        </mesh>
      ))}
    </group>
  );
}
