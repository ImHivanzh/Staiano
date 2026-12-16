"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { Duct, Project } from "@/schemas/project";
import {
  createDuctFromEndpoints,
  type RoutePoint,
} from "@/domain/ducted/routes";
import { FlexibleDuct } from "./FlexibleDuct";
import {
  COLLIDING_DUCT_COLOR,
  ductColor,
  ductUse,
  renderDuctColor,
} from "./duct-colors";
import { useProjectStore } from "@/stores/project-store";
import { flexibleDuctCurve } from "@/domain/ducted/flexible-curve";
import {
  ductPathsForRoom,
  ductScenePaths,
  findDuctCollisions,
  findDuctSqueezes,
} from "@/domain/ducted/collisions";
import { XRAY_TAG } from "./xray";
import { NO_PATH_SHADOW } from "@/services/render3d/path-scene";
import { flowPhase } from "./duct-flow";

export function FlowParticles({
  points,
  animated,
  color,
  diameterMm,
  flexibleProductId,
  count = 6,
  radiusM = 0.024,
  speedMps,
  reverse = false,
}: {
  points: RoutePoint[];
  animated: boolean;
  color: string;
  diameterMm?: number;
  flexibleProductId?: string;
  /** Numero di particelle; più fitte su tubi lunghi per far leggere il verso. */
  count?: number;
  radiusM?: number;
  /** Velocità costante in m/s; senza, una corsa completa ogni ~8 s. */
  speedMps?: number;
  /** Percorso macchina→bocchetta: in ripresa il flusso lo percorre al contrario. */
  reverse?: boolean;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const curve = useMemo(() => {
    if (diameterMm)
      return (
        flexibleDuctCurve(points, diameterMm, flexibleProductId)?.curve ??
        new THREE.CurvePath<THREE.Vector3>()
      );
    const curve = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 1; i < points.length; i++) {
      const start = points[i - 1],
        end = points[i];
      if (
        Math.hypot(
          start.x - end.x,
          start.y - end.y,
          start.elevationM - end.elevationM,
        ) < 1e-6
      )
        continue;
      curve.add(
        new THREE.LineCurve3(
          new THREE.Vector3(start.x, start.elevationM, start.y),
          new THREE.Vector3(end.x, end.elevationM, end.y),
        ),
      );
    }
    return curve;
  }, [points, diameterMm, flexibleProductId]);
  const transform = useMemo(() => new THREE.Object3D(), []);
  useFrame(({ clock, invalidate }) => {
    if (!animated || !ref.current) return;
    const length = curve.getLength();
    // Percorso vuoto o con un punto non valido: niente particelle, non un crash.
    if (!Number.isFinite(length) || length < 0.001) return;
    const rate = speedMps ? speedMps / length : 0.12;
    for (let i = 0; i < count; i++) {
      const p = curve.getPointAt(
        flowPhase(clock.elapsedTime, rate, i, count, reverse),
      );
      if (!p || !Number.isFinite(p.x)) continue;
      transform.position.copy(p);
      transform.updateMatrix();
      ref.current.setMatrixAt(i, transform.matrix);
    }
    ref.current.instanceMatrix.needsUpdate = true;
    invalidate();
  });
  return animated ? (
    <instancedMesh
      ref={ref}
      key={count}
      userData={{ componentColorDisabled: true }}
      args={[undefined, undefined, count]}
      frustumCulled={false}
    >
      <sphereGeometry args={[radiusM, 10, 8]} />
      <meshBasicMaterial color={color} />
    </instancedMesh>
  ) : null;
}

function DuctSegment({
  start,
  end,
  duct,
  color,
  simplified = false,
  realistic = false,
}: {
  start: RoutePoint;
  end: RoutePoint;
  duct: Pick<Duct, "shape" | "diameterMm" | "widthMm" | "heightMm">;
  color: string;
  simplified?: boolean;
  realistic?: boolean;
}) {
  const vector = new THREE.Vector3(
    end.x - start.x,
    end.elevationM - start.elevationM,
    end.y - start.y,
  );
  const length = vector.length();
  if (length < 1e-6) return null;
  const rotation = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    vector.normalize(),
  );
  return (
    <mesh
      position={[
        (start.x + end.x) / 2,
        (start.elevationM + end.elevationM) / 2,
        (start.y + end.y) / 2,
      ]}
      quaternion={rotation}
    >
      {duct.shape === "circle" ? (
        <cylinderGeometry
          args={[
            (duct.diameterMm ?? 0) / 2000,
            (duct.diameterMm ?? 0) / 2000,
            length,
            simplified ? 10 : 18,
            1,
            true,
          ]}
        />
      ) : (
        <boxGeometry
          args={[
            (duct.widthMm ?? 0) / 1000,
            length,
            (duct.heightMm ?? 0) / 1000,
          ]}
        />
      )}
      <meshStandardMaterial
        color={color}
        transparent={!realistic}
        opacity={realistic ? 1 : 0.38}
        metalness={realistic ? 0.55 : 0.45}
        roughness={realistic ? 0.42 : 0.3}
        side={THREE.DoubleSide}
        depthWrite={realistic}
      />
    </mesh>
  );
}

export function DuctMeshes({
  project,
  activeFloorId,
  roomId,
  animated = false,
  flowMode = "cool",
  onAddWaypoint,
  editable = true,
  simplified = false,
  realistic = false,
}: {
  project: Project;
  activeFloorId: string;
  /** Solo i canali che servono questo ambiente (render di dettaglio). */
  roomId?: string;
  animated?: boolean;
  flowMode?: "cool" | "heat";
  editable?: boolean;
  /** Doppio clic sul tubo: inserisce una curva nel punto indicato. */
  onAddWaypoint?: (ductId: string, point: RoutePoint) => void;
  /** Export SketchUp: mesh dei canali grossolana. */
  simplified?: boolean;
  /** Render F4/dossier: materiali fotografici, niente evidenziazioni di modifica. */
  realistic?: boolean;
}) {
  const { gl } = useThree();
  const selectedId = useProjectStore((state) => state.selection[0]?.id);
  // Ricalcolo percorsi in corso: i tubi diventano segnaposto.
  const loading = useProjectStore((state) => Boolean(state.busy?.immediate));
  // I percorsi automatici costano ~1 s a tubo: finché lo skeleton è acceso
  // restano le polilinee precedenti, e la scena resta orbitabile.
  const holdPaths = loading;
  const pathsCache = useRef<ReturnType<typeof ductScenePaths>>([]);
  const paths = useMemo(() => {
    // eslint-disable-next-line react-hooks/refs -- cache delle polilinee congelate durante il ricalcolo
    if (holdPaths) return pathsCache.current;
    const next = ductScenePaths(project, activeFloorId);
    // eslint-disable-next-line react-hooks/refs -- idem
    pathsCache.current = next;
    return next;
  }, [project, activeFloorId, holdPaths]);
  const visiblePaths = useMemo(
    () => ductPathsForRoom(paths, project, roomId),
    [paths, project, roomId],
  );
  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const collisions = useMemo(
    () => (holdPaths ? new Map() : findDuctCollisions(project, visiblePaths)),
    [project, visiblePaths, holdPaths],
  );
  const squeezes = useMemo(
    () => (holdPaths ? new Map() : findDuctSqueezes(project, visiblePaths)),
    [project, visiblePaths, holdPaths],
  );
  const connections = visiblePaths.filter((path) => !path.duct);
  const ducts = visiblePaths.flatMap((path) =>
    path.duct ? [{ duct: path.duct, points: path.points }] : [],
  );
  const systems = project.hvacSystems.filter((s) => s.type === "ducted");
  // Nomi gruppo per l'export SketchUp: un gruppo per tubo, contatore per uso
  // condiviso tra connessioni (flessibili in attesa) e canali salvati.
  const groupNames = useMemo(() => {
    const names = new Map<string, string>();
    const counters = new Map<string, number>();
    const next = (key: string) => {
      const n = (counters.get(key) ?? 0) + 1;
      counters.set(key, n);
      return n;
    };
    const useToken = (item: Parameters<typeof ductUse>[1]) =>
      ductUse(project, item) === "return" ? "ripresa" : "mandata";
    for (const c of connections) {
      const use = useToken({ terminalId: c.terminalId });
      names.set(
        `conn:${c.id}`,
        `Flessibile_${use}_${c.diameterMm}_${next(`Flessibile_${use}`)}`,
      );
    }
    for (const { duct } of ducts) {
      const use = useToken(duct);
      names.set(
        `duct:${duct.id}`,
        duct.kind === "flexible"
          ? `Flessibile_${use}_${duct.diameterMm ?? 160}_${next(`Flessibile_${use}`)}`
          : `Canal_${use}_${next(`Canal_${use}`)}`,
      );
    }
    return names;
  }, [connections, ducts, project]);
  useEffect(() => {
    gl.domElement.setAttribute(
      "data-air-connections",
      String(connections.length),
    );
    gl.domElement.setAttribute("data-duct-count", String(ducts.length));
    gl.domElement.setAttribute(
      "data-duct-collision-count",
      String(collisions.size),
    );
    return () => {
      gl.domElement.removeAttribute("data-air-connections");
      gl.domElement.removeAttribute("data-duct-count");
      gl.domElement.removeAttribute("data-duct-collision-count");
    };
  }, [gl, connections.length, ducts.length, collisions.size]);
  return (
    <group userData={{ [XRAY_TAG]: "system", [NO_PATH_SHADOW]: true }}>
      {connections.map(
        ({ id, terminalId, portIndex, diameterMm, points, fallbackPoint }) => (
          <group
            key={id}
            name={groupNames.get(`conn:${id}`)}
            userData={{ sketchupGroup: true }}
            onClick={(event) => {
              if (!editable) return;
              event.stopPropagation();
              const terminal = project.airTerminals.find(
                (t) => t.id === terminalId,
              );
              if (!terminal?.systemId) return;
              let ductId: string | undefined;
              useProjectStore.getState().commit((current) => {
                const result = createDuctFromEndpoints(
                  current,
                  terminal.id,
                  terminal.systemId!,
                );
                ductId = result.ductIds[portIndex ?? 0];
                return result.project;
              });
              if (ductId && !useProjectStore.getState().error)
                useProjectStore
                  .getState()
                  .select({ kind: "device", id: ductId });
            }}
          >
            <FlexibleDuct
              points={points}
              diameterMm={diameterMm}
              color={
                realistic
                  ? renderDuctColor(project, { terminalId })
                  : ductColor(
                      project,
                      { terminalId },
                      {
                        collisions: editable && collisions.has(id),
                        selected: false,
                        flexible: true,
                        loading,
                      },
                    )
              }
              collision={collisions.get(id)}
              squeezes={squeezes.get(id)}
              warnings={editable && !realistic}
              fallbackPoint={fallbackPoint}
              simplified={simplified}
              realistic={realistic}
            />
            <FlowParticles
              points={points}
              diameterMm={diameterMm}
              animated={animated && !reducedMotion}
              color={flowMode === "heat" ? "#ffe1b6" : "#d5faff"}
            />
          </group>
        ),
      )}
      {ducts.map(({ duct, points }) => {
        const terminal = project.airTerminals.find(
          (t) => t.id === duct.terminalId,
        );
        // Il percorso salvato va sempre macchina→bocchetta: la ripresa lo
        // percorre all'indietro, così l'aria entra nella griglia.
        const returned = ductUse(project, duct) === "return";
        const color = realistic
          ? duct.kind === "flexible"
            ? renderDuctColor(project, duct)
            : "#c3c8c9"
          : ductColor(project, duct, {
              collisions: editable && collisions.has(duct.id),
              selected: selectedId === duct.id,
              flexible: duct.kind === "flexible",
              loading,
            });
        return (
          <group
            key={duct.id}
            name={groupNames.get(`duct:${duct.id}`)}
            userData={{
              sketchupGroup: true,
              sketchupId: duct.id,
              // I colori di ricalcolo, collisione e selezione hanno priorità
              // sull'aspetto personalizzato nella vista tecnica.
              componentColorDisabled:
                !realistic && (loading || (editable && collisions.has(duct.id)) || selectedId === duct.id),
            }}
            onClick={(e) => {
              if (!editable) return;
              e.stopPropagation();
              useProjectStore
                .getState()
                .select({ kind: "device", id: duct.id });
            }}
            onDoubleClick={(e) => {
              if (!editable) return;
              e.stopPropagation();
              useProjectStore
                .getState()
                .select({ kind: "device", id: duct.id });
              onAddWaypoint?.(duct.id, {
                x: e.point.x,
                y: e.point.z,
                elevationM: e.point.y,
              });
            }}
          >
            {duct.kind === "flexible" ? (
              <FlexibleDuct
                points={points}
                diameterMm={duct.diameterMm ?? 160}
                flexibleProductId={duct.flexibleProductId}
                color={color}
                collision={collisions.get(duct.id)}
                squeezes={squeezes.get(duct.id)}
                warnings={editable && !realistic}
                simplified={simplified}
                realistic={realistic}
                fallbackPoint={
                  terminal
                    ? {
                        ...terminal.position,
                        elevationM: terminal.elevationM ?? 2,
                      }
                    : undefined
                }
              />
            ) : (
              points
                .slice(1)
                .map((end, i) => (
                  <DuctSegment
                    key={i}
                    start={points[i]}
                    end={end}
                    duct={duct}
                    color={color}
                    simplified={simplified}
                    realistic={realistic}
                  />
                ))
            )}
            {!realistic && duct.kind !== "flexible" && points.length > 1 && (
              <Line
                points={points.map(
                  (p) => [p.x, p.elevationM, p.y] as [number, number, number],
                )}
                color={color}
                lineWidth={1.5}
                transparent
                opacity={0.8}
              />
            )}
            <FlowParticles
              points={points}
              diameterMm={
                duct.kind === "flexible" ? (duct.diameterMm ?? 160) : undefined
              }
              flexibleProductId={duct.flexibleProductId}
              animated={animated && !reducedMotion}
              reverse={returned}
              color={flowMode === "heat" ? "#ffe1b6" : "#d5faff"}
            />
          </group>
        );
      })}
    </group>
  );
}
