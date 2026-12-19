"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Project } from "@/schemas/project";
import type { SceneFrame } from "./scene-layout";
import { solarPosition, type SunSettings } from "./sun";

type Site = NonNullable<Project["siteContext"]>;

function siteOrigin(site: Site, frame: SceneFrame) {
  return (
    site.anchor ?? {
      x: (frame.minX + frame.maxX) / 2,
      z: (frame.minZ + frame.maxZ) / 2,
    }
  );
}

function siteRotation(northDeg: number) {
  const azimuth = (northDeg * Math.PI) / 180;
  const c = Math.cos(azimuth);
  const s = Math.sin(azimuth);
  return ({ east, north }: { east: number; north: number }) => ({
    x: east * c + north * s,
    z: east * s - north * c,
  });
}

export function siteOverviewFrame(site: Site, house: SceneFrame): SceneFrame {
  const frame = { ...house };
  const origin = siteOrigin(site, house);
  const rotate = siteRotation(site.northDeg);
  for (const building of site.buildings?.items ?? []) {
    if (building.hidden) continue;
    frame.height = Math.max(frame.height, building.heightM);
    for (const vertex of building.footprint) {
      const { x, z } = rotate(vertex);
      frame.minX = Math.min(frame.minX, origin.x + x);
      frame.maxX = Math.max(frame.maxX, origin.x + x);
      frame.minZ = Math.min(frame.minZ, origin.z + z);
      frame.maxZ = Math.max(frame.maxZ, origin.z + z);
    }
  }
  return frame;
}

/** Distance to the furthest mapped building that can cast a shadow on the house. */
export function siteShadowDistance(
  site: Site,
  frame: SceneFrame,
  sun: SunSettings,
): number {
  const direction = solarPosition(sun).direction;
  const horizontal = Math.hypot(direction[0], direction[2]);
  if (horizontal < 1e-6) return 0;
  const centerX = (frame.minX + frame.maxX) / 2;
  const centerZ = (frame.minZ + frame.maxZ) / 2;
  const anchor = siteOrigin(site, frame);
  const rotate = siteRotation(site.northDeg);
  const project = (x: number, y: number, z: number) => {
    const dx = x - centerX,
      dz = z - centerZ;
    return {
      side: (dx * direction[2] - dz * direction[0]) / horizontal,
      vertical:
        y * horizontal -
        ((dx * direction[0] + dz * direction[2]) * direction[1]) / horizontal,
      depth: dx * direction[0] + y * direction[1] + dz * direction[2],
    };
  };
  const house = [frame.minX, frame.maxX].flatMap((x) =>
    [frame.minZ, frame.maxZ].flatMap((z) =>
      [0, frame.height].map((y) => project(x, y, z)),
    ),
  );
  const minSide = Math.min(...house.map((p) => p.side)),
    maxSide = Math.max(...house.map((p) => p.side));
  const minVertical = Math.min(...house.map((p) => p.vertical)),
    maxVertical = Math.max(...house.map((p) => p.vertical));
  let farthest = 0;
  for (const building of site.buildings?.items ?? []) {
    if (building.hidden) continue;
    const points = building.footprint.flatMap((vertex) => {
      const { x, z } = rotate(vertex);
      return [
        project(anchor.x + x, -0.34, anchor.z + z),
        project(anchor.x + x, building.heightM - 0.34, anchor.z + z),
      ];
    });
    if (
      Math.max(...points.map((p) => p.side)) < minSide ||
      Math.min(...points.map((p) => p.side)) > maxSide ||
      Math.max(...points.map((p) => p.vertical)) < minVertical ||
      Math.min(...points.map((p) => p.vertical)) > maxVertical
    )
      continue;
    farthest = Math.max(farthest, ...points.map((p) => p.depth));
  }
  return farthest;
}

export function SiteBuildings({
  site,
  frame,
}: {
  site: Site;
  frame: SceneFrame;
}) {
  const geometries = useMemo(() => {
    const rotate = siteRotation(site.northDeg);
    return (site.buildings?.items ?? [])
      .filter((item) => !item.hidden)
      .map((item) => {
        const shape = new THREE.Shape();
        item.footprint.forEach((vertex, index) => {
          const { x, z } = rotate(vertex);
          // ExtrudeGeometry's Y axis becomes negative world Z after rotation.
          if (index === 0) shape.moveTo(x, -z);
          else shape.lineTo(x, -z);
        });
        shape.closePath();
        for (const ring of item.holes ?? []) {
          const hole = new THREE.Path();
          ring.forEach((vertex, index) => {
            const { x, z } = rotate(vertex);
            if (index === 0) hole.moveTo(x, -z);
            else hole.lineTo(x, -z);
          });
          hole.closePath();
          shape.holes.push(hole);
        }
        return {
          id: item.id,
          geometry: new THREE.ExtrudeGeometry(shape, {
            depth: item.heightM,
            bevelEnabled: false,
          }),
        };
      });
  }, [site.buildings, site.northDeg]);
  useEffect(
    () => () => {
      geometries.forEach(({ geometry }) => geometry.dispose());
    },
    [geometries],
  );
  const origin = siteOrigin(site, frame);
  return (
    <group
      position={[origin.x, -0.34, origin.z]}
      rotation={[-Math.PI / 2, 0, 0]}
    >
      {geometries.map(({ id, geometry }) => (
        <mesh key={id} geometry={geometry} castShadow receiveShadow>
          <meshStandardMaterial color="#788892" roughness={0.92} />
        </mesh>
      ))}
    </group>
  );
}
