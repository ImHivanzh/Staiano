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
      items.push({
        label,
        x: ((projected.x + 1) / 2) * size.width,
        y: ((1 - projected.y) / 2) * size.height,
        z: projected.z,
        // Misure lette prima di scrivere gli stili: un solo calcolo di layout.
        halfW: (label.offsetWidth || 0) / 2,
        halfH: (label.offsetHeight || 0) / 2,
        inView:
          projected.z >= -1 &&
          projected.z <= 1 &&
          Math.abs(projected.x) <= 1 &&
          Math.abs(projected.y) <= 1,
        pinned: label.getAttribute?.("aria-pressed") === "true",
      });
    }
    // Più vicine alla camera e selezionata per prime: le altre cedono il posto.
    items.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.z - b.z);
    for (const item of items) {
      const box = { x: item.x, y: item.y, halfW: item.halfW, halfH: item.halfH };
      const clear = item.inView && !placed.some((other) => labelsOverlap(box, other));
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
