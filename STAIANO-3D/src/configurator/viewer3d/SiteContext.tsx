"use client";
import { useEffect, useMemo, useState } from "react";
import * as THREE from "three";
import type { Room } from "@/schemas/project";
import { SitePlanting } from "./SitePlanting";
import {
  brandMarkPose,
  BRAND_MARK_ASPECT,
  foundationGeometry,
  GROUND_EXTENT,
  groundDetailTexture,
  groundTexture,
  streetBands,
  streetFadeTexture,
  streetLength,
  streetMarkTexture,
  STREET,
  type GroundKind,
} from "./site-geometry";

const BAND_COLOR = {
  "near-sidewalk": "#cfccc4",
  "far-sidewalk": "#c6c3bb",
  road: "#4b4f55",
  mark: "#e6e3da",
} as const;

/** Illustrative surroundings give the measured architecture a ground plane and scale. */
export function SiteContext({
  rooms,
  x,
  z,
  span,
  showGround = true,
  ground = "paved",
  planting = false,
}: {
  rooms: readonly Room[];
  x: number;
  z: number;
  span: number;
  showGround?: boolean;
  ground?: GroundKind;
  planting?: boolean;
}) {
  const texture = useMemo(() => groundTexture(ground), [ground]);
  // Circa due mattonelle di dettaglio per metro: la grana regge anche a 20 m.
  const detail = useMemo(
    () => groundDetailTexture(Math.max(24, Math.round(span * 16))),
    [span],
  );
  const foundations = useMemo(
    () =>
      rooms
        .filter((r) => r.geometryStatus === "closed")
        .map((r) => foundationGeometry(r.polygon)),
    [rooms],
  );
  const bands = useMemo(() => streetBands(rooms, span), [rooms, span]);
  const fade = useMemo(() => streetFadeTexture(), []);
  const marks = useMemo(() => {
    const texture = streetMarkTexture();
    const length = streetLength(span);
    texture.repeat.set(Math.max(1, Math.round(length / STREET.markStepM)), 1);
    return texture;
  }, [span]);
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => () => detail.dispose(), [detail]);
  useEffect(() => () => fade.dispose(), [fade]);
  useEffect(() => () => marks.dispose(), [marks]);
  useEffect(() => () => foundations.forEach((g) => g.dispose()), [foundations]);
  // Il marchio a terra è un dettaglio decorativo: la texture si carica dopo il primo
  // frame con TextureLoader, senza sospendere il Canvas, e si libera quando cambia.
  const [brand, setBrand] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    if (!showGround) return;
    let cancelled = false;
    let current: THREE.Texture | null = null;
    new THREE.TextureLoader().load("/logo.svg", (loaded) => {
      if (cancelled) {
        loaded.dispose();
        return;
      }
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.needsUpdate = true;
      current = loaded;
      setBrand(loaded);
    });
    return () => {
      cancelled = true;
      current?.dispose();
      setBrand(null);
    };
  }, [showGround]);
  const mark = useMemo(() => brandMarkPose(x, z, span), [x, z, span]);
  return (
    <group>
      {showGround && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[x, -0.34, z]}
          receiveShadow
        >
          <planeGeometry args={[span * GROUND_EXTENT, span * GROUND_EXTENT]} />
          <meshStandardMaterial
            map={texture}
            bumpMap={detail}
            bumpScale={0.35}
            roughness={1}
            color="#c9c9c4"
            transparent
          />
        </mesh>
      )}
      {showGround &&
        bands.map((band) => (
          <mesh
            key={band.key}
            rotation={[-Math.PI / 2, 0, 0]}
            position={[band.x, band.y, band.z]}
            renderOrder={band.key === "mark" ? 2 : 1}
            receiveShadow
          >
            <planeGeometry args={[band.length, band.depth]} />
            <meshStandardMaterial
              map={band.key === "mark" ? marks : undefined}
              color={BAND_COLOR[band.key]}
              alphaMap={fade}
              transparent
              depthWrite={false}
              roughness={band.key === "road" ? 0.98 : 0.9}
              metalness={0}
            />
          </mesh>
        ))}
      {/* Targa del marchio appoggiata al prato, di fianco alla casa: identifica
          l'azienda senza coprire l'edificio. Fuori dal dossier perché legata a showGround. */}
      {showGround && brand && (
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[mark.x, -0.33, mark.z]}
          renderOrder={3}
        >
          <planeGeometry args={[mark.size, mark.size * BRAND_MARK_ASPECT]} />
          <meshBasicMaterial
            map={brand}
            transparent
            opacity={0.4}
            depthWrite={false}
            toneMapped={false}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
      )}
      {showGround && planting && <SitePlanting rooms={rooms} span={span} />}
      {foundations.map((geometry, index) => (
        <mesh key={index} geometry={geometry} castShadow receiveShadow>
          <meshStandardMaterial color="#b9ad98" roughness={0.94} />
        </mesh>
      ))}
    </group>
  );
}
