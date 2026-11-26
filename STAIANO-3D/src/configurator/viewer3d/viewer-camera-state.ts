import { z } from "zod";

const vector = z.tuple([
  z.number().finite(),
  z.number().finite(),
  z.number().finite(),
]);
/** Inquadratura salvata: identica forma della camera condivisa con la Vista Cliente. */
export const viewerCameraPoseSchema = z.object({
  /** Richiesta di inquadratura a cui appartiene: un'altra selezione o un altro piano la invalidano. */
  key: z.string(),
  position: vector,
  target: vector,
  fov: z.number().min(1).max(170),
});
export type ViewerCameraPose = z.infer<typeof viewerCameraPoseSchema>;

let lastPose: ViewerCameraPose | null = null;

/**
 * La 3D viene smontata passando alla 2D: senza questo ricordo tornando al 3D la
 * camera ripartirebbe dall'inquadratura d'insieme, perdendo il punto di vista.
 */
export function rememberViewerCameraPose(pose: ViewerCameraPose) {
  lastPose = pose;
}

/** Inquadratura da ripristinare, solo se è ancora quella richiesta dalla scena attuale. */
export function viewerCameraPose(key: string): ViewerCameraPose | null {
  return lastPose?.key === key ? lastPose : null;
}

export function forgetViewerCameraPose() {
  lastPose = null;
}
