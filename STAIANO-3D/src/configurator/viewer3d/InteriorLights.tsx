"use client";
import { useMemo } from "react";
import type { Room } from "@/schemas/project";
import { interiorLightPositions } from "./interior-lights";

/**
 * Luci interne dei locali: i faretti del perimetro accesi, senza geometria
 * visibile. Le vecchie strisce LED erano solo un segno luminoso sul soffitto e
 * si vedevano anche in F4; l'illuminazione arriva da qui. Il tasto L spegne
 * tutto.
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
