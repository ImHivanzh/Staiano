"use client";
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { SSAOPass } from "three/addons/postprocessing/SSAOPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { FXAAShader } from "three/addons/shaders/FXAAShader.js";
import * as THREE from "three";
import { isSceneGesture } from "./scene-activity";

/** Quanto a lungo dopo l'ultimo gesto la scena resta nella versione veloce. */
const BUSY_MS = 260;

/**
 * Occlusione ambientale per il contatto fra volumi. Il composer resta sempre
 * attivo: durante un gesto si spegne solo il passaggio SSAO, così cielo,
 * tonemapping e antialiasing restano identici e la scena non cambia colore
 * mentre si orbita. Senza composer (vista cliente o scene grandi) si disegna
 * direttamente sul canvas.
 */
export function SceneEffects({
  enabled,
  ao = true,
  interactive = true,
  suspended = false,
}: {
  enabled: boolean;
  ao?: boolean;
  /** Il render del dossier accumula campioni: nessun gesto deve cambiare la resa a metà. */
  interactive?: boolean;
  /** Path tracing attivo: il canvas è del tracer, il composer non deve ridisegnarlo. */
  suspended?: boolean;
}) {
  const { gl, scene, camera, size, invalidate } = useThree();
  const composer = useRef<EffectComposer>(null);
  const occlusionPass = useRef<SSAOPass | null>(null);
  const busyUntil = useRef(0);
  const resume = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!enabled || !ao || size.width < 1 || size.height < 1) return;
    const renderer = new EffectComposer(gl);
    renderer.setPixelRatio(Math.min(1.5, gl.getPixelRatio()));
    renderer.setSize(size.width, size.height);
    const render = new RenderPass(scene, camera);
    const occlusion = new SSAOPass(scene, camera, size.width, size.height, 16);
    // Scala architettonica: l'occlusione deve leggere lo spigolo muro/pavimento,
    // non solo il contatto fra due mobili.
    occlusion.kernelRadius = 0.55;
    occlusion.minDistance = 0.0008;
    occlusion.maxDistance = 0.55;
    const output = new OutputPass();
    const grade = new ShaderPass({
      name: "StaianoGrade",
      uniforms: {
        tDiffuse: { value: null },
        vignette: { value: 0.12 },
        contrast: { value: 1.04 },
        saturation: { value: 1.03 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      // Resa fotografica: vignettatura leggera e micro-contrasto dopo il tonemapping,
      // senza toccare i valori misurati né il colore dei materiali.
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float vignette;
        uniform float contrast;
        uniform float saturation;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, saturation);
          c = clamp((c - 0.5) * contrast + 0.5, 0.0, 1.0);
          float v = smoothstep(0.78, 0.28, length(vUv - 0.5) * 1.414);
          c *= mix(1.0, v, vignette);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const antialias = new ShaderPass(FXAAShader);
    antialias.uniforms.resolution.value = new THREE.Vector2(
      1 / (size.width * Math.min(1.5, gl.getPixelRatio())),
      1 / (size.height * Math.min(1.5, gl.getPixelRatio())),
    );
    renderer.addPass(render);
    renderer.addPass(occlusion);
    renderer.addPass(output);
    renderer.addPass(grade);
    renderer.addPass(antialias);
    composer.current = renderer;
    occlusionPass.current = occlusion;
    invalidate();
    return () => {
      composer.current = null;
      occlusionPass.current = null;
      occlusion.dispose();
      output.dispose();
      grade.dispose();
      antialias.dispose();
      renderer.dispose();
      invalidate();
    };
  }, [gl, scene, camera, size.width, size.height, enabled, ao, invalidate]);
  useEffect(() => {
    if (!enabled || !interactive) return;
    const busy = (event: Event) => {
      // Il solo passaggio del puntatore non muove la camera: tenere la resa
      // veloce lo farebbe lampeggiare fra occlusione sì e no.
      if (!isSceneGesture(event)) return;
      busyUntil.current = performance.now() + BUSY_MS;
      // Un fotogramma veloce subito, poi uno con l'occlusione a gesto finito.
      invalidate();
      if (resume.current) clearTimeout(resume.current);
      resume.current = setTimeout(() => {
        resume.current = null;
        invalidate();
      }, BUSY_MS + 30);
    };
    const options = { passive: true } as const;
    for (const type of ["pointerdown", "pointermove", "wheel", "keydown"])
      window.addEventListener(type, busy, options);
    return () => {
      for (const type of ["pointerdown", "pointermove", "wheel", "keydown"])
        window.removeEventListener(type, busy);
      if (resume.current) clearTimeout(resume.current);
      resume.current = null;
    };
  }, [enabled, interactive, invalidate]);
  useFrame(({ gl, scene, camera }, delta) => {
    if (suspended) return;
    const renderer = composer.current;
    if (renderer) {
      // A gesto in corso si salta solo l'occlusione: il resto della catena
      // (tonemapping, color space, antialiasing) resta lo stesso della scena ferma.
      const occlusion = occlusionPass.current;
      if (occlusion) occlusion.enabled = performance.now() >= busyUntil.current;
      renderer.render(delta);
      return;
    }
    gl.render(scene, camera);
  }, 1);
  return null;
}
