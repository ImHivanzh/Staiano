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
  HouseLine,
  Pencil,
  Rectangle,
  Ruler,
  Selection,
} from "@phosphor-icons/react";
import { useSketchStore } from "@/stores/sketch-store";
import { hint, readout, type ToolName } from "@/domain/sketch/tools";
import styles from "./SketchToolbar.module.css";

type Tool = {
  tool: ToolName;
  label: string;
  key: string;
  Icon: ComponentType<{ size?: number }>;
};

/** Tasto mostrato nel tooltip → valore di `aria-keyshortcuts`. */
function keyshortcut(key: string) {
  return key === "Spazio" ? "Space" : key;
}

// Stessi gruppi e tasti di SketchUp; Tetto (K) è in più.
const groups: { title: string; tools: Tool[] }[] = [
  { title: "", tools: [{ tool: "select", label: "Seleziona", key: "Spazio", Icon: Cursor }] },
  {
    title: "Disegna",
    tools: [
      { tool: "line", label: "Linea", key: "L", Icon: Pencil },
      { tool: "rect", label: "Rettangolo", key: "R", Icon: Rectangle },
      { tool: "circle", label: "Cerchio", key: "C", Icon: Circle },
    ],
  },
  {
    title: "Modifica",
    tools: [
      { tool: "pushpull", label: "Tira/Spingi", key: "P", Icon: ArrowFatUp },
      { tool: "move", label: "Sposta", key: "M", Icon: ArrowsOutCardinal },
      { tool: "rotate", label: "Ruota", key: "Q", Icon: ArrowsClockwise },
      { tool: "offset", label: "Contorno", key: "F", Icon: Selection },
      { tool: "roof", label: "Tetto", key: "K", Icon: HouseLine },
      { tool: "erase", label: "Gomma", key: "E", Icon: Eraser },
    ],
  },
  {
    title: "Vista e misure",
    tools: [
      { tool: "tape", label: "Metro", key: "T", Icon: Ruler },
      { tool: "orbit", label: "Orbita", key: "O", Icon: ArrowsOut },
      { tool: "pan", label: "Sposta vista", key: "H", Icon: Hand },
    ],
  },
];

/** Tavolozza degli strumenti di modellazione, casella delle misure e istruzione del passo corrente. */
export function SketchToolbar() {
  const session = useSketchStore((s) => s.session);
  const inference = useSketchStore((s) => s.inference);
  const message = useSketchStore((s) => s.message);
  const setTool = useSketchStore((s) => s.setTool);
  const current = groups.flatMap((g) => g.tools).find((t) => t.tool === session.tool);
  return (
    <>
      <div className={styles.palette} role="toolbar" aria-label="Strumenti di modellazione" data-testid="sketch-palette">
        {groups.map((group) => (
          <div
            key={group.title || "select"}
            className={styles.group}
            role="group"
            aria-label={group.title || "Selezione"}
          >
            {group.title && <span className={styles.groupTitle}>{group.title}</span>}
            {group.tools.map(({ tool, label, key, Icon }) => (
              <button
                key={tool}
                type="button"
                className={styles.tool}
                aria-pressed={session.tool === tool}
                aria-label={label}
                aria-keyshortcuts={keyshortcut(key)}
                title={`${label} (${key})`}
                data-tool={tool}
                onClick={() => setTool(tool)}
              >
                <Icon size={18} />
                <span>{label}</span>
                <kbd>{key}</kbd>
              </button>
            ))}
          </div>
        ))}
        <details className={styles.help}>
          <summary>Come si fa un tetto</summary>
          <ol>
            <li>
              <strong>Tetto (K)</strong>: clicca il soffitto di una stanza o una faccia piana, alza il colmo e clicca
              (o digita i metri). <kbd>Tab</kbd> passa da due falde a padiglione; <kbd>Maiusc</kbd>+clic copre tutta la
              casa.
            </li>
            <li>
              <strong>Come in SketchUp</strong>: Rettangolo, Linea da spigolo a spigolo per dividere la faccia, poi
              Sposta sulla linea, <kbd>↑</kbd> e alza il colmo.
            </li>
            <li>
              <strong>Tira/Spingi</strong> sul soffitto o sulla falda di una stanza ne cambia altezza o colmo.
            </li>
          </ol>
          <p>
            Assi: rosso <kbd>→</kbd>, verde <kbd>←</kbd>, blu <kbd>↑</kbd>. Esc annulla, Ctrl+Z torna indietro. Tasto
            destro sposta la vista, rotellina centrale orbita.
          </p>
        </details>
      </div>
      <div className={styles.status} data-testid="sketch-status">
        <strong className={styles.toolName}>{current?.label}</strong>
        <span className={message ? styles.error : styles.hint}>{message ?? hint(session)}</span>
        {inference && <span className={styles.snap}>{inference.label}</span>}
        {session.lock && (
          <span className={styles.snap} data-axis={session.lock}>
            Asse {session.lock === "x" ? "rosso" : session.lock === "y" ? "verde" : "blu"} bloccato
          </span>
        )}
        <label className={styles.measureBox}>
          <span>Misure</span>
          <output className={styles.measure} data-testid="sketch-measure" title="Digita un valore e premi Invio">
            {session.typed || readout(session)}
          </output>
        </label>
      </div>
    </>
  );
}
