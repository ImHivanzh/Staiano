"use client";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Point, Room } from "@/schemas/project";
import {
  roomLabelPoint,
  roomLabelPointAvoiding,
  type LabelObstacle,
} from "@/domain/geometry/room-label";
import { pointInPolygon } from "@/domain/geometry/primitives";

/** Quota di proiezione: metà altezza stanza, clampata fra 0,6 e 1,2 m dal pavimento (piano attivo a y=0). */
export function roomLabelElevationM(heightM?: number | null): number {
  const h =
    heightM != null && Number.isFinite(heightM) && heightM > 0 ? heightM : 2.7;
  return Math.min(1.2, Math.max(0.6, 0.45 * h));
}

/**
 * Come `roomLabelPointAvoiding`, ma se la griglia non trova candidati
 * (e la funzione ripiega sulla base, ancora sul device) ritenta con
 * impronta dimezzata, fino a ~0,15 m per semiasse. La verifica usa la
 * stessa semantica del dominio: il punto colpisce un ostacolo se
 * |dx| < halfWidth + radius e |dy| < halfHeight + radius.
 */
export function roomLabelPointAvoidingWithRetry(
  polygon: Point[],
  obstacles: readonly LabelObstacle[],
): Point {
  let halfWidth = 0.65,
    halfHeight = 0.4;
  for (;;) {
    const point = roomLabelPointAvoiding(polygon, obstacles, halfWidth, halfHeight);
    const hits = obstacles.some(
      (o) =>
        Math.abs(o.x - point.x) < halfWidth + o.radius &&
        Math.abs(o.y - point.y) < halfHeight + o.radius,
    );
    if (!hits) return point;
    if (halfWidth <= 0.15 + 1e-9 && halfHeight <= 0.15 + 1e-9) return point;
    halfWidth = Math.max(0.15, halfWidth / 2);
    halfHeight = Math.max(0.15, halfHeight / 2);
  }
}

/** Labels stay in the application React root; the scene only projects coordinates. */
export function RoomLabelProjection({
  rooms,
  elements,
  obstacles,
}: {
  rooms: readonly Room[];
  elements: RefObject<Map<string, HTMLButtonElement>>;
  /** Ostacoli per stanza (device): l'ancora li evita come in 2D/PDF. */
  obstacles?: ReadonlyMap<string, readonly LabelObstacle[]>;
}) {
  const anchors = useMemo(
    () =>
      rooms.map((room) => {
        const roomObstacles = obstacles?.get(room.id) ?? [];
        return {
          id: room.id,
          point: roomObstacles.length
            ? roomLabelPointAvoidingWithRetry(room.polygon, roomObstacles)
            : roomLabelPoint(room.polygon),
          elevation: roomLabelElevationM(room.heightM),
          polygon: room.polygon,
          obstacles: roomObstacles,
        };
      }),
    [rooms, obstacles],
  );
  // Tier-2: una pill fuori dal proprio poligono non deve finire su un device
  // di una stanza adiacente, quindi serve l'elenco piatto di tutti gli ostacoli.
  const allObstacles = useMemo(
    () => (obstacles ? [...obstacles.values()].flat() : []),
    [obstacles],
  );
  const projection = useRef({
    previous: new THREE.Matrix4(),
    current: new THREE.Matrix4(),
    point: new THREE.Vector3(),
    width: 0,
    height: 0,
    valid: false,
  });
  // React can remount labels without moving the camera.
  useLayoutEffect(() => {
    projection.current.valid = false;
  });
  useFrame(({ camera, size }) => {
    const state = projection.current;
    state.current.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    if (
      state.valid &&
      state.width === size.width &&
      state.height === size.height &&
      state.previous.equals(state.current)
    )
      return;
    state.previous.copy(state.current);
    state.width = size.width;
    state.height = size.height;
    state.valid = true;
    const projected = state.point;
    const placed: LabelBox[] = [];
    const items: {
      label: HTMLButtonElement;
      x: number;
      y: number;
      z: number;
      halfW: number;
      halfH: number;
      inView: boolean;
      pinned: boolean;
      polygon: Point[] | null;
      obstacles: readonly LabelObstacle[];
      elevation: number;
    }[] = [];
    for (const room of anchors) {
      const label = elements.current.get(room.id);
      if (!label) continue;
      projected
        .set(room.point.x, room.elevation, room.point.y)
        .project(camera);
      const rawX = ((projected.x + 1) / 2) * size.width,
        rawY = ((1 - projected.y) / 2) * size.height,
        // Misure lette prima di scrivere gli stili: un solo calcolo di layout.
        halfW = (label.offsetWidth || 0) / 2,
        halfH = (label.offsetHeight || 0) / 2,
        pinned = label.getAttribute?.("aria-pressed") === "true";
      // Centro clampato nel canvas (box più largo del canvas: resta il centro
      // grezzo e la visibilità si giudica sul centro) — mai nascosta al bordo.
      const clampAxis = (v: number, half: number, dim: number) =>
        dim > half * 2 ? Math.min(Math.max(v, half), dim - half) : v;
      const x = clampAxis(rawX, halfW, size.width),
        y = clampAxis(rawY, halfH, size.height),
        centerInCanvas =
          rawX >= 0 && rawX <= size.width && rawY >= 0 && rawY <= size.height,
        boxFits =
          x - halfW >= 0 &&
          x + halfW <= size.width &&
          y - halfH >= 0 &&
          y + halfH <= size.height;
      items.push({
        label,
        x,
        y,
        z: projected.z,
        halfW,
        halfH,
        // Pinned: bypass centro fuori canvas di poco (NDC entro 1,15),
        // la posizione clampata la tiene in vista al bordo.
        inView:
          projected.z >= -1 &&
          projected.z <= 1 &&
          (centerInCanvas
            ? boxFits || size.width <= halfW * 2 || size.height <= halfH * 2
            : pinned &&
              Math.abs(projected.x) <= 1.15 &&
              Math.abs(projected.y) <= 1.15),
        pinned,
        polygon: room.polygon?.length >= 3 ? room.polygon : null,
        obstacles: room.obstacles,
        elevation: room.elevation,
      });
    }
    // Proiezione mondo (plan x,y a quota elevation) -> schermo, per i
    // controlli sugli offset verticali (poligono stanza e cerchi device).
    const toScreen = (x: number, y: number, elevation: number) => {
      projected.set(x, elevation, y).project(camera);
      return {
        x: ((projected.x + 1) / 2) * size.width,
        y: ((1 - projected.y) / 2) * size.height,
      };
    };
    // Più vicine alla camera e selezionata per prime: le altre cedono il posto.
    items.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.z - b.z);
    for (const item of items) {
      let y = item.y;
      let clear = false;
      if (item.inView && item.pinned) {
        clear = true;
      } else if (item.inView) {
        // Prima la posizione naturale, poi piccoli spostamenti verticali
        // (passo = altezza pill + 4 px, fino a 3 tentativi su/giù).
        // Tier-1: gli offset (dy != 0) restano dentro la propria stanza
        // proiettata e fuori dai cerchi dei device proiettati; la posizione
        // naturale (dy = 0) è accettata com'è, per non nascondere label
        // esistenti. Tier-2 (solo se nessun Tier-1): stesso ordine, ma il
        // controllo poligono cade — fuori device, in canvas e senza overlap
        // bastano: un'etichetta spostata appena fuori dal bordo si legge,
        // nascosta no. Il controllo device resta duro in entrambi i tier,
        // ma in Tier-2 vale su TUTTI i device (anche di stanze adiacenti).
        const step = item.halfH * 2 + 4;
        const polygonScreen = item.polygon
          ? item.polygon.map((p) => toScreen(p.x, p.y, item.elevation))
          : null;
        const toObstacleScreen = (list: readonly LabelObstacle[]) =>
          list.map((o) => {
            const center = toScreen(o.x, o.y, item.elevation);
            const edge = toScreen(o.x + o.radius, o.y, item.elevation);
            return {
              ...center,
              r: Math.hypot(edge.x - center.x, edge.y - center.y),
            };
          });
        const obstacleScreen = toObstacleScreen(item.obstacles);
        const allObstacleScreen = toObstacleScreen(allObstacles);
        let tier2Y: number | null = null;
        for (const dy of [0, step, -step, step * 2, -step * 2, step * 3, -step * 3]) {
          const candidate = clampAxisY(item.y + dy, item.halfH, size.height);
          const box = {
            x: item.x,
            y: candidate,
            halfW: item.halfW,
            halfH: item.halfH,
          };
          const fitsCanvas =
            size.height <= item.halfH * 2 ||
            (candidate - item.halfH >= 0 &&
              candidate + item.halfH <= size.height);
          const insideRoom =
            dy === 0 ||
            !polygonScreen ||
            pointInPolygon({ x: item.x, y: candidate }, polygonScreen);
          const offDevices =
            dy === 0 ||
            !obstacleScreen.some(
              (o) => Math.hypot(item.x - o.x, candidate - o.y) < o.r,
            );
          const offAllDevices =
            dy === 0 ||
            !allObstacleScreen.some(
              (o) => Math.hypot(item.x - o.x, candidate - o.y) < o.r,
            );
          const noOverlap = !placed.some((other) =>
            labelsOverlap(box, other),
          );
          if (fitsCanvas && insideRoom && offDevices && noOverlap) {
            y = candidate;
            clear = true;
            break;
          }
          if (
            tier2Y === null &&
            fitsCanvas &&
            offAllDevices &&
            noOverlap
          )
            tier2Y = candidate;
        }
        if (!clear && tier2Y !== null) {
          y = tier2Y;
          clear = true;
        }
      }
      if (clear)
        placed.push({ x: item.x, y, halfW: item.halfW, halfH: item.halfH });
      item.label.style.transform = `translate(${item.x}px,${y}px) translate(-50%,-50%)`;
      item.label.style.visibility = clear ? "visible" : "hidden";
    }
  });
  return null;
}

/** Centro clampato nel canvas su un asse (stessa regola del posizionamento base). */
function clampAxisY(v: number, half: number, dim: number) {
  return dim > half * 2 ? Math.min(Math.max(v, half), dim - half) : v;
}

interface LabelBox {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
}

/** Due etichette si sovrappongono se i riquadri (con 4 px di margine) si toccano. */
export function labelsOverlap(a: LabelBox, b: LabelBox, margin = 4) {
  return (
    Math.abs(a.x - b.x) < a.halfW + b.halfW + margin &&
    Math.abs(a.y - b.y) < a.halfH + b.halfH + margin
  );
}
