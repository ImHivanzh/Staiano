"use client";
import { useEffect, useRef } from "react";
import { MagnifyingGlassPlus, X } from "@phosphor-icons/react";
import type { WallControl } from "@/schemas/project";
import type { WallControlAction } from "@/domain/wall-controls/apply";
import { formatNumber } from "@/utils/format";
import { drawWallControlDisplay } from "./wall-control-canvas";
import {
  WALL_CONTROL_DISPLAY,
  WALL_CONTROL_ZONE_RECTS,
} from "./wall-control-display";
import styles from "./WallControlPad.module.css";

const LABELS: Record<WallControlAction, string> = {
  power: "Accendi o spegni",
  mode: "Cambia modo",
  cooler: "Abbassa la temperatura",
  warmer: "Alza la temperatura",
};

const percent = (value: number, total: number) => `${(value / total) * 100}%`;

/** Lo stesso display del muro, a grandezza di dito: quello in scena è di 12 cm. */
export function WallControlPad({
  control,
  room,
  onAction,
  onZoom,
  onClose,
}: {
  control: WallControl;
  room?: string;
  onAction: (id: string, action: WallControlAction) => void;
  onZoom: () => void;
  onClose: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) drawWallControlDisplay(canvas.current, control);
  }, [control]);
  return (
    <div className={styles.pad} role="group" aria-label="Comando a parete">
      <div className={styles.head}>
        <strong>{room ?? "Comando a parete"}</strong>
        <button type="button" aria-label="Avvicina il comando" onClick={onZoom}>
          <MagnifyingGlassPlus size={18} aria-hidden="true" />
        </button>
        <button type="button" aria-label="Chiudi il comando" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.display}>
        <canvas ref={canvas} aria-hidden="true" />
        <output className={styles.srOnly} aria-live="polite">
          {control.on
            ? `${formatNumber(control.setpointC, 1)} gradi, modo ${{ heat: "caldo", cool: "freddo", auto: "auto" }[control.mode]}`
            : "Spento"}
        </output>
        {(Object.keys(LABELS) as WallControlAction[]).map((action) => {
          const rect = WALL_CONTROL_ZONE_RECTS[action];
          return (
            <button
              key={action}
              type="button"
              aria-label={LABELS[action]}
              // Da spento risponde solo l'accensione, come sul muro.
              disabled={!control.on && action !== "power"}
              onClick={() => onAction(control.id, action)}
              style={{
                left: percent(rect.x, WALL_CONTROL_DISPLAY.width),
                top: percent(rect.y, WALL_CONTROL_DISPLAY.height),
                width: percent(rect.w, WALL_CONTROL_DISPLAY.width),
                height: percent(rect.h, WALL_CONTROL_DISPLAY.height),
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
