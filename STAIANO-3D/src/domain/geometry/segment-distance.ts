import {
  addScaledVec3,
  distanceSqVec3,
  dotVec3,
  lengthSqVec3,
  subVec3,
  type Vec3,
} from "./vectors";

/** Distanza² minima fra i segmenti a–b e c–d (stesse formule del vecchio Vector3). */
export function segmentDistance(a: Vec3, b: Vec3, c: Vec3, d: Vec3) {
  const u = subVec3(b, a),
    v = subVec3(d, c),
    w = subVec3(a, c);
  const uu = lengthSqVec3(u),
    vv = lengthSqVec3(v),
    uv = dotVec3(u, v),
    uw = dotVec3(u, w),
    vw = dotVec3(v, w),
    det = uu * vv - uv * uv;
  const pointDistance = (
    p: Vec3,
    q: Vec3,
    direction: Vec3,
    length: number,
  ) =>
    distanceSqVec3(
      p,
      addScaledVec3(
        q,
        direction,
        length
          ? Math.max(0, Math.min(1, dotVec3(subVec3(p, q), direction) / length))
          : 0,
      ),
    );
  let best = Math.min(
    pointDistance(a, c, v, vv),
    pointDistance(b, c, v, vv),
    pointDistance(c, a, u, uu),
    pointDistance(d, a, u, uu),
  );
  if (det > 1e-12) {
    const s = (uv * vw - vv * uw) / det,
      t = (uu * vw - uv * uw) / det;
    if (s >= 0 && s <= 1 && t >= 0 && t <= 1)
      best = Math.min(
        best,
        distanceSqVec3(
          addScaledVec3(a, u, s),
          addScaledVec3(c, v, t),
        ),
      );
  }
  return best;
}
