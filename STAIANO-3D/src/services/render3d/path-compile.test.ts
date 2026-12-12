import { describe, expect, it } from "vitest";
import { patchPathTracerShader } from "./path-compile";

describe("patchPathTracerShader", () => {
  it("zero-initializes the bare SurfaceRecord declarations", () => {
    const material = { onBeforeCompile: undefined } as unknown as {
      onBeforeCompile: (shader: { fragmentShader: string }) => void;
    };
    patchPathTracerShader({ _pathTracer: { material } });
    const shader = {
      fragmentShader:
        "void main() { SurfaceRecord surf; SurfaceRecord fogSurface; }",
    };
    material.onBeforeCompile(shader);
    expect(shader.fragmentShader).not.toContain("SurfaceRecord surf;");
    expect(shader.fragmentShader).not.toContain("SurfaceRecord fogSurface;");
    expect(shader.fragmentShader).toContain("SurfaceRecord surf = SurfaceRecord(false, vec3(0.0)");
    expect(shader.fragmentShader).toContain("SurfaceRecord fogSurface = SurfaceRecord(false, vec3(0.0)");
    // second call is a no-op (already patched material)
    const before = material.onBeforeCompile;
    patchPathTracerShader({ _pathTracer: { material } });
    expect(material.onBeforeCompile).toBe(before);
  });

  it("ignores tracers without the internal path tracer material", () => {
    expect(() => patchPathTracerShader(null)).not.toThrow();
    expect(() => patchPathTracerShader({})).not.toThrow();
  });
});
