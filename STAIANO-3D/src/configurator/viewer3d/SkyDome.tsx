"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";

/** Colore dell'orizzonte: cielo, nebbia e bordo del terreno devono coincidere. */
export const HORIZON_COLOR = "#dde6ea";

/** Cielo diurno: usato quando il chiamante non passa colori (luce studio fissa). */
export const SKY_DEFAULT_COLORS = {
  horizon: HORIZON_COLOR,
  zenith: "#a9c6e2",
  glow: "#fff1d2",
};

/** Cielo a gradiente con un alone caldo dalla parte del sole: nessuna immagine remota. */
export function SkyGlow({
  center = [0, 0, 0],
  radius,
  sun,
  colors,
  sunGlow = 1,
}: {
  center?: [number, number, number];
  radius: number;
  sun: [number, number, number];
  colors?: { horizon: string; zenith: string; glow: string };
  /** Moltiplicatore dell'alone: alto per l'IBL (disco solare HDR), basso per il cielo visibile. */
  sunGlow?: number;
}) {
  const horizon = colors?.horizon ?? SKY_DEFAULT_COLORS.horizon;
  const zenith = colors?.zenith ?? SKY_DEFAULT_COLORS.zenith;
  const glow = colors?.glow ?? SKY_DEFAULT_COLORS.glow;
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          horizon: { value: new THREE.Color(horizon) },
          zenith: { value: new THREE.Color(zenith) },
          glow: { value: new THREE.Color(glow) },
          sun: { value: new THREE.Vector3(...sun).normalize() },
          sunGlow: { value: sunGlow },
        },
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform vec3 horizon;
          uniform vec3 zenith;
          uniform vec3 glow;
          uniform vec3 sun;
          uniform float sunGlow;
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y, 0.0, 1.0);
            vec3 color = mix(horizon, zenith, pow(h, 0.55));
            float s = max(dot(normalize(vDir), sun), 0.0);
            color += glow * ((pow(s, 6.0) * 0.16 + pow(s, 64.0) * 0.28 + pow(s, 900.0) * 6.0) * sunGlow);
            gl_FragColor = vec4(color, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sole e colori cambiano solo con la scena
    [sun[0], sun[1], sun[2], horizon, zenith, glow, sunGlow],
  );
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh
      position={center}
      renderOrder={-10}
      material={material}
      frustumCulled={false}
    >
      <sphereGeometry args={[radius, 32, 16]} />
    </mesh>
  );
}

export function SkyDome({
  center,
  radius,
  sun,
  colors,
}: {
  center: [number, number, number];
  radius: number;
  sun: [number, number, number];
  colors?: { horizon: string; zenith: string; glow: string };
}) {
  return <SkyGlow center={center} radius={radius} sun={sun} colors={colors} />;
}
