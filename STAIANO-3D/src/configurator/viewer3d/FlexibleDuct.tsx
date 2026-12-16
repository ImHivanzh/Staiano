"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";
import type { RoutePoint } from "@/domain/ducted/routes";
import { flexibleDuctCurve } from "@/domain/ducted/flexible-curve";
import type { DuctCollision, DuctSqueeze } from "@/domain/ducted/collisions";
import { flexibleDuctInsulationMm } from "@/domain/catalogs/flexible-ducts";
import {
  coverCollarEnds,
  flexibleDuctGeometry,
  flexibleFoilTexture,
} from "./flexible-duct-geometry";
import { XRAY_TAG } from "./xray";
import { stackCollisionLabels } from "./collision-label-layout";

const foilHeight = flexibleFoilTexture();

// Registro delle etichette di collisione per contenitore canvas: serve a
// impilarle senza sovrapposizioni quando più flessibili collidono vicini.
const collisionLabelRegistry = new WeakMap<
  HTMLElement,
  Map<object, { el: HTMLElement; rect: { x: number; y: number; width: number; height: number } | null }>
>();

function collisionLabelsOf(parent: HTMLElement) {
  let labels = collisionLabelRegistry.get(parent);
  if (!labels) collisionLabelRegistry.set(parent, (labels = new Map()));
  return labels;
}

export function FlexibleDuct({
  points,
  diameterMm,
  flexibleProductId,
  color,
  fallbackPoint,
  collision,
  squeezes,
  warnings = true,
  simplified = false,
  realistic = false,
}: {
  points: RoutePoint[];
  diameterMm: number;
  flexibleProductId?: string;
  color: string;
  fallbackPoint?: RoutePoint;
  collision?: DuctCollision;
  /** Punti in cui il tubo si ovalizza contro un ostacolo. */
  squeezes?: DuctSqueeze[];
  /** Avvisi di collisione e percorso: solo in modifica, mai in Vista Cliente. */
  warnings?: boolean;
  /** Export SketchUp: mesh grossolana. */
  simplified?: boolean;
  /** Render F4/dossier: alluminio fotografico invece del colore di modifica. */
  realistic?: boolean;
}) {
  // Il contenuto del percorso è la chiave della cache: durante un trascinamento
  // il progetto di anteprima ricrea gli array, ma solo il flessibile spostato
  // deve ricostruire la mesh (una TubeGeometry costa decine di ms).
  const routeKey = points
    .map((point) => `${point.x},${point.y},${point.elevationM}`)
    .join("|");
  const squeezeKey = squeezes
    ?.map((s) => `${s.x.toFixed(3)},${s.y.toFixed(3)},${s.z.toFixed(3)},${s.depth.toFixed(3)}`)
    .join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shape = useMemo(() => {
    // Il tubo copre i collari: si infila sopra, non si ferma alla loro bocca.
    const path = flexibleDuctCurve(
      coverCollarEnds(points),
      diameterMm,
      flexibleProductId,
    );
    if (!path) return null;
    const geometry = flexibleDuctGeometry(
      path.curve,
      diameterMm,
      flexibleDuctInsulationMm(flexibleProductId),
      simplified,
      squeezes,
    );
    const texture = foilHeight.clone();
    texture.repeat.set(geometry.length / .2, Math.PI * 2 * geometry.outerRadius / .2);
    return { ...geometry, texture };
  }, [routeKey, squeezeKey, diameterMm, flexibleProductId, simplified]);
  useEffect(
    () => () => {
      shape?.foil.dispose();
      shape?.liner?.dispose();
      shape?.ends.forEach((end) => end.dispose());
      shape?.texture.dispose();
    },
    [shape],
  );
  const warningPoint = collision?.point ?? points[0] ?? fallbackPoint;
  const { gl } = useThree();
  const warning = useRef<HTMLSpanElement | null>(null);
  const labelToken = useMemo(() => ({}), []);
  const projected = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => {
    if (!warnings || (shape && !collision) || !warningPoint) return;
    // A DOM label needs no nested React root, which cannot unmount during a scene render.
    const element = document.createElement("span");
    element.setAttribute("role", collision ? "alert" : "status");
    element.textContent =
      collision?.message ?? "Percorso non realizzabile: sposta curve o plenum";
    Object.assign(element.style, {
      position: "absolute",
      top: "0",
      left: "0",
      boxSizing: "border-box",
      background: "#fff",
      color: "#a12525",
      fontSize: collision ? "12.5px" : "12px",
      lineHeight: "1.35",
      fontWeight: "600",
      border: "1px solid #a12525",
      borderRadius: "6px",
      boxShadow: "0 4px 14px rgb(0 0 0 / 18%)",
      padding: "6px 8px",
      zIndex: "5",
      whiteSpace: collision ? "normal" : "nowrap",
      overflowWrap: "break-word",
      // % del contenitore (il canvas), non un px congelato al mount: se il
      // contenitore è piccolo o non ancora laid-out la label non resta
      // una colonna stretta per tutta la sessione.
      maxWidth: collision ? "min(360px, calc(100% - 32px))" : "none",
      pointerEvents: "none",
    });
    if (collision) element.setAttribute("data-collision-label", "true");
    const parent = gl.domElement.parentElement;
    parent?.appendChild(element);
    warning.current = element;
    if (collision && parent)
      collisionLabelsOf(parent).set(labelToken, { el: element, rect: null });
    return () => {
      warning.current = null;
      if (parent) collisionLabelsOf(parent).delete(labelToken);
      element.remove();
    };
  }, [gl, shape, warningPoint, collision, warnings, labelToken]);
  useFrame(({ camera, size }) => {
    if (!warning.current || !warningPoint) return;
    projected
      .set(warningPoint.x, warningPoint.elevationM + 0.15, warningPoint.y)
      .project(camera);
    const px = ((projected.x + 1) / 2) * size.width,
      py = ((1 - projected.y) / 2) * size.height;
    // Clamp sui due rami con le misure reali del banner, nel canvas.
    const bannerW = warning.current.offsetWidth,
      bannerH = warning.current.offsetHeight,
      clampX = Math.min(
        Math.max(0, px - bannerW / 2),
        Math.max(0, size.width - bannerW),
      ),
      clampY = Math.min(
        Math.max(0, py - bannerH * 1.3),
        Math.max(0, size.height - bannerH),
      );
    const hidden =
      Math.abs(projected.z) > 1 ||
      Math.abs(projected.x) > 1 ||
      Math.abs(projected.y) > 1;
    warning.current.style.visibility = hidden ? "hidden" : "visible";
    if (!collision) {
      warning.current.style.transform = `translate(${clampX}px,${clampY}px)`;
      return;
    }
    // Collisione: impila le etichette dello stesso canvas per non coprirle
    // a vicenda quando i punti di impatto sono vicini sullo schermo.
    const parent = gl.domElement.parentElement;
    if (!parent) return;
    const labels = collisionLabelsOf(parent);
    const own = labels.get(labelToken);
    if (own) {
      own.el = warning.current;
      own.rect = hidden
        ? null
        : { x: px + 10, y: py + 10, width: bannerW, height: bannerH };
    }
    const entries = [...labels.values()].filter((entry) => entry.rect);
    const placed = stackCollisionLabels(
      entries.map((entry) => entry.rect!),
      size.width,
      size.height,
    );
    entries.forEach((entry, index) => {
      entry.el.style.transform = `translate(${placed[index].x}px,${placed[index].y}px)`;
    });
  });
  return shape ? (
    <group userData={{ [XRAY_TAG]: "system" }}>
    <mesh geometry={shape.foil} castShadow receiveShadow>
      <meshStandardMaterial attach="material-0"
        color={color}
        metalness={realistic ? .88 : flexibleProductId === "ecoclima-etf10" ? .15 : .85}
        roughness={realistic ? .26 : .45}
        bumpMap={shape.texture}
        roughnessMap={shape.texture}
        bumpScale={.004}
        side={THREE.DoubleSide}
      />
      <meshStandardMaterial attach="material-1" color={color} metalness={realistic ? .92 : .9} roughness={realistic ? .2 : .3} side={THREE.DoubleSide} />
    </mesh>
    {shape.liner && <mesh geometry={shape.liner} receiveShadow>
      <meshStandardMaterial attach="material-0" color={realistic ? "#d9d7cf" : color} metalness={realistic ? .35 : .25} roughness={realistic ? .55 : .75} side={THREE.DoubleSide} bumpMap={shape.texture} bumpScale={.0003} />
      <meshStandardMaterial attach="material-1" color={color} metalness={realistic ? .92 : .9} roughness={realistic ? .2 : .3} side={THREE.DoubleSide} />
    </mesh>}
    {shape.ends.map((end, index) => <mesh key={index} geometry={end}>
      {/* Bordo del tubo dello stesso colore della guaina: alla bocca del plenum
          un anello chiaro sembrerebbe lo spazio vuoto del collare. */}
      <meshStandardMaterial color={color} roughness={realistic ? .6 : 1} metalness={realistic ? .55 : .35} side={THREE.DoubleSide} bumpMap={shape.texture} bumpScale={.001} />
    </mesh>)}
    </group>
  ) : points.length > 1 ? (
    <group userData={{ [XRAY_TAG]: "system" }}>
      <Line
        points={points.map((point) => [point.x, point.elevationM, point.y])}
        color="#bd3434"
        lineWidth={2}
        dashed
        dashSize={0.1}
        gapSize={0.05}
      />
      <Line
        points={points.map((point) => [point.x, point.elevationM, point.y])}
        lineWidth={18}
        transparent
        opacity={0}
        depthWrite={false}
      />
    </group>
  ) : null;
}
