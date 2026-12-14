"use client";
import { useEffect, useMemo, useRef } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type { Project, Selection, WallControl } from "@/schemas/project";

const MODE_LABEL: Record<WallControl["mode"], string> = {
  heat: "CALORE",
  cool: "FREDDO",
  auto: "AUTO",
};

/** Display del comando: canvas ridisegnato a ogni cambio di stato (niente Html, entra in F4). */
function WallControlDisplay({ control }: { control: WallControl }) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 640;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = control.on ? "#141a20" : "#050607";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (control.on) {
      ctx.fillStyle = control.mode === "heat" ? "#ff9d5c" : "#6ec3ff";
      ctx.font = "bold 64px Arial";
      ctx.textAlign = "right";
      ctx.fillText(MODE_LABEL[control.mode], 970, 110);
      ctx.fillStyle = "#f2f6f8";
      ctx.font = "bold 330px Arial";
      ctx.textAlign = "left";
      ctx.fillText(`${control.setpointC.toFixed(1)}°`, 40, 430, 820);
      ctx.font = "44px Arial";
      ctx.fillStyle = "#9fb2bd";
      ctx.textAlign = "left";
      ctx.fillText(control.name || "ON", 48, 580, 900);
      ctx.beginPath();
      ctx.arc(928, 556, 22, 0, Math.PI * 2);
      ctx.fillStyle = "#57e389";
      ctx.fill();
    } else {
      // Spento: fondo quasi nero e solo un puntino di standby.
      ctx.beginPath();
      ctx.arc(512, 320, 14, 0, Math.PI * 2);
      ctx.fillStyle = "#3a444c";
      ctx.fill();
    }
    const result = new THREE.CanvasTexture(canvas);
    result.colorSpace = THREE.SRGBColorSpace;
    result.anisotropy = 4;
    return result;
  }, [control.on, control.mode, control.setpointC, control.name]);
  useEffect(() => () => texture.dispose(), [texture]);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: texture,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    [texture],
  );
  useEffect(() => () => material.dispose(), [material]);
  const w = control.widthMm / 1000;
  const h = control.heightMm / 1000;
  const d = control.depthMm / 1000;
  return (
    <mesh
      material={material}
      position={[0, 0, d / 2 + 0.0012]}
      userData={{ skipExport: true }}
    >
      <planeGeometry args={[w * 0.88, h * 0.8]} />
    </mesh>
  );
}

export function WallControlMeshes({
  project,
  activeFloorId,
  isolatedRoomId,
  selectedIds,
  onSelect,
  photoMode = false,
  onPhotoToggle,
  pressRef,
}: {
  project: Project;
  activeFloorId: string;
  isolatedRoomId?: string;
  selectedIds: ReadonlySet<string>;
  onSelect: (selection: Selection, activate?: boolean) => void;
  /** F4 interattivo: il click accende/spegne il comando, senza selezionare. */
  photoMode?: boolean;
  onPhotoToggle?: (id: string) => void;
  /** Scudo gesto F4-render di Viewer3D: il press non deve uscire dal render. */
  pressRef?: { current: { id: string; at: number } | null };
}) {
  const pressAt = useRef<{ id: string; x: number; y: number } | null>(null);
  const controls = (project.wallControls ?? []).filter(
    (item) =>
      item.floorId === activeFloorId &&
      (!isolatedRoomId || item.roomId === isolatedRoomId),
  );
  if (!controls.length) return null;
  const choose =
    (id: string, activate = false) =>
    (event: ThreeEvent<MouseEvent>) => {
      event.stopPropagation();
      onSelect({ kind: "device", id }, activate);
    };
  return (
    <>
      {controls.map((item) => {
        const w = item.widthMm / 1000;
        const h = item.heightMm / 1000;
        const d = item.depthMm / 1000;
        return (
          <group
            key={item.id}
            position={[item.position.x, item.elevationM, item.position.y]}
            rotation={[0, -item.rotation, 0]}
            userData={{ skipExport: true, sketchupId: item.id, componentColorDisabled: selectedIds.has(item.id) }}
            onPointerDown={(event) => {
              pressAt.current = {
                id: item.id,
                x: event.nativeEvent.clientX,
                y: event.nativeEvent.clientY,
              };
              // In F4 il press sul comando non è un gesto di uscita dal render.
              if (photoMode && pressRef)
                pressRef.current = { id: item.id, at: Date.now() };
            }}
            onClick={(event) => {
              if (photoMode) {
                event.stopPropagation();
                const press = pressAt.current;
                pressAt.current = null;
                if (pressRef?.current?.id === item.id) pressRef.current = null;
                if (event.nativeEvent.detail === 2) return;
                // Trascinare per orbitare non deve azionare il comando.
                if (
                  press &&
                  press.id === item.id &&
                  Math.hypot(
                    event.nativeEvent.clientX - press.x,
                    event.nativeEvent.clientY - press.y,
                  ) > 4
                )
                  return;
                onPhotoToggle?.(item.id);
                return;
              }
              choose(item.id)(event);
            }}
            onDoubleClick={(event) => {
              if (photoMode) {
                event.stopPropagation();
                pressAt.current = null;
                if (pressRef?.current?.id === item.id) pressRef.current = null;
                return;
              }
              choose(item.id, true)(event);
            }}
          >
            <mesh userData={{ skipExport: true }}>
              <boxGeometry args={[w, h, d]} />
              <meshStandardMaterial color="#eef0ee" roughness={0.45} />
            </mesh>
            <WallControlDisplay control={item} />
            {selectedIds.has(item.id) && (
              <mesh
                scale={[1.08, 1.1, 1.15]}
                userData={{ skipExport: true }}
              >
                <boxGeometry args={[w, h, d]} />
                <meshBasicMaterial
                  color="#3d5a80"
                  wireframe
                  transparent
                  opacity={0.9}
                  toneMapped={false}
                />
              </mesh>
            )}
          </group>
        );
      })}
    </>
  );
}
