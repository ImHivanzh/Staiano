"use client";
import { useMemo } from "react";
import type { Room } from "@/schemas/project";
import { interiorLightPositions } from "./interior-lights";

/**
 * Intensità dei faretti in foto/path tracing. Nel raster bastano 2.2 perché
 * hemisphere, ambient e IBL illuminano anche gli interni chiusi; il tracer
 * li ignora (o li occlude) e con falloff quadratico 2.2 rende ~0.2-0.7:
 * gli interni escono scuri. In foto servono ~10.
 */
export const PHOTO_INTERIOR_INTENSITY = 10;

/**
 * Luci interne dei locali: i faretti del perimetro accesi, senza geometria
 * visibile. Le vecchie strisce LED erano solo un segno luminoso sul soffitto e
 * si vedevano anche in F4; l'illuminazione arriva da qui. Il tasto L spegne
 * tutto.
 */
export function InteriorLights({
  rooms,
  enabled = true,
  intensity = 2.2,
}: {
  rooms: readonly Room[];
  /** Tasto L: luci interne spente senza toccare il sole della scena. */
  enabled?: boolean;
  /** Intensità dei pointLight: 2.2 in vista normale, ~10 in foto/path. */
  intensity?: number;
}) {
  const lights = useMemo(() => interiorLightPositions(rooms), [rooms]);
  if (!enabled) return null;
  return (
    <>
      {lights.map((light, index) => (
        <group
          key={`${light.roomId}-${index}-${light.x}-${light.z}`}
          position={[light.x, light.ceilingM - 0.9, light.z]}
        >
          <pointLight
            color="#ffe9c9"
            intensity={intensity}
            decay={2}
            distance={7}
            castShadow={false}
          />
        </group>
      ))}
    </>
  );
}
