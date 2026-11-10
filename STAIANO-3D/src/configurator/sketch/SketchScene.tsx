"use client";
import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { Project, Solid } from "@/schemas/project";
import { useProjectStore } from "@/stores/project-store";
import { useSketchStore } from "@/stores/sketch-store";
import {
  pickFace,
  rayOnPlane,
  rayToSegment,
  type Face,
  type P3,
  type Ray,
} from "@/domain/sketch/geometry";
import { infer, snapSources, type SnapSources } from "@/domain/sketch/inference";
import {
  candidate,
  click,
  deleteSelected,
  finishLine,
  hover,
  newSession,
  planeZ,
  repeatPushPull,
  type Hit,
  type Session,
  type ToolName,
} from "@/domain/sketch/tools";

// Piano: (x, y) → three (x, ·, z); quota → three y.
const to3 = (p: P3): [number, number, number] => [p.x, p.z, p.y];
const newId = () => crypto.randomUUID();

function solidGeometry(solid: Solid) {
  const shape = new THREE.Shape(
    solid.profile.map((p) => new THREE.Vector2(p.x, -p.y)),
  );
  for (const hole of solid.holes ?? [])
    shape.holes.push(new THREE.Path(hole.map((p) => new THREE.Vector2(p.x, -p.y))));
  return solid.heightM < 1e-6
    ? new THREE.ShapeGeometry(shape)
    : new THREE.ExtrudeGeometry(shape, { depth: solid.heightM, bevelEnabled: false });
}

function SolidMesh({ solid, selected }: { solid: Solid; selected: boolean }) {
  const key = JSON.stringify([solid.profile, solid.holes, solid.heightM]);
  const geometry = useMemo(() => solidGeometry(solid), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const edges = useMemo(() => new THREE.EdgesGeometry(geometry, 25), [geometry]);
  useEffect(
    () => () => {
      geometry.dispose();
      edges.dispose();
    },
    [geometry, edges],
  );
  const flat = solid.heightM < 1e-6;
  return (
    <group
      position={[0, solid.baseZ, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      name={`Volume ${solid.id}`}
      userData={{ sketchupGroup: true }}
    >
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial
          color={selected ? "#8fbbc4" : "#ebe6dc"}
          roughness={0.9}
          side={THREE.DoubleSide}
          // Le facce piane si appoggiano sulla quota di un volume sotto: vincono sul z-fighting.
          polygonOffset={flat}
          polygonOffsetFactor={flat ? -2 : 0}
          polygonOffsetUnits={flat ? -2 : 0}
        />
      </mesh>
      <lineSegments geometry={edges}>
        <lineBasicMaterial color={selected ? "#1f5f6e" : "#2b2b2b"} />
      </lineSegments>
    </group>
  );
}

function FaceHighlight({ face, color }: { face: Face; color: string }) {
  const geometry = useMemo(() => {
    if (face.kind === "side") {
      const g = new THREE.BufferGeometry();
      const v = face.polygon.flatMap((p) => to3(p));
      g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      return g;
    }
    return new THREE.ShapeGeometry(
      new THREE.Shape(face.polygon.map((p) => new THREE.Vector2(p.x, -p.y))),
    );
  }, [face]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const horizontal = face.kind !== "side";
  return (
    <mesh
      geometry={geometry}
      position={horizontal ? [0, face.z + 0.003, 0] : [0, 0, 0]}
      rotation={horizontal ? [-Math.PI / 2, 0, 0] : [0, 0, 0]}
      renderOrder={5}
    >
      <meshBasicMaterial
        color={color}
        transparent
        opacity={0.4}
        side={THREE.DoubleSide}
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-4}
        polygonOffsetUnits={-4}
      />
    </mesh>
  );
}

function FreeLines({ project, floorId, highlight }: { project: Project; floorId: string; highlight: string | null }) {
  const lines = (project.sketchLines ?? []).filter((l) => l.floorId === floorId);
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(lines.flatMap((l) => [...to3(l.start), ...to3(l.end)]), 3),
    );
    return g;
  }, [lines]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const hovered = lines.find((l) => l.id === highlight);
  return (
    <>
      {lines.length > 0 && (
        <lineSegments geometry={geometry}>
          <lineBasicMaterial color="#1b1b1b" />
        </lineSegments>
      )}
      {hovered && <Line points={[to3(hovered.start), to3(hovered.end)]} color="#d33" lineWidth={3} />}
    </>
  );
}

const inferenceColor: Record<string, string> = {
  endpoint: "#27ae60",
  midpoint: "#17a2b8",
  edge: "#d63031",
  "axis-x": "#d63031",
  "axis-y": "#27ae60",
  "axis-z": "#2d6cdf",
  face: "#2d6cdf",
};

// Le sorgenti di aggancio si ricalcolano solo se cambia il progetto.
let sourcesCache: { project: Project; floorId: string; value: SnapSources } | null = null;
const sourcesFor = (project: Project, floorId: string) => {
  if (sourcesCache?.project !== project || sourcesCache.floorId !== floorId)
    sourcesCache = { project, floorId, value: snapSources(project, floorId) };
  return sourcesCache.value;
};

const SHORTCUTS: Record<string, ToolName> = {
  " ": "select",
  l: "line",
  r: "rect",
  c: "circle",
  p: "pushpull",
  f: "offset",
  m: "move",
  q: "rotate",
  e: "erase",
  t: "tape",
  o: "orbit",
  h: "pan",
};

/** Raccoglie gli eventi del mouse e della tastiera mentre gli strumenti di modellazione sono attivi. */
function SketchController() {
  const { camera, gl, invalidate } = useThree();
  useEffect(() => {
    const el = gl.domElement;
    const raycaster = new THREE.Raycaster();
    let lastHit: Hit | null = null;
    let down: { x: number; y: number } | null = null;
    const sketch = () => useSketchStore.getState();
    const model = () => {
      const s = useProjectStore.getState();
      return { project: s.project, floorId: s.activeFloorId };
    };

    const hitFor = (event: { clientX: number; clientY: number }): Hit | null => {
      const { project, floorId } = model();
      if (!project) return null;
      const rect = el.getBoundingClientRect();
      raycaster.setFromCamera(
        new THREE.Vector2(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          -(((event.clientY - rect.top) / rect.height) * 2 - 1),
        ),
        camera,
      );
      const o = raycaster.ray.origin,
        d = raycaster.ray.direction;
      const ray: Ray = { origin: { x: o.x, y: o.z, z: o.y }, dir: { x: d.x, y: d.z, z: d.y } };
      const s = sketch().session;
      const pick = pickFace(project.solids ?? [], ray, floorId);
      const z = planeZ(s, pick);
      const onPlane = rayOnPlane(ray, z);
      const horizontalHit = pick && pick.face.kind !== "side" && !s.pts.length;
      const raw: P3 = horizontalHit ? pick.point : (onPlane ?? pick?.point ?? { x: 0, y: 0, z });
      const distance = camera.position.distanceTo(new THREE.Vector3(raw.x, raw.z, raw.y));
      const fov = ((camera as THREE.PerspectiveCamera).fov ?? 38) * (Math.PI / 180);
      const tolerance = (12 * 2 * distance * Math.tan(fov / 2)) / rect.height;
      const usesInference = ["line", "rect", "circle", "move", "rotate", "tape"].includes(s.tool);
      const inference = usesInference
        ? infer({
            raw,
            // Rettangolo e cerchio si tirano in diagonale: l'aggancio agli assi li schiaccerebbe.
            anchor: ["line", "move", "tape"].includes(s.tool) ? (s.pts.at(-1) ?? null) : null,
            lock: s.lock === "x" || s.lock === "y" ? s.lock : null,
            tolerance,
            sources: sourcesFor(project, floorId),
          })
        : null;
      let lineId: string | null = null;
      if (s.tool === "erase") {
        let best = tolerance;
        for (const line of project.sketchLines ?? []) {
          if (line.floorId !== floorId) continue;
          const r = rayToSegment(ray, line.start, line.end);
          if (r.distance < best && (!pick || r.s < pick.t)) {
            best = r.distance;
            lineId = line.id;
          }
        }
      }
      sketch().patch({ inference: inference?.kind === "free" ? null : inference });
      return { ray, cursor: inference?.point ?? raw, pick, lineId };
    };

    const apply = (outcome: ReturnType<typeof click>) => {
      const { project, ...rest } = outcome;
      if (project) useProjectStore.getState().commit(() => project);
      sketch().patch({
        session: outcome.session,
        message: rest.error ?? null,
      });
      invalidate();
    };

    const onMove = (event: PointerEvent) => {
      const hit = hitFor(event);
      if (!hit) return;
      lastHit = hit;
      const store = sketch();
      const session = hover(store.session, hit);
      store.patch({
        session,
        hoverFace: ["select", "pushpull", "offset", "move", "rotate", "erase"].includes(session.tool) && !session.face
          ? (hit.pick?.face ?? null)
          : null,
        hoverLineId: hit.lineId,
      });
      invalidate();
    };
    const onDown = (event: PointerEvent) => {
      const tool = sketch().session.tool;
      if (event.button === 0) down = { x: event.clientX, y: event.clientY };
      // Orbita e Sposta vista lasciano il gesto ai controlli della camera.
      if (event.button === 0 && tool !== "orbit" && tool !== "pan") event.stopPropagation();
    };
    const onUp = (event: PointerEvent) => {
      const tool = sketch().session.tool;
      if (event.button !== 0 || !down) return;
      const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
      down = null;
      if (tool === "orbit" || tool === "pan" || moved > 5) return;
      event.stopPropagation();
      const hit = hitFor(event);
      const { project, floorId } = model();
      if (!hit || !project) return;
      lastHit = hit;
      apply(click(project, floorId, sketch().session, hit, newId, { copy: event.ctrlKey }));
    };
    const onDouble = (event: MouseEvent) => {
      event.stopPropagation();
      const { project, floorId } = model();
      const store = sketch();
      if (!project) return;
      if (store.session.tool === "line") {
        apply(finishLine(project, floorId, store.session, newId));
        return;
      }
      const hit = hitFor(event);
      if (hit) apply(repeatPushPull(project, store.session, hit));
    };
    // Qualunque clic, anche col mouse che orbita, non deve selezionare muri e apparecchi.
    const swallow = (event: Event) => event.stopPropagation();

    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.matches("input,textarea,select") || target.isContentEditable)
      )
        return;
      const store = sketch();
      const { project, floorId } = model();
      if (!project) return;
      const s = store.session;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const inProgress = s.pts.length > 0 || !!s.face;
      const handled = () => {
        event.preventDefault();
        event.stopPropagation();
        invalidate();
      };
      if ((event.ctrlKey || event.metaKey) && key === "z" && inProgress) {
        store.setTool(s.tool);
        return handled();
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (key === "Escape") {
        if (inProgress || s.typed) store.patch({ session: newSession(s.tool, s), message: null });
        else if (s.selectedId) store.patch({ session: { ...s, selectedId: null } });
        else store.setTool("select");
        return handled();
      }
      if (key === "Enter") {
        if (s.tool === "line" && !s.typed) apply(finishLine(project, floorId, s, newId));
        else if (lastHit) apply(click(project, floorId, s, lastHit, newId));
        return handled();
      }
      if (key === "Backspace" && s.typed) {
        store.patch({ session: { ...s, typed: s.typed.slice(0, -1) } });
        return handled();
      }
      if (key === "Delete" || key === "Backspace") {
        const out = deleteSelected(project, s);
        if (out.project) apply(out);
        return handled();
      }
      const lock = { ArrowRight: "x", ArrowLeft: "y", ArrowUp: "z" } as const;
      if (key in lock) {
        const wanted = lock[key as keyof typeof lock];
        store.patch({ session: { ...s, lock: s.lock === wanted ? null : wanted } });
        return handled();
      }
      // Cifre e unità (cm, mm) vanno alla casella delle misure.
      if (/^[0-9.,;]$/.test(key) || (s.typed && /^[xmc]$/.test(key))) {
        if (inProgress || ["rect", "circle", "line", "move", "rotate", "pushpull", "offset"].includes(s.tool)) {
          store.patch({ session: { ...s, typed: s.typed + key } });
          return handled();
        }
      }
      const tool = SHORTCUTS[key];
      if (tool) {
        store.setTool(tool);
        return handled();
      }
    };

    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown, true);
    el.addEventListener("pointerup", onUp, true);
    el.addEventListener("click", swallow, true);
    el.addEventListener("dblclick", onDouble, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown, true);
      el.removeEventListener("pointerup", onUp, true);
      el.removeEventListener("click", swallow, true);
      el.removeEventListener("dblclick", onDouble, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [camera, gl, invalidate]);
  return null;
}

/** Volumi e linee del modello libero; con gli strumenti attivi mostra anche l'anteprima del gesto. */
export function SketchScene({ readOnly = false }: { readOnly?: boolean }) {
  const project = useProjectStore((s) => s.project);
  const floorId = useProjectStore((s) => s.activeFloorId);
  const active = useSketchStore((s) => s.active) && !readOnly;
  const session: Session = useSketchStore((s) => s.session);
  const hoverFace = useSketchStore((s) => s.hoverFace);
  const hoverLineId = useSketchStore((s) => s.hoverLineId);
  const inference = useSketchStore((s) => s.inference);
  const shown = useMemo(() => {
    if (!project) return null;
    const gesture = active && (session.pts.length > 0 || session.face);
    return gesture ? candidate(project, floorId, session, newId).project : project;
  }, [project, floorId, active, session]);
  if (!project || !shown) return null;
  const solids = (shown.solids ?? []).filter((s) => s.floorId === floorId);
  const last = session.pts.at(-1);
  const axis = session.lock && last && session.cursor;
  const axisPoints: [number, number, number][] | null = axis
    ? session.lock === "z"
      ? [to3(last), to3({ ...last, z: session.cursor!.z })]
      : [to3(last), to3(session.lock === "x" ? { ...last, x: session.cursor!.x } : { ...last, y: session.cursor!.y })]
    : null;
  return (
    <>
      <group name="Modello libero">
        {solids.map((solid) => (
          <SolidMesh key={solid.id} solid={solid} selected={active && session.selectedId === solid.id} />
        ))}
      </group>
      <FreeLines project={shown} floorId={floorId} highlight={active ? hoverLineId : null} />
      {active && hoverFace && (
        <FaceHighlight face={hoverFace} color={session.tool === "erase" ? "#d63031" : "#2d6cdf"} />
      )}
      {active && session.face && <FaceHighlight face={session.face} color="#2d6cdf" />}
      {active && axisPoints && (
        <Line
          points={axisPoints}
          color={session.lock === "x" ? "#d63031" : session.lock === "y" ? "#27ae60" : "#2d6cdf"}
          lineWidth={2}
          dashed
          dashSize={0.1}
          gapSize={0.06}
        />
      )}
      {active && inference && (
        <points position={to3(inference.point)} renderOrder={10}>
          <bufferGeometry>
            <bufferAttribute attach="attributes-position" args={[new Float32Array([0, 0, 0]), 3]} />
          </bufferGeometry>
          <pointsMaterial
            color={inferenceColor[inference.kind] ?? "#000"}
            size={11}
            sizeAttenuation={false}
            depthTest={false}
          />
        </points>
      )}
      {active && <SketchController />}
    </>
  );
}
