"use client";
import { useEffect, useMemo } from "react";
import * as THREE from "three";

/** Colore dell'orizzonte: cielo, nebbia e bordo del terreno devono coincidere. */
export const HORIZON_COLOR = "#dde6ea";

/** Cielo diurno: usato quando il chiamante non passa colori (luce studio fissa). */
export const SKY_DEFAULT_COLORS = {
  horizon: HORIZON_COLOR,
  zenith: "#6d9fd6",
  glow: "#fff1d2",
};

/** Cielo a gradiente con un alone caldo dalla parte del sole: nessuna immagine remota. */
export function SkyGlow({
  center = [0, 0, 0],
  radius,
  sun,
  colors,
  sunGlow = 1,
  clouds = 0,
}: {
  center?: [number, number, number];
  radius: number;
  sun: [number, number, number];
  colors?: { horizon: string; zenith: string; glow: string };
  /** Moltiplicatore dell'alone: alto per l'IBL (disco solare HDR), basso per il cielo visibile. */
  sunGlow?: number;
  /** Copertura delle nuvole: solo nel cielo visibile, non nell'illuminazione. */
  clouds?: number;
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
          clouds: { value: clouds },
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
          uniform float clouds;
          varying vec3 vDir;
          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float noise(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
              mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
          }
          float fbm(vec2 p) {
            float sum = 0.0, weight = 0.5;
            for (int i = 0; i < 5; i++) {
              sum += weight * noise(p);
              p *= 2.03;
              weight *= 0.5;
            }
            return sum;
          }
          void main() {
            float h = clamp(vDir.y, 0.0, 1.0);
            vec3 color = mix(horizon, zenith, pow(h, 0.55));
            // Nuvole su un piano ideale: si schiacciano verso l'orizzonte.
            vec3 d = normalize(vDir);
            vec2 p = d.xz / (max(d.y, 0.0) + 0.12) * 1.4;
            float cover = smoothstep(0.48, 0.78, fbm(p + fbm(p * 1.7))) * smoothstep(0.02, 0.22, d.y);
            color = mix(color, mix(horizon, vec3(1.0), 0.75), cover * clouds);
            float s = max(dot(d, sun), 0.0);
            color += glow * ((pow(s, 6.0) * 0.16 + pow(s, 64.0) * 0.28 + pow(s, 900.0) * 6.0) * sunGlow);
            gl_FragColor = vec4(color, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sole e colori cambiano solo con la scena
    [sun[0], sun[1], sun[2], horizon, zenith, glow, sunGlow, clouds],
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
  return (
    <SkyGlow
      center={center}
      radius={radius}
      sun={sun}
      colors={colors}
      clouds={0.85}
    />
  );
}
