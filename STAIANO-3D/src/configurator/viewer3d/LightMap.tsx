"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { roomIsolux, roomLightingSettings } from "@/domain/lighting/apply";
import { isoluxRgba } from "@/domain/lighting/point-by-point";
import type { Project, Room } from "@/schemas/project";

function RoomLightMap({ project, room }: { project: Project; room: Room }) {
  const built = useMemo(() => {
    const field = roomIsolux(project, room);
    if (!field) return null;
    const canvas = document.createElement("canvas");
    canvas.width = field.cols;
    canvas.height = field.rows;
    const target = roomLightingSettings(project, room).targetLux;
    canvas
      .getContext("2d")!
      .putImageData(
        new ImageData(isoluxRgba(field, target, 215), field.cols, field.rows),
        0,
        0,
      );
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return { field, texture };
  }, [project, room]);
  useEffect(() => () => built?.texture.dispose(), [built]);
  if (!built) return null;
  const { field, texture } = built;
  const width = field.cols * field.stepM;
  const height = field.rows * field.stepM;
  return (
    <mesh
      position={[field.minX + width / 2, 0.016, field.minY + height / 2]}
      rotation={[-Math.PI / 2, 0, 0]}
    >
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial
        map={texture}
        transparent
        depthWrite={false}
        toneMapped={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

/** Mappa isolux sul pavimento delle stanze che hanno apparecchi progettati. */
export function LightMap({
  project,
  rooms,
}: {
  project: Project;
  rooms: readonly Room[];
}) {
  return (
    <group>
      {rooms
        .filter((room) => room.geometryStatus === "closed")
        .map((room) => (
          <RoomLightMap key={room.id} project={project} room={room} />
        ))}
    </group>
  );
}
