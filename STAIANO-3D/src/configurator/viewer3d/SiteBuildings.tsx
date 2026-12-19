"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Project } from "@/schemas/project";
import type { SceneFrame } from "./scene-layout";

type Site = NonNullable<Project["siteContext"]>;

export function SiteBuildings({ site, frame }: { site: Site; frame: SceneFrame }) {
  const geometries = useMemo(() => {
    const angle = site.northDeg * Math.PI / 180;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    return (site.buildings?.items ?? []).filter((item) => !item.hidden).map((item) => {
      const shape = new THREE.Shape();
      item.footprint.forEach(({ east, north }, index) => {
        const x = east * cosine + north * sine;
        // ExtrudeGeometry's Y axis becomes negative world Z after rotation.
        const y = north * cosine - east * sine;
        if (index === 0) shape.moveTo(x, y);
        else shape.lineTo(x, y);
      });
      shape.closePath();
      for (const ring of item.holes ?? []) {
        const hole = new THREE.Path();
        ring.forEach(({ east, north }, index) => {
          const x = east * cosine + north * sine;
          const y = north * cosine - east * sine;
          if (index === 0) hole.moveTo(x, y); else hole.lineTo(x, y);
        });
        hole.closePath();
        shape.holes.push(hole);
      }
      return { id: item.id, geometry: new THREE.ExtrudeGeometry(shape, { depth: item.heightM, bevelEnabled: false }) };
    });
  }, [site.buildings, site.northDeg]);
  useEffect(() => () => { geometries.forEach(({ geometry }) => geometry.dispose()); }, [geometries]);
  const origin = site.anchor ?? { x: (frame.minX + frame.maxX) / 2, z: (frame.minZ + frame.maxZ) / 2 };
  return <group position={[origin.x, 0, origin.z]} rotation={[-Math.PI / 2, 0, 0]}>
    {geometries.map(({ id, geometry }) => <mesh key={id} geometry={geometry} castShadow receiveShadow>
      <meshStandardMaterial color="#bbb4a7" roughness={0.92} />
    </mesh>)}
  </group>;
}
