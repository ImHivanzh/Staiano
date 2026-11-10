import { create } from "zustand";
import type { Face, P3 } from "@/domain/sketch/geometry";
import type { Inference } from "@/domain/sketch/inference";
import { newSession, type Session, type ToolName } from "@/domain/sketch/tools";

/** Stato della modellazione libera: attivo solo mentre l'operatore usa gli strumenti tipo SketchUp. */
type State = {
  active: boolean;
  session: Session;
  hoverFace: Face | null;
  hoverLineId: string | null;
  /** Spigolo (2 punti) o vertice (1 punto) della faccia superiore sotto il cursore. */
  hoverEdge: P3[] | null;
  inference: Inference | null;
  message: string | null;
  setActive(active: boolean): void;
  setTool(tool: ToolName): void;
  patch(partial: Partial<Omit<State, "setActive" | "setTool" | "patch">>): void;
};

export const useSketchStore = create<State>((set, get) => ({
  active: false,
  session: newSession("select"),
  hoverFace: null,
  hoverLineId: null,
  hoverEdge: null,
  inference: null,
  message: null,
  setActive: (active) =>
    set({
      active,
      session: newSession("select"),
      hoverFace: null,
      hoverLineId: null,
      hoverEdge: null,
      inference: null,
      message: null,
    }),
  setTool: (tool) =>
    set({
      session: newSession(tool, get().session),
      hoverFace: null,
      hoverLineId: null,
      hoverEdge: null,
      inference: null,
      message: null,
    }),
  patch: (partial) => set(partial),
}));
