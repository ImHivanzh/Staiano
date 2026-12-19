"use client";
import { useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Question } from "@phosphor-icons/react";
import styles from "./Viewer3D.module.css";
import {
  cameraHeading,
  navigationHint,
  navigationRows,
  viewerModeLabel,
  type ViewerMode,
} from "./navigation-help";

/** Aggiorna la bussola senza far rirendere React a ogni fotogramma. */
export function CompassProbe({
  needle,
  northDeg = 0,
}: {
  needle: React.RefObject<HTMLSpanElement | null>;
  northDeg?: number;
}) {
  const camera = useThree((state) => state.camera);
  const last = useRef(Number.NaN);
  const forward = useRef(new THREE.Vector3());
  useFrame(() => {
    if (!needle.current) return;
    camera.getWorldDirection(forward.current);
    const heading = cameraHeading([
      forward.current.x,
      forward.current.y,
      forward.current.z,
    ]) - northDeg;
    if (Math.abs(heading - last.current) < 0.5) return;
    last.current = heading;
    needle.current.style.setProperty("--heading", `${heading}deg`);
  });
  return null;
}

/**
 * Guida contestuale della vista: una riga per la modalità attuale, il resto
 * dentro il pannello. Su iPad il testo passa ai gesti; la bussola resta.
 */
export function NavigationHint({
  mode,
  needle,
}: {
  mode: ViewerMode;
  needle: React.RefObject<HTMLSpanElement | null>;
}) {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setCoarse(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return (
    <details className={styles.navHelp}>
      <summary
        title={`Scorciatoie · ${viewerModeLabel(mode)}`}
        data-testid="navigation-help"
      >
        <span ref={needle} className={styles.compass} aria-hidden="true">
          <svg viewBox="0 0 32 32" width="22" height="22">
            <circle
              cx="16"
              cy="16"
              r="14"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.3"
            />
            <g className={styles.compassRose}>
              <path d="M16 4.5 19.2 20 16 17.8 12.8 20Z" fill="currentColor" />
              <text
                x="16"
                y="10"
                textAnchor="middle"
                fontSize="6.5"
                fontWeight="700"
                fill="currentColor"
              >
                N
              </text>
            </g>
          </svg>
        </span>
        <span className={styles.navHintText}>
          {navigationHint(mode, coarse)}
        </span>
        <Question size={14} aria-hidden="true" />
      </summary>
      <div className={styles.navHelpBody}>
        <strong>Navigazione 3D · {viewerModeLabel(mode)}</strong>
        <dl>
          {navigationRows(mode, coarse).map((row) => (
            <div key={row.keys}>
              <dt>{row.keys}</dt>
              <dd>{row.action}</dd>
            </div>
          ))}
        </dl>
        <small>1 Prospettiva · 2 Interna · 3 Alto</small>
      </div>
    </details>
  );
}
