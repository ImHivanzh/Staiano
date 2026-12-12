import models from "../../../public/models/splits/manifest.json";
import cassettes from "../../../public/models/cassettes/manifest.json";

/**
 * Wall-split GLB gate: EXACT match on (family, widthMm, heightMm, depthMm) against the
 * per-envelope manifest (one GLB per distinct catalogue envelope). Anything else — unknown
 * family, manually edited dimensions, or catalogue sizes outside the generated envelopes —
 * returns null and the viewer keeps its sketch renderer; a model is never non-uniformly
 * stretched onto another size. Unknown families stay on the sketch by design (silent).
 */
export function splitWallModelUrl(
  family: string | undefined,
  widthMm?: number,
  heightMm?: number,
  depthMm?: number,
) {
  if (!family || widthMm === undefined || heightMm === undefined || depthMm === undefined)
    return null;
  const dims = [widthMm, heightMm, depthMm].map((value) => Math.round(value));
  return (
    models.find(
      (model) =>
        model.family === family &&
        model.dimensionsMm.every((value, index) => value === dims[index]),
    )?.url ?? null
  );
}

/** Reconstructed ceiling cassettes; unknown cassette families keep the procedural renderer. */
export function cassetteModelUrl(family: string | undefined) {
  return cassettes.find((model) => model.family === family)?.url ?? null;
}
