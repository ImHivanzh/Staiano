"use client";
import { useMemo } from "react";
import type { Room } from "@/schemas/project";
import { interiorLightPositions } from "./interior-lights";

/**
 * Luce soffusa dei locali: punti luce senza corpi visibili (niente lampadario
 * nel render). Niente ombre: costano in raster e nel path tracing. La quota è
 * 1,5 m sotto il soffitto: a 6 cm il bagliore sul gesso diventava un alone
 * bianco, a metà stanza la luce si distribuisce senza macchia. Il tasto L li
 * spegne.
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
          position={[light.x, light.ceilingM - 1.5, light.z]}
        >
          <pointLight
            color="#ffe7c2"
            intensity={5}
            decay={2}
            distance={12}
            castShadow={false}
          />
        </group>
      ))}
    </>
  );
}
