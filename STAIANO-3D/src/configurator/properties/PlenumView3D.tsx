"use client";
import { Canvas } from "@react-three/fiber";
import { Edges, OrbitControls } from "@react-three/drei";
import type { PlenumLayout } from "@/domain/ducted/plenum-editor";

const M = 0.001;
const COLLAR_MM = 120;

type Port = PlenumLayout["ports"][number];

/** Posizione e orientamento del collare sul corpo: asse x larghezza, y altezza, z profondità (davanti = +z). */
function portPose(port: Port, l: PlenumLayout) {
  const { widthMm: w, heightMm: h, depthMm: d } = l;
  const [a, b] =
    port.face === "left" || port.face === "right"
      ? [d, h]
      : port.face === "top" || port.face === "bottom"
        ? [w, d]
        : [w, h];
  const ua = port.u * a;
  const vb = port.v * b;
  const half = COLLAR_MM / 2;
  switch (port.face) {
    case "front":
      return { p: [ua, vb, d / 2 + half], r: [Math.PI / 2, 0, 0] };
    case "rear":
      return { p: [-ua, vb, -d / 2 - half], r: [Math.PI / 2, 0, 0] };
    case "left":
      return { p: [-w / 2 - half, vb, ua], r: [0, 0, Math.PI / 2] };
    case "right":
      return { p: [w / 2 + half, vb, ua], r: [0, 0, Math.PI / 2] };
    case "top":
      return { p: [ua, h / 2 + half, -vb], r: [0, 0, 0] };
    default:
      return { p: [ua, -h / 2 - half, -vb], r: [0, 0, 0] };
  }
}

export function PlenumView3D({
  layout,
  issues,
  selected,
  onSelect,
}: {
  layout: PlenumLayout;
  issues: Set<number>;
  selected: number;
  onSelect: (index: number) => void;
}) {
  const { widthMm: w, heightMm: h, depthMm: d } = layout;
  const neck = Math.max(0, layout.totalDepthMm - d);
  const reach = Math.max(w, h, layout.totalDepthMm) * M;
  return (
    <Canvas
      data-testid="plenum-3d"
      camera={{
        position: [reach * 1.2, reach * 0.9, reach * 1.4],
        fov: 40,
        near: 0.01,
        far: 100,
      }}
    >
      <ambientLight intensity={0.8} />
      <directionalLight position={[3, 5, 4]} intensity={1.4} />
      <group>
        <mesh>
          <boxGeometry args={[w * M, h * M, d * M]} />
          <meshStandardMaterial color="#9db4d8" transparent opacity={0.55} />
          <Edges color="#2f4a7a" />
        </mesh>
        {neck > 0 && (
          // Raccordo alla macchina: dietro il corpo, un po' più piccolo.
          <mesh position={[0, 0, -(d / 2 + neck / 2) * M]}>
            <boxGeometry args={[w * 0.8 * M, h * 0.8 * M, neck * M]} />
            <meshStandardMaterial color="#b8bcc4" transparent opacity={0.5} />
            <Edges color="#6b7280" />
          </mesh>
        )}
        {layout.ports.map((port) => {
          const pose = portPose(port, layout);
          const color = issues.has(port.index)
            ? "#c0392b"
            : selected === port.index
              ? "#1f3fa8"
              : "#4f6fc4";
          return (
            <mesh
              key={port.index}
              position={pose.p.map((v) => v * M) as [number, number, number]}
              rotation={pose.r as [number, number, number]}
              onClick={(event) => {
                event.stopPropagation();
                onSelect(port.index);
              }}
            >
              <cylinderGeometry
                args={[
                  (port.diameterMm / 2) * M,
                  (port.diameterMm / 2) * M,
                  COLLAR_MM * M,
                  32,
                ]}
              />
              <meshStandardMaterial color={color} />
            </mesh>
          );
        })}
      </group>
      <OrbitControls makeDefault enablePan={false} />
    </Canvas>
  );
}
