"use client";
import type { ComponentType } from "react";
import {
  ArrowFatUp,
  ArrowsClockwise,
  ArrowsOut,
  ArrowsOutCardinal,
  Circle,
  Cursor,
  Eraser,
  Hand,
  Pencil,
  Rectangle,
  Ruler,
  Selection,
} from "@phosphor-icons/react";
import { useSketchStore } from "@/stores/sketch-store";
import { hint, readout, type ToolName } from "@/domain/sketch/tools";
import styles from "./SketchToolbar.module.css";

const tools: { tool: ToolName; label: string; key: string; Icon: ComponentType<{ size?: number }> }[] = [
  { tool: "select", label: "Seleziona", key: "Spazio", Icon: Cursor },
  { tool: "line", label: "Linea", key: "L", Icon: Pencil },
  { tool: "rect", label: "Rettangolo", key: "R", Icon: Rectangle },
  { tool: "circle", label: "Cerchio", key: "C", Icon: Circle },
  { tool: "pushpull", label: "Tira/Spingi", key: "P", Icon: ArrowFatUp },
  { tool: "offset", label: "Contorno", key: "F", Icon: Selection },
  { tool: "move", label: "Sposta", key: "M", Icon: ArrowsOutCardinal },
  { tool: "rotate", label: "Ruota", key: "Q", Icon: ArrowsClockwise },
  { tool: "erase", label: "Gomma", key: "E", Icon: Eraser },
  { tool: "tape", label: "Metro", key: "T", Icon: Ruler },
  { tool: "orbit", label: "Orbita", key: "O", Icon: ArrowsOut },
  { tool: "pan", label: "Sposta vista", key: "H", Icon: Hand },
];

/** Tavolozza degli strumenti di modellazione, casella delle misure e suggerimento del gesto. */
export function SketchToolbar() {
  const session = useSketchStore((s) => s.session);
  const inference = useSketchStore((s) => s.inference);
  const message = useSketchStore((s) => s.message);
  const setTool = useSketchStore((s) => s.setTool);
  return (
    <>
      <div className={styles.palette} role="toolbar" aria-label="Strumenti di modellazione" data-testid="sketch-palette">
        {tools.map(({ tool, label, key, Icon }) => (
          <button
            key={tool}
            type="button"
            className={styles.tool}
            aria-pressed={session.tool === tool}
            aria-label={label}
            title={`${label} (${key})`}
            data-tool={tool}
            onClick={() => setTool(tool)}
          >
            <Icon size={20} />
          </button>
        ))}
      </div>
      <div className={styles.status} data-testid="sketch-status">
        <span className={message ? styles.error : styles.hint}>{message ?? hint(session)}</span>
        {inference && <span className={styles.snap}>{inference.label}</span>}
        <output className={styles.measure} data-testid="sketch-measure" title="Digita un valore e premi Invio">
          {session.typed || readout(session)}
        </output>
      </div>
    </>
  );
}
