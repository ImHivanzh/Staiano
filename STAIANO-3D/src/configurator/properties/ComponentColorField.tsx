"use client";

import { useState } from "react";
import { useProjectStore } from "@/stores/project-store";
import type { Project } from "@/schemas/project";

export function withComponentColor(project: Project, id: string, color: string | null): Project {
  const componentColors = { ...project.componentColors };
  if (color === null) delete componentColors[id];
  else componentColors[id] = color.toLowerCase();
  return { ...project, componentColors };
}

/** Colore di presentazione: non modifica il colore o la finitura di catalogo. */
export function ComponentColorField({ id, locked = false }: { id: string; locked?: boolean }) {
  const project = useProjectStore((state) => state.project);
  const readOnly = useProjectStore((state) => state.readOnly);
  const commit = useProjectStore((state) => state.commit);
  const saved = project?.componentColors?.[id];
  if (!project) return null;
  return <ColorEditor key={`${id}:${saved ?? "default"}`} id={id} saved={saved} disabled={readOnly || locked} commit={commit} />;
}

export function ColorEditor({ id, saved, disabled, commit }: {
  id: string;
  saved?: string;
  disabled: boolean;
  commit: ReturnType<typeof useProjectStore.getState>["commit"];
}) {
  const [color, setColor] = useState(saved ?? "#dcdcd7");
  return (
    <div className="campo campo-colore" data-testid="component-color-field">
      <label className="campo">
        <span>Colore personalizzato</span>
        <input
          type="color"
          aria-label="Colore personalizzato"
          value={color}
          disabled={disabled}
          onChange={(event) => setColor(event.target.value)}
        />
        <small>Il colore si vede nel 3D dopo la deselezione.</small>
      </label>
      <div>
        <button
          type="button"
          className="bottone piccolo"
          disabled={disabled || saved?.toLowerCase() === color.toLowerCase()}
          onClick={() => commit((current) => withComponentColor(current, id, color))}
        >
          Applica colore
        </button>{" "}
        <button
          type="button"
          className="bottone piccolo"
          disabled={disabled || !saved}
          onClick={() => commit((current) => withComponentColor(current, id, null))}
        >
          Ripristina colore
        </button>
      </div>
    </div>
  );
}
