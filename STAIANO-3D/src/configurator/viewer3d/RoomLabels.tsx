"use client";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Room } from "@/schemas/project";
import { roomLabelPoint } from "@/domain/geometry/room-label";

/** Labels stay in the application React root; the scene only projects coordinates. */
export function RoomLabelProjection({
  rooms,
  elements,
}: {
  rooms: readonly Room[];
  elements: RefObject<Map<string, HTMLButtonElement>>;
}) {
  const anchors = useMemo(
    () =>
      rooms.map((room) => ({
        id: room.id,
        point: roomLabelPoint(room.polygon),
      })),
    [rooms],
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
    }[] = [];
    for (const room of anchors) {
      const label = elements.current.get(room.id);
      if (!label) continue;
      projected.set(room.point.x, 0.03, room.point.y).project(camera);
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
      });
    }
    // Più vicine alla camera e selezionata per prime: le altre cedono il posto.
    items.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.z - b.z);
    for (const item of items) {
      const box = { x: item.x, y: item.y, halfW: item.halfW, halfH: item.halfH };
      const clear =
        item.inView &&
        (item.pinned ||
          !placed.some((other) => labelsOverlap(box, other)));
      if (clear) placed.push(box);
      item.label.style.transform = `translate(${item.x}px,${item.y}px) translate(-50%,-50%)`;
      item.label.style.visibility = clear ? "visible" : "hidden";
    }
  });
  return null;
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
