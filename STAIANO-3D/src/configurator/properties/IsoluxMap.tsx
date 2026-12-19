"use client";
import { useEffect, useRef } from "react";
import {
  isoluxColor,
  isoluxRgba,
  type IsoluxField,
} from "@/domain/lighting/point-by-point";
import type { Point } from "@/schemas/project";

const WIDTH = 300;

/** Mappa isolux a falsi colori di una stanza, con muri, apparecchi e legenda in lux. */
export function IsoluxMap({
  field,
  polygon,
  fixtures,
  targetLux,
}: {
  field: IsoluxField;
  polygon: Point[];
  fixtures: readonly Point[];
  targetLux: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const widthM = field.cols * field.stepM;
  const heightM = field.rows * field.stepM;
  const scale = WIDTH / widthM;
  const height = Math.round(heightM * scale);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const cells = document.createElement("canvas");
    cells.width = field.cols;
    cells.height = field.rows;
    cells
      .getContext("2d")!
      .putImageData(
        new ImageData(isoluxRgba(field, targetLux), field.cols, field.rows),
        0,
        0,
      );
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.drawImage(cells, 0, 0, canvas.width, canvas.height);
    const px = (point: Point): [number, number] => [
      (point.x - field.minX) * scale,
      (point.y - field.minY) * scale,
    ];
    context.strokeStyle = "#1c2733";
    context.lineWidth = 2;
    context.beginPath();
    polygon.forEach((point, i) =>
      i ? context.lineTo(...px(point)) : context.moveTo(...px(point)),
    );
    context.closePath();
    context.stroke();
    context.fillStyle = "#fff";
    context.strokeStyle = "#1c2733";
    context.lineWidth = 1;
    for (const point of fixtures) {
      context.beginPath();
      context.arc(...px(point), 3, 0, Math.PI * 2);
      context.fill();
      context.stroke();
    }
  }, [field, polygon, fixtures, targetLux, scale]);
  const ticks = [0.5, 0.8, 1, 1.3, 2];
  return (
    <figure data-testid="isolux-map" style={{ margin: "0.5rem 0" }}>
      <canvas
        ref={ref}
        width={WIDTH}
        height={height}
        role="img"
        aria-label="Mappa dell'illuminamento sul piano di lavoro"
        style={{ width: "100%", height: "auto", display: "block" }}
      />
      <div
        aria-hidden="true"
        style={{
          display: "flex",
          height: 10,
          marginTop: 6,
          borderRadius: 2,
          overflow: "hidden",
        }}
      >
        {Array.from({ length: 40 }, (_, i) => {
          const [r, g, b] = isoluxColor((i / 39) * 2);
          return (
            <span
              key={i}
              style={{ flex: 1, background: `rgb(${r},${g},${b})` }}
            />
          );
        })}
      </div>
      <div
        aria-hidden="true"
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 11,
          color: "#586674",
        }}
      >
        <span>0</span>
        {ticks.map((ratio) => (
          <span key={ratio}>{Math.round(ratio * targetLux)}</span>
        ))}
        <span>lx</span>
      </div>
      <figcaption className="nota">
        Piano di lavoro a 0,85 m, valori mantenuti. Medio{" "}
        {Math.round(field.meanLux)} lx · minimo {Math.round(field.minLux)} ·
        massimo {Math.round(field.maxLux)} · uniformità{" "}
        {field.uniformity.toFixed(2)} (fascia di 0,5 m dai muri esclusa). Il
        verde coincide con il valore richiesto.
      </figcaption>
    </figure>
  );
}
