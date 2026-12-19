"use client";
import { useMemo } from "react";
import type { Project, Room } from "@/schemas/project";
import { interiorLightPositions } from "./interior-lights";

/**
 * Intensità dei faretti in foto/path tracing. Nel raster bastano 2.2 perché
 * hemisphere, ambient e IBL illuminano anche gli interni chiusi; il tracer
 * li ignora (o li occlude) e con falloff quadratico 2.2 rende ~0.2-0.7:
 * gli interni escono scuri. F4 interattiva: 4 basta senza bruciare soffitti
 * e muri. Il path del dossier (solo tracer, nessun raster di contorno) resta
 * a 10: a 4 gli interni uscirebbero bui.
 */
export const PHOTO_INTERIOR_INTENSITY = 4;
export const PATH_INTERIOR_INTENSITY = 10;

/**
 * Lumen che valgono un'unità di intensità del faretto decorativo (2.2). Tarato
 * perché un locale a 150 lx (~6000 lm in 20 m²) resti vicino all'aspetto
 * dei faretti decorativi (~2 × 2.2); non è una conversione fotometrica.
 */
const LUMENS_PER_LIGHT_UNIT = 1400;

export const INTERIOR_LEVELS = [
  { id: "soft", label: "Soffuse", factor: 0.5 },
  { id: "normal", label: "Normali", factor: 1 },
  { id: "bright", label: "Intense", factor: 1.5 },
] as const;
export type InteriorLevel = (typeof INTERIOR_LEVELS)[number]["id"];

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
  fixtures,
}: {
  rooms: readonly Room[];
  /** Tasto L: luci interne spente senza toccare il sole della scena. */
  enabled?: boolean;
  /** Intensità dei pointLight: 2.2 in vista normale, 4 in F4 interattiva. */
  intensity?: number;
  /**
   * Apparecchi progettati: le stanze che ne hanno usano questi (intensità in
   * proporzione ai lumen, vedi LUMENS_PER_LIGHT_UNIT); le altre i faretti decorativi.
   */
  fixtures?: Project["lightingFixtures"];
}) {
  const lights = useMemo(() => {
    const designed = new Set((fixtures ?? []).map((item) => item.roomId));
    return interiorLightPositions(
      rooms.filter((room) => !designed.has(room.id)),
    );
  }, [rooms, fixtures]);
  if (!enabled) return null;
  return (
    <>
      {(fixtures ?? []).map((fixture) => (
        <group
          key={fixture.id}
          position={[
            fixture.position.x,
            fixture.elevationM - 0.9,
            fixture.position.y,
          ]}
        >
          <pointLight
            color="#fff2e0"
            intensity={
              ((intensity / 2.2) * fixture.lumens) / LUMENS_PER_LIGHT_UNIT
            }
            decay={2}
            distance={7}
            castShadow={false}
          />
        </group>
      ))}
      {lights.map((light, index) => (
        <group
          key={`${light.roomId}-${index}-${light.x}-${light.z}`}
          position={[light.x, light.ceilingM - 0.9, light.z]}
        >
          <pointLight
            color="#fff2e0"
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
