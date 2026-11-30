"use client";
import { useMemo } from "react";
import type { Room } from "@/schemas/project";
import {
  interiorLightPositions,
  interiorLightStrips,
} from "./interior-lights";

/**
 * Strisce LED perimetrali: una linea luminosa sottile al filo del soffitto e
 * una luce diffusa che nasce dal perimetro, senza faretti a vista. Niente
 * ombre: costano in raster e nel path tracing. Il tasto L spegne tutto.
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
  if (!enabled) return null;
  return (
    <>
      {strips.map((strip) => (
        <mesh
          key={strip.key}
          position={[strip.x, strip.y, strip.z]}
          rotation={[0, strip.rotation, 0]}
        >
          <boxGeometry args={[strip.length, 0.018, 0.03]} />
          <meshStandardMaterial
            color="#fff3dd"
            emissive="#ffd9a0"
            emissiveIntensity={2.2}
            roughness={0.45}
            metalness={0}
          />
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
