"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { Project } from "@/schemas/project";
import { resolveInstalledRadiatorFinish } from "@/domain/catalogs/radiator-finishes";
import { radiatorProductAtVersion } from "@/domain/catalogs/radiators";
import { radiatorHardwareStubs } from "./device-detail";

/** Decorative installation details; colour choices remain independent of thermal sizing. Nessun tubo o supporto scende fino a terra. */
export function RadiatorHardware({
  item,
}: {
  item: Project["radiators"][number];
}) {
  const finishes = useMemo(
    () => [
      resolveInstalledRadiatorFinish(item, "valve"),
      resolveInstalledRadiatorFinish(item, "lockshield"),
      resolveInstalledRadiatorFinish(item, "pipeCover"),
    ],
    [item],
  );
  const materials = useMemo(
    () =>
      finishes.map(
        (f) =>
          new THREE.MeshStandardMaterial({
            color: f?.colorHex ?? "#c6cbd0",
            metalness: f && f.kind !== "metal" ? 0.08 : 0.75,
            roughness: f && f.kind !== "metal" ? 0.3 : 0.2,
          }),
      ),
    [finishes],
  );
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  const variant = radiatorProductAtVersion(
    item.productId,
    item.catalogVersion,
  );
  const stubs = radiatorHardwareStubs(item, variant);
  return (
    <group>
      {stubs.map((stub, index) => (
        <mesh
          key={index}
          position={[stub.x, stub.y, stub.z]}
          rotation={
            stub.axis === "x"
              ? [0, 0, Math.PI / 2]
              : stub.axis === "z"
                ? [Math.PI / 2, 0, 0]
                : [0, 0, 0]
          }
          material={materials[stub.materialIndex]}
          castShadow={stub.castShadow}
        >
          <cylinderGeometry
            args={[stub.radius, stub.radius, stub.length, stub.segments]}
          />
        </mesh>
      ))}
    </group>
  );
}
