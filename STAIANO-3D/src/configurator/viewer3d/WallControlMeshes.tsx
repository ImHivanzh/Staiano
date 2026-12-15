"use client";
import { useEffect, useMemo, useRef } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import type { Project, Selection, WallControl } from "@/schemas/project";
import type { WallControlAction } from "@/domain/wall-controls/apply";
import {
  WALL_CONTROL_DISPLAY,
  WALL_CONTROL_ZONE_RECTS,
  wallControlZoneAt,
  type WallControlZoneRect,
} from "./wall-control-display";

const MODE_LABEL: Record<WallControl["mode"], string> = {
  heat: "CALORE",
  cool: "FREDDO",
  auto: "AUTO",
};

const MODE_COLOR: Record<WallControl["mode"], string> = {
  heat: "#ff9d5c",
  cool: "#6ec3ff",
  auto: "#c9d6df",
};

type DisplayCtx = CanvasRenderingContext2D;

function roundedButton(
  ctx: DisplayCtx,
  rect: WallControlZoneRect,
  fill = "#232d36",
  stroke = "#3a4a56",
) {
  const r = 18;
  ctx.beginPath();
  ctx.roundRect(rect.x, rect.y, rect.w, rect.h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

function drawPowerIcon(ctx: DisplayCtx, rect: WallControlZoneRect, color: string) {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  ctx.strokeStyle = color;
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.arc(cx, cy + 4, 26, -Math.PI / 2 + 0.7, -Math.PI / 2 - 0.7 + Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - 30);
  ctx.lineTo(cx, cy - 2);
  ctx.stroke();
}

function drawSign(
  ctx: DisplayCtx,
  rect: WallControlZoneRect,
  plus: boolean,
  color = "#c9d6df",
) {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  ctx.strokeStyle = color;
  ctx.lineWidth = 10;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(cx - 28, cy);
  ctx.lineTo(cx + 28, cy);
  ctx.stroke();
  if (plus) {
    ctx.beginPath();
    ctx.moveTo(cx, cy - 28);
    ctx.lineTo(cx, cy + 28);
    ctx.stroke();
  }
}

/**
 * Display del comando: canvas ridisegnato a ogni cambio di stato (niente Html,
 * entra in F4). I pulsanti disegnati coincidono con WALL_CONTROL_ZONE_RECTS,
 * così il click 3D (wallControlZoneAt) aziona la zona giusta.
 */
function WallControlDisplay({ control }: { control: WallControl }) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = WALL_CONTROL_DISPLAY.width;
    canvas.height = WALL_CONTROL_DISPLAY.height;
    const ctx = canvas.getContext("2d")!;
    const rects = WALL_CONTROL_ZONE_RECTS;
    ctx.fillStyle = control.on ? "#141a20" : "#050607";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (control.on) {
      roundedButton(ctx, rects.power);
      drawPowerIcon(ctx, rects.power, "#c9d6df");
      roundedButton(ctx, rects.mode);
      ctx.fillStyle = MODE_COLOR[control.mode];
      ctx.font = "bold 52px Arial";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(
        MODE_LABEL[control.mode],
        rects.mode.x + rects.mode.w / 2,
        rects.mode.y + rects.mode.h / 2 + 2,
        rects.mode.w - 24,
      );
      roundedButton(ctx, rects.cooler);
      drawSign(ctx, rects.cooler, false);
      roundedButton(ctx, rects.warmer);
      drawSign(ctx, rects.warmer, true);
      ctx.fillStyle = "#f2f6f8";
      ctx.font = "bold 280px Arial";
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(`${control.setpointC.toFixed(1)}°`, 512, 420, 640);
      ctx.font = "44px Arial";
      ctx.fillStyle = "#9fb2bd";
      ctx.textAlign = "left";
      ctx.fillText(control.name || "ON", 48, 580, 820);
      ctx.beginPath();
      ctx.arc(928, 556, 22, 0, Math.PI * 2);
      ctx.fillStyle = "#57e389";
      ctx.fill();
    } else {
      // Spento: fondo quasi nero, puntino di standby e power attenuato.
      roundedButton(ctx, rects.power, "#101418", "#2a343c");
      drawPowerIcon(ctx, rects.power, "#5b6873");
      ctx.beginPath();
      ctx.arc(928, 556, 12, 0, Math.PI * 2);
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
      userData={{ skipExport: true, wallControlDisplay: true }}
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
  onAction,
  pressRef,
}: {
  project: Project;
  activeFloorId: string;
  isolatedRoomId?: string;
  selectedIds: ReadonlySet<string>;
  onSelect: (selection: Selection, activate?: boolean) => void;
  /** F4 interattivo: il click sul comando aziona senza selezionare. */
  photoMode?: boolean;
  /**
   * Click grafico sui pulsanti del display (3D normale e F4): accensione,
   * modo e setpoint salvati nel progetto. Undefined in sola lettura.
   */
  onAction?: (id: string, action: WallControlAction) => void;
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
              const press = pressAt.current;
              // Trascinare per orbitare non deve azionare il comando, in
              // entrambe le modalità: lo scudo si applica prima dei pulsanti.
              const dragged = Boolean(
                press &&
                  press.id === item.id &&
                  Math.hypot(
                    event.nativeEvent.clientX - press.x,
                    event.nativeEvent.clientY - press.y,
                  ) > 4,
              );
              const zone =
                event.object.userData?.wallControlDisplay && event.uv
                  ? wallControlZoneAt(event.uv.x, event.uv.y)
                  : null;
              // Da spento solo il power è attivo; acceso ogni pulsante.
              if (
                zone &&
                (zone === "power" || item.on) &&
                onAction
              ) {
                // Pulsante grafico del display: aziona senza selezionare.
                event.stopPropagation();
                pressAt.current = null;
                if (pressRef?.current?.id === item.id) pressRef.current = null;
                if (dragged || event.nativeEvent.detail === 2) return;
                onAction(item.id, zone);
                return;
              }
              if (photoMode) {
                event.stopPropagation();
                pressAt.current = null;
                if (pressRef?.current?.id === item.id) pressRef.current = null;
                if (event.nativeEvent.detail === 2) return;
                if (dragged) return;
                // F4 fuori dai pulsanti: resta il toggle on/off sul display.
                onAction?.(item.id, "power");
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
