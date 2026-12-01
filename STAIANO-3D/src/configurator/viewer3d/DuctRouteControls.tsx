"use client";
import { useEffect, useRef } from "react";
import { TransformControls } from "@react-three/drei";
import * as THREE from "three";
import type { Project } from "@/schemas/project";
import { useProjectStore } from "@/stores/project-store";
import { moveDuctWaypoint } from "@/domain/ducted/routes";
import { flexibleDuctInsulationMm } from "@/domain/catalogs/flexible-ducts";
import { alignTranslateArrows } from "./translate-arrows";

export function DuctRouteControls({
  project,
  id,
  index,
  onSelect,
  onPreview,
}: {
  project: Project;
  id: string;
  index: number | null;
  onSelect: (index: number | null) => void;
  onPreview: (p: Project | null) => void;
}) {
  const duct = project.ducts?.find((d) => d.id === id);
  const proxy = useRef(new THREE.Group());
  const dragging = useRef(false);
  const commit = useProjectStore((state) => state.commit),
    setError = useProjectStore((state) => state.setError);
  const point =
    duct && index !== null && index >= 0 && index < duct.waypoints.length
      ? duct.waypoints[index]
      : undefined;
  useEffect(() => {
    if (point) proxy.current.position.set(point.x, point.elevationM, point.y);
  }, [point]);
  useEffect(() => () => onPreview(null), [onPreview]);
  if (!duct || duct.locked) return null;
  // Maniglia più larga del tubo: se resta dentro la guaina il raggio di click
  // colpisce sempre il flessibile e il punto non si riesce a selezionare.
  const handleRadius =
    Math.max(
      0.06,
      (duct.diameterMm ?? 160) / 2000 +
        flexibleDuctInsulationMm(duct.flexibleProductId) / 1000,
    ) + 0.025;
  const apply = (p: Project): Project =>
    index === null
      ? p
      : moveDuctWaypoint(p, id, index, {
          x: proxy.current.position.x,
          y: proxy.current.position.z,
          elevationM: proxy.current.position.y,
        });
  return (
    <group>
      {duct.waypoints.map((p, i) => (
        <group key={i} position={[p.x, p.elevationM, p.y]}>
          <mesh
            onClick={(e) => {
              e.stopPropagation();
              onSelect(i);
            }}
          >
            <sphereGeometry args={[i === index ? 0.075 : 0.055, 16, 12]} />
            <meshBasicMaterial
              color={i === index ? "#f9ad45" : "#1288a3"}
              depthTest={false}
            />
          </mesh>
          {/* Zona di click più larga del tubo: la sfera del punto deve
              precedere la guaina nel raggio, altrimenti seleziona il tubo. */}
          <mesh
            onClick={(e) => {
              e.stopPropagation();
              onSelect(i);
            }}
          >
            <sphereGeometry args={[handleRadius, 16, 12]} />
            <meshBasicMaterial
              transparent
              opacity={0}
              depthWrite={false}
              colorWrite={false}
            />
          </mesh>
        </group>
      ))}
      {point && (
        <>
          <group ref={proxy} />
          <TransformControls
            ref={alignTranslateArrows}
            object={proxy}
            mode="translate"
            space="world"
            size={0.7}
            onMouseDown={() => {
              dragging.current = true;
              onPreview(project);
            }}
            onObjectChange={() => {
              if (dragging.current) onPreview(apply(project));
            }}
            onMouseUp={() => {
              if (!dragging.current) return;
              dragging.current = false;
              if (proxy.current.position.y < 0 || proxy.current.position.y > 30)
                setError("Quota del punto compresa tra 0 e 30 m.");
              else commit(apply);
              onPreview(null);
            }}
          />
        </>
      )}
    </group>
  );
}
