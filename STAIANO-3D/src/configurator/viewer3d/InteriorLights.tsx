"use client";
import { useMemo } from "react";
import type { Room } from "@/schemas/project";
import { PATH_CAMERA_HIDDEN } from "@/services/render3d/path-scene";
import {
  INTERIOR_STRIP,
  interiorLightCorners,
  interiorLightPositions,
  interiorLightStrips,
} from "./interior-lights";

function StripMaterial() {
  return (
    <meshStandardMaterial
      color="#fff3dd"
      emissive="#ffd9a0"
      emissiveIntensity={2.2}
      roughness={0.45}
      metalness={0}
    />
  );
}

/**
 * Strisce LED perimetrali: una linea luminosa sottile al filo del soffitto,
 * chiusa da raccordi sugli angoli, e una luce diffusa che nasce dal perimetro.
 * Niente ombre: costano in raster e nel path tracing. Il tasto L spegne tutto.
 */
export function InteriorLights({
  rooms,
  enabled = true,
}: {
  rooms: readonly Room[];
  /** Tasto L: luci interne spente senza toccare il sole della scena. */
  enabled?: boolean;
}) {
  const lights = useMemo(() => interiorLightPositions(rooms), [rooms]);
  const strips = useMemo(() => interiorLightStrips(rooms), [rooms]);
  const corners = useMemo(() => interiorLightCorners(rooms), [rooms]);
  if (!enabled) return null;
  return (
    <>
      {strips.map((strip) => (
        <mesh
          key={strip.key}
          position={[strip.x, strip.y, strip.z]}
          rotation={[0, strip.rotation, 0]}
          userData={{ [PATH_CAMERA_HIDDEN]: true }}
        >
          <boxGeometry
            args={[
              strip.length,
              INTERIOR_STRIP.heightM,
              INTERIOR_STRIP.depthM,
            ]}
          />
          <StripMaterial />
        </mesh>
      ))}
      {corners.map((corner) => (
        <mesh
          key={corner.key}
          position={[corner.x, corner.y, corner.z]}
          userData={{ [PATH_CAMERA_HIDDEN]: true }}
        >
          <cylinderGeometry
            args={[
              corner.radiusM,
              corner.radiusM,
              corner.heightM,
              14,
            ]}
          />
          <StripMaterial />
        </mesh>
      ))}
      {lights.map((light, index) => (
        <group
          key={`${light.roomId}-${index}-${light.x}-${light.z}`}
          position={[light.x, light.ceilingM - 0.9, light.z]}
        >
          <pointLight
            color="#ffe9c9"
            intensity={2.2}
            decay={2}
            distance={7}
            castShadow={false}
          />
        </group>
      ))}
    </>
  );
}
