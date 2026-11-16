"use client";
import { useMemo } from "react";
import * as THREE from "three";
import type { Project } from "@/schemas/project";
import { planAnnotations, type PlanAnnotation } from "./plan-annotations";

const SIZE_M: Record<PlanAnnotation["kind"], number> = {
  terminal: 0.7,
  machine: 1.2,
  outdoor: 1.3,
  radiator: 0.9,
  plenum: 0.7,
  wall: 0,
  pillar: 0,
};

function haloTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.45, "rgba(255,255,255,0.45)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/** Render: alone morbido rosso Staiano dietro bocchette, apparecchi e macchine, senza coprirli. */
export function EquipmentHalo({
  project,
  floorId,
  roomId,
}: {
  project: Project;
  floorId: string;
  roomId?: string;
}) {
  const texture = useMemo(haloTexture, []);
  const items = useMemo(
    () =>
      planAnnotations(project, floorId, new Map(), true).filter(
        (item) =>
          SIZE_M[item.kind] > 0 && (!roomId || item.roomId === roomId),
      ),
    [project, floorId, roomId],
  );
  return (
    <>
      {items.map((item) => (
        <sprite
          key={`${item.kind}-${item.id}`}
          position={item.at}
          scale={[SIZE_M[item.kind], SIZE_M[item.kind], 1]}
          renderOrder={5}
        >
          <spriteMaterial
            map={texture}
            color="#e5322d"
            transparent
            opacity={0.55}
            depthWrite={false}
            toneMapped={false}
          />
        </sprite>
      ))}
    </>
  );
}
