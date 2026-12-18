// Stessa firma di src/domain/ducted/flexible-curve.ts, con il calcolo in Rust.
// L'originale resta intatto: lo scambio avviene solo nel bundle del benchmark.
import { Curve, CurvePath, LineCurve3, Vector3 } from "three";
import { flexibleDuctMinimumRadiusFactor, flexibleDuctOuterRadiusM } from "@/domain/catalogs/flexible-ducts";
import type { RoutePoint } from "@/domain/ducted/routes";
import { send, wasm } from "./wasm";

class CircularBend extends Curve<Vector3> {
  constructor(readonly center: Vector3, readonly radial: Vector3, readonly tangent: Vector3, readonly angle: number) {
    super();
  }
  getPoint(t: number, target = new Vector3()) {
    return target
      .copy(this.center)
      .addScaledVector(this.radial, Math.cos(t * this.angle))
      .addScaledVector(this.tangent, Math.sin(t * this.angle));
  }
  getPointAt(t: number, target = new Vector3()) {
    return this.getPoint(t, target);
  }
  getLength() {
    return this.radial.length() * this.angle;
  }
}

export function flexibleDuctCurve(points: RoutePoint[], diameterMm: number, productId?: string | null) {
  send(points.flatMap((p) => [p.x, p.elevationM, p.y]));
  const out = wasm.flexible_duct_curve(
    points.length,
    diameterMm,
    flexibleDuctMinimumRadiusFactor(productId, diameterMm),
    flexibleDuctOuterRadiusM(diameterMm, productId),
  );
  if (!out) return null;
  const data = new Float64Array(wasm.memory.buffer, out);
  let i = 2;
  const vector = () => new Vector3(data[i++], data[i++], data[i++]);
  const curve = new CurvePath<Vector3>();
  for (let n = 0; n < data[1]; n++)
    curve.add(
      data[i++] === 0
        ? new LineCurve3(vector(), vector())
        : new CircularBend(vector(), vector(), vector(), data[i++]),
    );
  return { curve, minimumRadiusM: data[0] };
}
