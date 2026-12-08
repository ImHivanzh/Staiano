"use client";
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Project } from "@/schemas/project";
import {
  comfortFields,
  type ComfortField,
  type ComfortMode,
} from "./comfort-fields";
import { comfortFlowCurve } from "./comfort-curve";

/** Vene interne al getto e ventaglio: poche vene, getto più calmo e credibile. */
const STRANDS = 4;
const SEGMENTS = 48;
const VEIL_SEGMENTS = 40;

/**
 * Fisica del getto, in forma qualitativa ma non arbitraria:
 * - un getto libero si allarga di ~12,5° (tan 0,22) e rallenta allontanandosi;
 * - vicino a un soffitto aderisce al piano (effetto Coandă) invece di cadere;
 * - l'aria calda è più leggera e sale, quella fredda scende piano;
 * - una ripresa è un pozzo: le linee convergono e accelerano verso la griglia.
 * Le gittate di catalogo restano fuori da qui: le distanze sono illustrate.
 */
const wispVertex = /* glsl */ `
  attribute vec3 aTangent;
  attribute vec3 aFlow; // x: lato -1..1, y: posizione sul getto 0..1, z: anello (-1 = asse)
  uniform float uWidth;
  uniform float uRadius;
  uniform float uTime;
  uniform float uTurbulence;
  uniform float uReturn;
  varying vec3 vFlow;
  void main() {
    vFlow = aFlow;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vec3 along = normalize((modelViewMatrix * vec4(aTangent, 0.0)).xyz);
    vec3 across = normalize(cross(along, vec3(0.0, 0.0, 1.0)));
    vec3 up = normalize(cross(along, across));
    float t = aFlow.y;
    // Turbolenza: oscillazione lieve che cresce lontano dalla bocca.
    float flutter = sin(t * 7.0 + uTime * 1.05 + aFlow.z * 6.2831853) * uTurbulence * t;
    // Vena centrale sull'asse, le altre su un ventaglio quasi orizzontale:
    // le alette della macchina diffondono l'aria di lato e appena in basso,
    // non a fontana verso l'alto. In ripresa il ventaglio si stringe verso la
    // griglia, perché lì l'aria converge invece di uscire.
    float spread = uRadius * mix(0.22 + 0.4 * t, 0.7 - 0.4 * t, uReturn);
    vec3 swing = vec3(0.0);
    if (aFlow.z >= 0.0) {
      float angle = aFlow.z * 6.2831853;
      swing =
        across * cos(angle) * spread +
        up * (sin(angle) * spread * 0.12 - spread * 0.06);
    }
    // La vena resta sottile: largo è il getto, non il filamento.
    view.xyz += swing + across * (aFlow.x * uWidth * (0.6 + 0.8 * t) + flutter);
    gl_Position = projectionMatrix * view;
  }
`;

const wispFragment = /* glsl */ `
  uniform vec3 uColorNear;
  uniform vec3 uColorFar;
  uniform float uTime;
  uniform float uPhase;
  uniform float uOpacity;
  uniform float uSpeed;
  uniform float uReturn;
  varying vec3 vFlow;
  void main() {
    float t = vFlow.y;
    // Velocità locale: il getto rallenta decayendo, la ripresa accelera avvicinandosi.
    float speed = mix(1.0 - 0.5 * t, 0.5 + 0.5 * t, uReturn);
    float head = fract(uTime * uSpeed * speed + uPhase + vFlow.z * 0.37);
    float behind = fract(head - t);
    // Scia morbida e lunga: si legge come aria mossa, non come una cometa.
    float trail = exp(-behind * 1.7);
    float core = smoothstep(0.45, 1.0, trail);
    float edge = pow(max(0.0, 1.0 - abs(vFlow.x)), 1.6);
    // La scia non si spegne prima della bocca: in ripresa ci si tuffa dentro.
    float ends =
      smoothstep(0.0, 0.06, t) *
      mix(1.0 - smoothstep(0.86, 1.0, t), 1.0, uReturn);
    // Bagliore tenue alla bocca: per la mandata è l'uscita, per la ripresa è
    // l'ingresso, quindi si sposta sull'estremo verso cui va l'aria.
    float glow = exp(-mix(t, 1.0 - t, uReturn) * 7.0);
    // Miscelazione: il colore si smorza man mano che il getto si mescola all'ambiente.
    // In ripresa la bocca è alla fine del percorso: la tinta "near" la segue.
    float along = mix(t, 1.0 - t, uReturn);
    vec3 color = mix(uColorNear, uColorFar, along);
    color = mix(color, vec3(1.0), max(core * 0.12, glow * 0.08));
    float alpha = (0.13 + trail * 0.6 + glow * 0.2) * edge * ends * uOpacity;
    gl_FragColor = vec4(color, alpha);
  }
`;

const veilVertex = /* glsl */ `
  attribute vec3 aTangent;
  attribute vec3 aFlow; // x: -1..1 attraverso il getto, y: posizione 0..1
  uniform float uWidth;
  uniform float uReturn;
  varying vec3 vFlow;
  void main() {
    vFlow = aFlow;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    // Larghezza del cono: sottile alla bocca, pari alla diffusione del getto in fondo.
    float spread = mix(0.3 + 0.7 * aFlow.y, 1.0 - 0.7 * aFlow.y, uReturn);
    vec3 across = normalize(cross(
      normalize((modelViewMatrix * vec4(aTangent, 0.0)).xyz),
      vec3(0.0, 0.0, 1.0)
    ));
    view.xyz += across * aFlow.x * uWidth * spread;
    gl_Position = projectionMatrix * view;
  }
`;

const veilFragment = /* glsl */ `
  uniform vec3 uColorNear;
  uniform vec3 uColorFar;
  uniform float uTime;
  uniform float uPhase;
  uniform float uOpacity;
  uniform float uReturn;
  varying vec3 vFlow;
  void main() {
    float t = vFlow.y;
    float edge = pow(max(0.0, 1.0 - abs(vFlow.x)), 2.4);
    // Il volume resta pieno fino alla bocca quando l'aria ci rientra.
    float ends =
      smoothstep(0.0, 0.14, t) *
      mix(1.0 - smoothstep(0.8, 1.0, t), 1.0, uReturn);
    // Respiro lento: il volume non è una superficie rigida.
    float breathe = 0.85 + 0.15 * sin(uTime * 0.6 + uPhase * 6.2831853);
    float along = mix(t, 1.0 - t, uReturn);
    vec3 color = mix(uColorNear, uColorFar, along);
    gl_FragColor = vec4(color, edge * ends * (0.02 + 0.075 * t) * uOpacity * breathe);
  }
`;

type Palette = { near: string; far: string; opacity: number };

function palette(field: ComfortField, mode: ComfortMode): Palette {
  if (field.kind === "return")
    return { near: "#a3bcc3", far: "#dbe7ea", opacity: 0.55 };
  if (field.kind === "convection")
    return { near: "#df8f57", far: "#f5e5d7", opacity: 1 };
  return mode === "heat"
    ? { near: "#e3975f", far: "#f4dfcc", opacity: 1 }
    : { near: "#58a6c4", far: "#d7e8ee", opacity: 1 };
}

/** Vene del getto: anelli concentrici che si allargano lungo la curva. */
function wispGeometry(curve: THREE.Curve<THREE.Vector3>) {
  const vertices = STRANDS * (SEGMENTS + 1) * 2;
  const position = new Float32Array(vertices * 3);
  const tangent = new Float32Array(vertices * 3);
  const flow = new Float32Array(vertices * 3);
  const index: number[] = [];
  const point = new THREE.Vector3();
  const direction = new THREE.Vector3();
  let v = 0;
  for (let strand = 0; strand < STRANDS; strand++) {
    // Prima vena sull'asse, le altre distribuite sull'anello del getto.
    const ring = strand === 0 ? -1 : (strand - 1) / (STRANDS - 1);
    for (let s = 0; s <= SEGMENTS; s++) {
      const t = s / SEGMENTS;
      curve.getPoint(t, point);
      curve.getTangent(t, direction).normalize();
      for (const side of [-1, 1]) {
        point.toArray(position, v * 3);
        direction.toArray(tangent, v * 3);
        flow.set([side, t, ring], v * 3);
        v++;
      }
      if (s < SEGMENTS) {
        const a = v - 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("aTangent", new THREE.BufferAttribute(tangent, 3));
  geometry.setAttribute("aFlow", new THREE.BufferAttribute(flow, 3));
  geometry.setIndex(index);
  return geometry;
}

/**
 * Volume del getto: due nastri incrociati lungo la curva, non una superficie
 * chiusa, così legge da ogni lato senza facce nere.
 */
function veilGeometry(curve: THREE.Curve<THREE.Vector3>) {
  const position: number[] = [];
  const tangent: number[] = [];
  const flow: number[] = [];
  const index: number[] = [];
  const point = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const lateral = new THREE.Vector3();
  for (const side of [0, 1]) {
    const base = position.length / 3;
    for (let s = 0; s <= VEIL_SEGMENTS; s++) {
      const t = s / VEIL_SEGMENTS;
      curve.getPoint(t, point);
      curve.getTangent(t, direction).normalize();
      lateral.crossVectors(direction, up);
      if (lateral.lengthSq() < 1e-6) lateral.set(1, 0, 0);
      lateral.normalize();
      if (side === 1) lateral.crossVectors(direction, lateral).normalize();
      for (const edge of [-1, 1]) {
        point.toArray(position, position.length);
        direction.toArray(tangent, tangent.length);
        flow.push(edge, t);
      }
      if (s < VEIL_SEGMENTS) {
        const a = base + s * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(position, 3),
  );
  geometry.setAttribute(
    "aTangent",
    new THREE.Float32BufferAttribute(tangent, 3),
  );
  geometry.setAttribute("aFlow", new THREE.Float32BufferAttribute(flow, 2));
  geometry.setIndex(index);
  return geometry;
}

export function ComfortFlows({
  project,
  floorId,
  mode,
  roomId,
  includeDucted,
}: {
  project: Project;
  floorId: string;
  mode: ComfortMode;
  roomId?: string;
  includeDucted?: boolean;
}) {
  const { gl } = useThree();
  const group = useRef<THREE.Group>(null);
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const paths = useMemo(
    () =>
      comfortFields(project, floorId, mode, roomId, includeDucted).map(
        (field, i) => {
          const curve = comfortFlowCurve(field);
          const colors = palette(field, mode);
          const width = Math.max(0.06, (field.widthM ?? 0.6) * 0.5);
          // Diffusione del getto a ~12,5°: il velo non supera il cono fisico.
          const length = curve.getLength();
          const returned = field.kind === "return";
          return {
            field,
            geometry: wispGeometry(curve),
            veil: veilGeometry(curve),
            wisp: new THREE.ShaderMaterial({
              vertexShader: wispVertex,
              fragmentShader: wispFragment,
              transparent: true,
              depthWrite: false,
              side: THREE.DoubleSide,
              uniforms: {
                uColorNear: { value: new THREE.Color(colors.near) },
                uColorFar: { value: new THREE.Color(colors.far) },
                uTime: { value: 0 },
                uPhase: { value: (i * 0.13) % 1 },
                uOpacity: { value: colors.opacity },
                uWidth: { value: 0.035 + width * 0.045 },
                uRadius: { value: width },
                // Ogni getto respira a velocità appena diverse: niente pulsazione unica.
                uSpeed: { value: (returned ? 0.16 : 0.12) + (i % 4) * 0.007 },
                uReturn: { value: returned ? 1 : 0 },
                uTurbulence: { value: Math.min(0.012, width * 0.06) },
              },
            }),
            veilMaterial: new THREE.ShaderMaterial({
              vertexShader: veilVertex,
              fragmentShader: veilFragment,
              transparent: true,
              depthWrite: false,
              side: THREE.DoubleSide,
              uniforms: {
                uColorNear: { value: new THREE.Color(colors.near) },
                uColorFar: { value: new THREE.Color(colors.far) },
                uTime: { value: 0 },
                uPhase: { value: (i * 0.21) % 1 },
                uOpacity: { value: returned ? 0.6 : 0.75 },
                uWidth: { value: Math.max(0.08, length * 0.16) },
                uReturn: { value: returned ? 1 : 0 },
              },
            }),
          };
        },
      ),
    [project, floorId, mode, roomId, includeDucted],
  );
  useEffect(() => {
    gl.domElement.setAttribute("data-comfort-mode", mode);
    gl.domElement.setAttribute("data-comfort-streams", String(paths.length));
    return () => {
      gl.domElement.removeAttribute("data-comfort-mode");
      gl.domElement.removeAttribute("data-comfort-streams");
    };
  }, [gl, mode, paths]);
  useEffect(
    () => () =>
      paths.forEach(({ geometry, veil, wisp, veilMaterial }) => {
        geometry.dispose();
        veil.dispose();
        wisp.dispose();
        veilMaterial.dispose();
      }),
    [paths],
  );
  useFrame(({ clock, invalidate }) => {
    const time = reduced ? 3.2 : clock.elapsedTime;
    for (const { wisp, veilMaterial } of paths) {
      wisp.uniforms.uTime.value = time;
      veilMaterial.uniforms.uTime.value = time;
    }
    if (!reduced && paths.length > 0) invalidate();
  });
  return (
    <group ref={group}>
      {paths.map(({ field, veil, veilMaterial }, i) => (
        <mesh
          key={`veil:${field.deviceId}:${i}`}
          geometry={veil}
          material={veilMaterial}
          frustumCulled={false}
          renderOrder={4}
        />
      ))}
      {paths.map(({ field, geometry, wisp }, i) => (
        <mesh
          key={`${field.deviceId}:${i}`}
          geometry={geometry}
          material={wisp}
          frustumCulled={false}
          renderOrder={5}
        />
      ))}
    </group>
  );
}
