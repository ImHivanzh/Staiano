import { useProjectStore } from "@/stores/project-store";
import {
  applyOutdoorEdit,
  type SyncEdit,
} from "@/services/sketchup-sync/outdoor";

import { applyDuctWaypointEdit, applyDuctColorEdit, type DuctWaypointEdit, type DuctColorEdit } from "@/services/sketchup-sync/ducts";
import { applyWallEndpointEdit, type WallEndpointEdit } from "@/services/sketchup-sync/walls";
import type { Project } from "@/schemas/project";

/** Called after the network response, so a stale pre-request project is never used. */
export function applyBridgeEdits(projectId: string, edits: SyncEdit[], ductEdits: DuctWaypointEdit[] = [], ductColors: DuctColorEdit[] = [], wallEdits: WallEndpointEdit[] = []): void {
  const store = useProjectStore.getState();
  if (!store.project || store.project.id !== projectId || store.readOnly)
    throw Error("Progetto cambiato o in sola lettura.");
  const apply = (p: Project) => wallEdits.reduce(applyWallEndpointEdit,
    ductColors.reduce(applyDuctColorEdit,
      ductEdits.reduce(applyDuctWaypointEdit, edits.reduce(applyOutdoorEdit, p))));
  const candidate = apply(store.project);
  if (candidate === store.project) return;
  store.commit(apply);
  const error = useProjectStore.getState().error;
  if (error) throw Error(error);
}
