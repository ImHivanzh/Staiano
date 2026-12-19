"use client";
import { useEffect, useMemo, useRef } from "react";
import { Environment, Lightformer, ContactShadows } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { SceneFrame } from "./scene-layout";
import type { Project, Room } from "@/schemas/project";
import {
  INTERIOR_LEVELS,
  InteriorLights,
  PHOTO_INTERIOR_INTENSITY,
  type InteriorLevel,
} from "./InteriorLights";
import { SiteContext } from "./SiteContext";
import { HORIZON_COLOR, SkyDome, SkyGlow } from "./SkyDome";
import type { GroundKind } from "./site-geometry";
import {
  photoSunLight,
  skyColors,
  solarPosition,
  sunLight,
  type SunSettings,
} from "./sun";

/** A local studio environment: no remote HDRI or runtime network dependency. */
export function SceneLighting({
  frame,
  shadowKey,
  rooms,
  printMode = false,
  ground = "paved",
  sun = null,
  shadowMapSize = 4096,
  dome = true,
  shadowFrozen = false,
  stage = "site",
  interiorLights = true,
  interiorLevel = "normal",
  interiorLightIntensity,
  photoLight = false,
  planting = false,
  fixtures,
  siteShadowDistance,
  mappedRadius,
}: {
  frame: SceneFrame;
  /** Firma della sola geometria che proietta l'ombra (muri, stanze, apparecchi, piano, sezione). */
  shadowKey: string;
  rooms: readonly Room[];
  printMode?: boolean;
  ground?: GroundKind;
  /** Sole da ora e stagione; null (default) = luce studio fissa. */
  sun?: SunSettings | null;
  /** Lato della mappa d'ombra: 4096 per il render del dossier. */
  shadowMapSize?: number;
  /** Cupola visibile: spenta nel path tracing, dove l'ambiente arriva dalla mappa. */
  dome?: boolean;
  /** Trascinamento in corso: la mappa d'ombra resta ferma e si rifà al rilascio. */
  shadowFrozen?: boolean;
  /** "studio": fondale neutro per il dossier, senza prato, cielo e zoccoli. */
  stage?: "site" | "studio";
  /** Luci d'ambiente dei locali: il tasto L le spegne. */
  interiorLights?: boolean;
  interiorLevel?: InteriorLevel;
  /**
   * Intensità dei faretti interni. Default: 2.2, oppure
   * PHOTO_INTERIOR_INTENSITY quando `photoLight` è attivo (F4). Il dossier
   * path la passa esplicita senza toccare sole/chiave di `photoLight`.
   */
  interiorLightIntensity?: number;
  /** F4: sole abbassato per la foto, stesso azimuth del progetto. */
  photoLight?: boolean;
  /** Alberi e cespugli attorno al modello nella vista viva. */
  planting?: boolean;
  /** Apparecchi progettati (lumen reali); senza, faretti decorativi. */
  fixtures?: Project["lightingFixtures"];
  siteShadowDistance?: number;
  mappedRadius?: number;
}) {
  const studio = stage === "studio";
  const x = (frame.minX + frame.maxX) / 2,
    z = (frame.minZ + frame.maxZ) / 2;
  const span = Math.max(6, frame.maxX - frame.minX, frame.maxZ - frame.minZ);
  const sunHour = sun?.hour,
    sunDay = sun?.dayOfYear,
    sunLatitude = sun?.latitude,
    sunNorth = sun?.northDeg;
  const solar = useMemo(() => {
    if (
      sunHour == null ||
      sunDay == null ||
      sunLatitude == null ||
      sunNorth == null
    )
      return null;
    const settings: SunSettings = {
      hour: sunHour,
      dayOfYear: sunDay,
      latitude: sunLatitude,
      northDeg: sunNorth,
    };
    if (photoLight) {
      const light = photoSunLight(settings);
      return {
        direction: light.direction,
        color: light.color,
        intensity: light.intensity,
        sky: skyColors(light.elevationDeg),
        daylight: Math.min(1, Math.max(0, light.elevationDeg / 45)),
      };
    }
    const { direction } = solarPosition(settings);
    const { color, intensity, elevationDeg } = sunLight(settings);
    return {
      direction,
      color,
      intensity,
      sky: skyColors(elevationDeg),
      daylight: Math.min(1, Math.max(0, elevationDeg / 45)),
    };
  }, [sunHour, sunDay, sunLatitude, sunNorth, photoLight]);
  const shadowSpan = span;
  const sunDistance = Math.max(span * 1.2, (siteShadowDistance ?? 0) + span);
  const sunOffset: [number, number, number] | null = solar
    ? [
        x + solar.direction[0] * sunDistance,
        solar.direction[1] * sunDistance,
        z + solar.direction[2] * sunDistance,
      ]
    : null;
  // Luce da studio: chiave alta da sinistra. In F4 scende (photoLight), perché
  // un sole a 40° accorcia le ombre e appiattisce il modello: la foto si legge
  // con la luce che radente attraversa gli ambienti.
  const keyOffset: [number, number, number] = sunOffset ?? [
    x - span * 0.8,
    photoLight ? span * 0.3 : span * 0.9 + frame.height,
    z - span * 0.6,
  ];
  const target = useMemo(() => {
    const object = new THREE.Object3D();
    object.position.set(x, 0, z);
    return object;
  }, [x, z]);
  // Durante un trascinamento la mappa d'ombra del sole non si rifà a ogni
  // movimento (costa un passaggio in profondità per fotogramma e fa lampeggiare
  // l'ombra): si aggiorna una volta, al rilascio.
  const sunLightRef = useRef<THREE.DirectionalLight>(null);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    const light = sunLightRef.current;
    if (!light) return;
    light.shadow.autoUpdate = !shadowFrozen;
    // Un passaggio garantito: senza, resterebbe senza ombra anche il caso in cui
    // il componente nascesse già congelato.
    light.shadow.needsUpdate = true;
    if (!shadowFrozen) invalidate();
  }, [shadowFrozen, invalidate]);
  const shadows = useMemo(
    () => (
      <ContactShadows
        key={shadowKey}
        position={[x, -0.338, z]}
        scale={span * 1.7}
        far={frame.height + 0.5}
        opacity={0.45}
        blur={2.8}
        resolution={1024}
        frames={1}
        color="#554c40"
      />
    ),
    [shadowKey, x, z, span, frame.height],
  );
  return (
    <>
      <color
        attach="background"
        args={[studio ? "#e9e7e2" : solar ? solar.sky.horizon : HORIZON_COLOR]}
      />
      {!studio && (
        <fog
          attach="fog"
          args={[
            solar ? solar.sky.horizon : HORIZON_COLOR,
            Math.max(span * 3, (mappedRadius ?? 0) * 2),
            Math.max(span * 16, (mappedRadius ?? 0) * 6),
          ]}
        />
      )}
      {!printMode && dome && (
        <SkyDome
          center={[x, 0, z]}
          radius={Math.max(span * 12, (mappedRadius ?? 0) * 8)}
          sun={keyOffset}
          colors={solar?.sky}
        />
      )}
      <hemisphereLight
        color="#dcebff"
        groundColor={ground === "paved" ? "#9aa0a6" : "#8f8a6c"}
        intensity={solar ? 0.3 : 1.0}
      />
      <ambientLight intensity={solar ? 0.05 : 0.12} />
      <InteriorLights
        rooms={rooms}
        fixtures={fixtures}
        enabled={interiorLights}
        intensity={
          (interiorLightIntensity ??
            (photoLight ? PHOTO_INTERIOR_INTENSITY : 2.2)) *
          INTERIOR_LEVELS.find((level) => level.id === interiorLevel)!.factor
        }
      />
      <primitive object={target} />
      <directionalLight
        ref={sunLightRef}
        target={target}
        position={keyOffset}
        intensity={solar ? solar.intensity * 2 : photoLight ? 3.6 : 3.2}
        color={solar?.color ?? (photoLight ? "#ffe6c0" : "#fff2dc")}
        castShadow
        shadow-mapSize={[shadowMapSize, shadowMapSize]}
        shadow-camera-left={-shadowSpan * 0.85}
        shadow-camera-right={shadowSpan * 0.85}
        shadow-camera-top={shadowSpan * 0.85}
        shadow-camera-bottom={-shadowSpan * 0.85}
        shadow-camera-near={0.1}
        shadow-camera-far={Math.max(shadowSpan * 4 + frame.height * 4, sunDistance + shadowSpan * 2 + frame.height * 2)}
        shadow-normalBias={0.008}
        shadow-bias={-0.0001}
        shadow-radius={3}
      />
      <Environment
        resolution={256}
        frames={1}
        environmentIntensity={solar ? 0.45 : 0.65}
      >
        {solar && sunOffset ? (
          // IBL dal cielo vero: l'ambiente ha il colore del cielo e il disco
          // solare HDR, quindi i metalli riflettono il sole invece di uno studio.
          <SkyGlow
            radius={100}
            sun={[sunOffset[0], sunOffset[1], sunOffset[2]]}
            colors={solar.sky}
            sunGlow={10}
          />
        ) : (
          <>
            <color attach="background" args={["#b8b3aa"]} />
            <Lightformer
              form="rect"
              intensity={3}
              color="#fff9ee"
              position={[-4, 7, -4]}
              scale={[9, 5, 1]}
              target={[0, 0, 0]}
            />
            <Lightformer
              form="rect"
              intensity={1.2}
              color="#d8e6fa"
              position={[5, 3, 2]}
              scale={[5, 5, 1]}
              target={[0, 0, 0]}
            />
            <Lightformer
              form="rect"
              intensity={1}
              color="#ffffff"
              position={[0, 8, 0]}
              rotation={[Math.PI / 2, 0, 0]}
              scale={[10, 10, 1]}
            />
          </>
        )}
      </Environment>
      {!studio && mappedRadius && !printMode && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[x, -0.34, z]} receiveShadow>
          <planeGeometry args={[mappedRadius * 5, mappedRadius * 5]} />
          <meshStandardMaterial color="#b9bdb2" roughness={1} />
        </mesh>
      )}
      {!studio && (
        <SiteContext
          rooms={rooms}
          x={x}
          z={z}
          span={span}
          showGround={!printMode && !mappedRadius}
          ground={ground}
          planting={planting}
        />
      )}
      {/* Rimonta solo quando cambia shadowKey (geometria), non a ogni commit: il memo evita che
          un re-render del padre rifaccia il depth pass e il render target 1024². */}
      {!studio && shadows}
    </>
  );
}
