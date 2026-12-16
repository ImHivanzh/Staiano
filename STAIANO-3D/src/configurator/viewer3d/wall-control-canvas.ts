import type { WallControl } from "@/schemas/project";
import {
  WALL_CONTROL_DISPLAY,
  WALL_CONTROL_ZONE_RECTS,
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

/** Display del comando: stesso disegno sul muro in 3D e nella pulsantiera. */
export function drawWallControlDisplay(
  canvas: HTMLCanvasElement,
  control: WallControl,
) {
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
}
