"use client";
import { useState } from "react";
import type { Project, Selection } from "@/schemas/project";
import { drywallGeometries } from "@/domain/geometry/drywall";

/** Fascia di cartongesso sulla pianta: si sceglie col puntatore o da tastiera. */
export function DrywallLayer({
  project,
  floorId,
  width,
  onSelect,
  enabled,
}: {
  project: Project;
  floorId: string;
  width: number;
  onSelect: (selection: Selection) => void;
  enabled: boolean;
}) {
  const [focused, setFocused] = useState<string | null>(null);
  return (
    <g>
      {project.walls
        .filter((w) => w.floorId === floorId && w.drywall)
        .map((wall) => {
          return (
            <g key={wall.id}>
              {drywallGeometries(project, wall).map((geometry) => {
                const room = project.rooms.find(
                  (item) => item.id === geometry.roomId,
                );
                const label = `Cartongesso · ${(geometry.offsetM * 100).toFixed(1)} cm · ${room?.name ?? "lato muro"}`;
                // L'outline del browser è disattivato sui gruppi della pianta:
                // il focus resta visibile ingrossando il fronte della fascia.
                const marked = focused === wall.id;
                return (
                  <g
                    key={geometry.roomId}
                    data-testid="drywall-2d"
                    role={enabled ? "button" : undefined}
                    tabIndex={enabled ? 0 : undefined}
                    aria-label={enabled ? label : undefined}
                    onFocus={() => setFocused(wall.id)}
                    onBlur={() =>
                      setFocused((current) =>
                        current === wall.id ? null : current,
                      )
                    }
                    onKeyDown={(event) => {
                      if (!enabled) return;
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      event.stopPropagation();
                      onSelect({ kind: "wall", id: wall.id });
                    }}
                    onPointerDown={(event) => {
                      if (!enabled) return;
                      event.stopPropagation();
                      onSelect({ kind: "wall", id: wall.id });
                    }}
                  >
                    <title>{label}</title>
                    <polygon
                      points={geometry.polygon
                        .map((p) => `${p.x},${p.y}`)
                        .join(" ")}
                      fill="#d6edf0"
                      fillOpacity={0.35}
                      stroke="#6f9ca4"
                      strokeWidth={width}
                      strokeDasharray={`${width * 5} ${width * 4}`}
                    />
                    <line
                      x1={geometry.front.start.x}
                      y1={geometry.front.start.y}
                      x2={geometry.front.end.x}
                      y2={geometry.front.end.y}
                      stroke={marked ? "var(--tinta)" : "#527e86"}
                      strokeWidth={width * (marked ? 4 : 2)}
                    />
                  </g>
                );
              })}
            </g>
          );
        })}
    </g>
  );
}
