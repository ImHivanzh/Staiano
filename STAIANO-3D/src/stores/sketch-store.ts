import { create } from "zustand";
import type { Face } from "@/domain/sketch/geometry";
import type { Inference } from "@/domain/sketch/inference";
import { newSession, type Session, type ToolName } from "@/domain/sketch/tools";

/** Stato della modellazione libera: attivo solo mentre l'operatore usa gli strumenti tipo SketchUp. */
type State = {
  active: boolean;
  session: Session;
  hoverFace: Face | null;
  hoverLineId: string | null;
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
  inference: null,
  message: null,
  setActive: (active) =>
    set({
      active,
      session: newSession("select"),
      hoverFace: null,
      hoverLineId: null,
      inference: null,
      message: null,
    }),
  setTool: (tool) =>
    set({
      session: newSession(tool, get().session),
      hoverFace: null,
      hoverLineId: null,
      inference: null,
      message: null,
    }),
  patch: (partial) => set(partial),
}));
