"use client";
import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import * as THREE from "three";
import type { Room, Wall } from "@/schemas/project";
import { cameraCutWalls, type SceneFrame } from "./scene-layout";
import { useCustomerCamera } from "./customer-camera";
import { bounds, pointInPolygon } from "@/domain/geometry/primitives";
import { cameraMoveVector } from "./camera-move";
import {
  INTERIOR_PITCH_LIMIT,
  interiorForward,
  interiorLookFromDrag,
  type InteriorLook,
} from "./interior-look";
import {
  rememberViewerCameraPose,
  viewerCameraPose,
} from "./viewer-camera-state";
import {
  restartSocialClock,
  sampleSocialStops,
  socialCaption,
  socialTime,
  socialStops,
  type SocialHome,
  type SocialPoint,
} from "./social-shots";

const MOVE_CODES = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE"]);

export function CameraRig({
  frame,
  top,
  fitKey,
  fitScale = 1,
  walls,
  rooms,
  cutaway,
  onCutWalls,
  viewRotation,
  underside,
  animate = false,
  orbit = false,
  shots = [],
  hook = "",
  sync,
  interiorRoom,
  preserveView = false,
  sketch,
  holdFit = false,
}: {
  frame: SceneFrame;
  top: boolean;
  fitKey: string;
  /** Moltiplica la distanza del fit: sotto 1 la camera si avvicina (render d'ambiente). */
  fitScale?: number;
  walls: Wall[];
  rooms: Room[];
  cutaway: boolean;
  onCutWalls: (ids: Set<string>) => void;
  viewRotation?: number;
  underside?: boolean;
  animate?: boolean;
  orbit?: boolean;
  /** Apparecchi su cui la regia social si avvicina. */
  shots?: readonly SocialPoint[];
  /** Titolo d'apertura del video social. */
  hook?: string;
  sync?: { projectId: string; floorId: string; follow: boolean };
  interiorRoom?: Room;
  preserveView?: boolean;
  /** Strumento di modellazione attivo: il tasto sinistro è suo, la vista si governa col centrale e il destro. */
  sketch?: string;
  /** F4: mentre è attivo le richieste di fit non si applicano (posa invariata). */
  holdFit?: boolean;
}) {
  const { camera, size, invalidate, gl } = useThree();
  const controls = useRef<OrbitControlsImpl>(null);
  const previous = useRef("");
  /** Vista interna: yaw/pitch dello sguardo in prima persona. */
  const look = useRef<InteriorLook>({ yaw: 0, pitch: 0 });
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  /** Dita attive in Vista interna: con due dita si cammina, non si guarda. */
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  /** Stanza della Vista interna: confronto per id, così i listener non si riagganciano a ogni render. */
  const interiorId = interiorRoom?.id ?? "";
  const lastBroadcast = useRef("");
  /** Inquadratura richiesta dalla scena attuale: la vista salvata vale solo per lei. */
  const fitRequest = useRef("");
  /** Chiave-posa: solo gli input che devono rifittare; size e angolazione da
   * selezione (viewRotation/underside) non la toccano, così ESC e resize
   * ritrovano la posa corrente invece di rifittare sul globale. */
  const poseRequest = useRef("");
  /** Ultima chiave-posa per cui si è già inquadrato: se non cambia, la camera
   * non si tocca (ESC/resize cambiano solo chiave-richiesta e angolazione). */
  const appliedPoseKey = useRef("");
  /** Underside della posa applicata: il limite polare segue questa, non la
   * prop del momento. A ESC la prop cade ma la posa resta sotto il target:
   * se il limite tornasse subito a π/2, il clamp sposterebbe la camera. */
  const appliedUnderside = useRef(false);
  const follow = sync?.follow ?? false;
  const director = useRef<{
    home: SocialHome;
    stops: ReturnType<typeof socialStops>;
  } | null>(null);
  // Regia social: parte dall'inquadratura attuale e ci ritorna alla fine del giro. L'inquadratura di
  // partenza si fissa una volta sola: se cambiano le scene a giro iniziato, la camera sta già volando.
  const home = useRef<SocialHome | null>(null);
  useEffect(() => {
    if (!orbit || !controls.current) {
      director.current = null;
      home.current = null;
      socialCaption.alpha = 0;
      return;
    }
    if (!home.current) {
      const target = controls.current.target;
      const offset = camera.position.clone().sub(target);
      const radius = Math.max(0.5, offset.length());
      home.current = {
        target: target.toArray() as [number, number, number],
        radius,
        polar: Math.min(1.2, Math.max(0.5, Math.acos(offset.y / radius))),
        azimuth: Math.atan2(offset.x, offset.z),
      };
    }
    director.current = {
      home: home.current,
      stops: socialStops(home.current, shots, hook),
    };
    restartSocialClock();
    invalidate();
  }, [orbit, shots, hook, camera, invalidate]);
  useEffect(() => {
    if (!follow) return;
    const apply = () => {
      const activeCamera = controls.current?.object;
      const { camera: remote } = useCustomerCamera.getState();
      if (
        !remote ||
        remote.projectId !== sync?.projectId ||
        remote.floorId !== sync?.floorId ||
        !controls.current ||
        !(activeCamera instanceof THREE.PerspectiveCamera)
      )
        return;
      activeCamera.position.fromArray(remote.position);
      activeCamera.fov = remote.fov;
      activeCamera.updateProjectionMatrix();
      controls.current.target.fromArray(remote.target);
      controls.current.update();
      invalidate();
    };
    apply();
    return useCustomerCamera.subscribe(apply);
  }, [follow, sync?.projectId, sync?.floorId, camera, invalidate]);
  const pressed = useRef(new Set<string>());
  useEffect(() => {
    const typing = (target: EventTarget | null) =>
      target instanceof HTMLElement &&
      (target.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    const down = (event: KeyboardEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        typing(event.target)
      )
        return;
      const shift = event.code === "ShiftLeft" || event.code === "ShiftRight";
      // Frecce solo in Vista interna: ruotano lo sguardo sull'asse verticale
      // (destra/sinistra) e verso il soffitto (su/giù), senza muovere la camera.
      const arrow = interiorId !== "" && event.code.startsWith("Arrow");
      if (!MOVE_CODES.has(event.code) && !shift && !arrow) return;
      if (!shift) {
        event.preventDefault();
        event.stopPropagation();
      }
      pressed.current.add(event.code);
      invalidate();
    };
    const up = (event: KeyboardEvent) => pressed.current.delete(event.code);
    const clear = () => pressed.current.clear();
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
    };
  }, [invalidate, interiorId]);
  const lastCutPosition = useRef(new THREE.Vector2(NaN, NaN));
  useEffect(() => {
    lastCutPosition.current.set(NaN, NaN);
    invalidate();
  }, [walls, rooms, top, cutaway, invalidate]);
  const initialized = useRef(false);
  const lastFitRequest = useRef("");
  const motion = useRef<{
    from: THREE.Vector3;
    to: THREE.Vector3;
    fromTarget: THREE.Vector3;
    target: THREE.Vector3;
    started: number;
  } | null>(null);
  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return;
    // F4: focused e fit restano quelli dell'editor (nessun reset all'ingresso);
    // le richieste arrivate in foto si ignorano e all'uscita, con la stessa
    // chiave, l'effect esce senza rifittare. Prima posa: fit comunque.
    if (holdFit && initialized.current) return;
    const remote = useCustomerCamera.getState().camera;
    if (
      follow &&
      remote?.projectId === sync?.projectId &&
      remote?.floorId === sync?.floorId
    )
      return;
    const selectedView = preserveView
      ? ""
      : `${viewRotation ?? ""}|${underside ?? false}|${interiorRoom?.id ?? ""}`;
    const request = `${sync?.projectId ?? ""}|${fitKey}|${top}|${selectedView}|${size.width}|${size.height}`;
    // Chiave-posa: progetto, fitKey, top e stanza interna esplicita (il refit
    // all'uscita dalla Vista interna resta: la chiave cambia). Niente size né
    // selectedView: come da chiave-richiesta solo per il guard qui sopra.
    const poseKey = `${sync?.projectId ?? ""}|${fitKey}|${top}|${interiorRoom?.id ?? ""}`;
    if (initialized.current && lastFitRequest.current === request) return;
    lastFitRequest.current = request;
    fitRequest.current = request;
    poseRequest.current = poseKey;
    if (initialized.current && appliedPoseKey.current === poseKey) return;
    appliedPoseKey.current = poseKey;
    appliedUnderside.current = !!underside;
    // Passando da 3D a 2D la vista 3D viene smontata: qui si riprende dal punto in
    // cui la si era lasciata invece di rifare l'inquadratura d'insieme.
    const saved = viewerCameraPose(poseKey);
    if (saved) {
      initialized.current = true;
      camera.position.fromArray(saved.position);
      camera.fov = saved.fov;
      camera.updateProjectionMatrix();
      camera.lookAt(new THREE.Vector3().fromArray(saved.target));
      if (controls.current) {
        controls.current.target.fromArray(saved.target);
        controls.current.update();
      }
      lastBroadcast.current = "";
      invalidate();
      return;
    }
    const base = frame.base ?? 0;
    const target = new THREE.Vector3(
      (frame.minX + frame.maxX) / 2,
      top ? base : base + (frame.height - base) * 0.32,
      (frame.minZ + frame.maxZ) / 2,
    );
    const direction = top
      ? new THREE.Vector3(0, 1, 0.0001)
      : viewRotation !== undefined
        ? new THREE.Vector3(
            0.45 * Math.cos(viewRotation) - Math.sin(viewRotation),
            underside ? -0.65 : 0.38,
            0.45 * Math.sin(viewRotation) + Math.cos(viewRotation),
          )
        : new THREE.Vector3(1, 0.72, 1.2);
    direction.normalize();
    const right = new THREE.Vector3()
      .crossVectors(new THREE.Vector3(0, 1, 0), direction)
      .normalize();
    const up = new THREE.Vector3().crossVectors(direction, right).normalize();
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const tanH = (tanV * size.width) / Math.max(1, size.height);
    let distance = 0.8;
    for (const x of [frame.minX, frame.maxX])
      for (const y of [base, frame.height])
        for (const z of [frame.minZ, frame.maxZ]) {
          const offset = new THREE.Vector3(x, y, z).sub(target);
          distance = Math.max(
            distance,
            offset.dot(direction) +
              Math.max(
                (Math.abs(offset.dot(right)) / tanH) * 1.12,
                (Math.abs(offset.dot(up)) / tanV) * 1.25,
              ),
          );
        }
    const destination = target.clone().addScaledVector(direction, distance * fitScale);
    if (interiorRoom) {
      const box = bounds(interiorRoom.polygon);
      const alongX = box.maxX - box.minX > box.maxY - box.minY;
      const point = alongX
        ? { x: box.minX + 0.4, y: (box.minY + box.maxY) / 2 }
        : { x: (box.minX + box.maxX) / 2, y: box.minY + 0.4 };
      const inside = pointInPolygon(point, interiorRoom.polygon)
        ? point
        : interiorRoom.centroid;
      const eye = Math.min(
        1.6,
        (interiorRoom.ceilingHeightM ?? interiorRoom.heightM) - 0.3,
      );
      destination.set(inside.x, eye, inside.y);
      target.set(
        alongX ? box.maxX - 0.4 : inside.x,
        Math.max(
          eye,
          (interiorRoom.ceilingHeightM ?? interiorRoom.heightM) - 0.5,
        ),
        alongX ? inside.y : box.maxY - 0.4,
      );
    }
    if (
      animate &&
      initialized.current &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      controls.current
    ) {
      motion.current = {
        from: camera.position.clone(),
        to: destination,
        fromTarget: controls.current.target.clone(),
        target,
        started: performance.now(),
      };
      controls.current.enabled = false;
      invalidate();
      return;
    }
    initialized.current = true;
    camera.position.copy(destination);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    if (controls.current) {
      controls.current.target.copy(target);
      controls.current.update();
    }
    invalidate();
  }, [
    camera,
    frame.minX,
    frame.maxX,
    frame.minZ,
    frame.maxZ,
    frame.height,
    frame.base,
    size.width,
    size.height,
    top,
    viewRotation,
    underside,
    fitKey,
    fitScale,
    invalidate,
    animate,
    follow,
    sync?.projectId,
    sync?.floorId,
    interiorRoom,
    preserveView,
    holdFit,
  ]);
  // Vista interna: lo sguardo riparte da dove punta già la camera (che dopo il
  // fit guarda il fondo stanza) invece di saltare a yaw/pitch nulli.
  useEffect(() => {
    drag.current = null;
    const canvas = gl.domElement;
    if (!interiorId) {
      canvas.style.cursor = "";
      return;
    }
    const euler = new THREE.Euler().setFromQuaternion(camera.quaternion, "YXZ");
    look.current = { yaw: euler.y, pitch: euler.x };
    canvas.style.cursor = "grab";
    return () => {
      canvas.style.cursor = "";
    };
  }, [interiorId, camera, gl]);
  // Solo in Vista interna il tasto sinistro è dello sguardo: l'orbita è spenta.
  useEffect(() => {
    drag.current = null;
    touches.current.clear();
    pinch.current = 0;
    if (!interiorId) return;
    const canvas = gl.domElement;
    const distance = () => {
      const [a, b] = [...touches.current.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const walk = (metres: number) => {
      const [x, y, z] = interiorForward(look.current);
      camera.position.addScaledVector(new THREE.Vector3(x, y, z), metres);
      controls.current?.target.set(
        camera.position.x + x * 2,
        camera.position.y + y * 2,
        camera.position.z + z * 2,
      );
      invalidate();
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      touches.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
      if (touches.current.size > 1) {
        // Due dita: pizzicare cammina, lo sguardo resta fermo.
        drag.current = null;
        pinch.current = distance();
        return;
      }
      drag.current = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
      };
    };
    const move = (event: PointerEvent) => {
      if (!touches.current.has(event.pointerId)) return;
      touches.current.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
      if (touches.current.size > 1) {
        const next = distance();
        if (pinch.current > 0)
          walk(Math.max(-0.25, Math.min(0.25, (next - pinch.current) * 0.01)));
        pinch.current = next;
        return;
      }
      const current = drag.current;
      if (!current || current.id !== event.pointerId) return;
      look.current = interiorLookFromDrag(
        look.current,
        event.clientX - current.x,
        event.clientY - current.y,
      );
      current.x = event.clientX;
      current.y = event.clientY;
      invalidate();
    };
    const up = (event: PointerEvent) => {
      touches.current.delete(event.pointerId);
      pinch.current = touches.current.size > 1 ? distance() : 0;
      if (touches.current.size === 0) {
        drag.current = null;
        canvas.style.cursor = "grab";
        return;
      }
      // Resta un dito: riparte lo sguardo senza saltare alla posizione vecchia.
      const [id, point] = [...touches.current.entries()][0];
      drag.current = { id, x: point.x, y: point.y };
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    return () => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
      drag.current = null;
      touches.current.clear();
    };
  }, [interiorId, camera, gl, invalidate]);
  // Rotella in Vista interna: avanti/indietro lungo lo sguardo (shift = più veloce).
  useEffect(() => {
    if (!interiorId) return;
    const canvas = gl.domElement;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const step =
        Math.min(4, Math.max(-4, event.deltaY)) *
        0.02 *
        (event.shiftKey ? 3 : 1);
      const [x, y, z] = interiorForward(look.current);
      camera.position.addScaledVector(new THREE.Vector3(x, y, z), -step);
      controls.current?.target.set(
        camera.position.x + x * 2,
        camera.position.y + y * 2,
        camera.position.z + z * 2,
      );
      invalidate();
    };
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => canvas.removeEventListener("wheel", wheel);
  }, [interiorId, camera, gl, invalidate]);
  useFrame((_, delta) => {
    // frameloop "demand": la regia social chiede un nuovo fotogramma finché è attiva.
    if (orbit && director.current && controls.current) {
      const { stops } = director.current;
      const view = sampleSocialStops(stops, socialTime());
      const [x, y, z] = view.target;
      const flat = Math.sin(view.polar) * view.radius;
      camera.position.set(
        x + flat * Math.sin(view.azimuth),
        y + Math.cos(view.polar) * view.radius,
        z + flat * Math.cos(view.azimuth),
      );
      controls.current.target.set(x, y, z);
      controls.current.update();
      socialCaption.text = view.label;
      socialCaption.alpha = view.alpha;
      socialCaption.age = view.age;
      invalidate();
    }
    if (
      !follow &&
      !motion.current &&
      controls.current &&
      pressed.current.size > 0 &&
      camera instanceof THREE.PerspectiveCamera
    ) {
      const keys = pressed.current;
      const speed = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 7 : 2.5;
      const offset = cameraMoveVector(
        camera,
        controls.current.target,
        {
          forward: keys.has("KeyW"),
          back: keys.has("KeyS"),
          left: keys.has("KeyA"),
          right: keys.has("KeyD"),
          up: keys.has("KeyQ"),
          down: keys.has("KeyE"),
        },
        Math.min(delta, 0.1) * speed,
      );
      if (offset.lengthSq() > 0) {
        camera.position.add(offset);
        controls.current.target.add(offset);
        controls.current.update();
        invalidate();
      }
    }
    if (motion.current && controls.current) {
      const m = motion.current;
      const t = Math.min(1, (performance.now() - m.started) / 1200);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      camera.position.lerpVectors(m.from, m.to, eased);
      controls.current.target.lerpVectors(m.fromTarget, m.target, eased);
      camera.lookAt(controls.current.target);
      controls.current.update();
      invalidate();
      if (t >= 1) {
        motion.current = null;
        controls.current.enabled = true;
        // Fine volo in Vista interna: lo sguardo riparte da dove è arrivata la camera.
        if (interiorRoom) {
          const euler = new THREE.Euler().setFromQuaternion(
            camera.quaternion,
            "YXZ",
          );
          look.current = { yaw: euler.y, pitch: euler.x };
        }
      }
    }
    // Vista interna: lo sguardo segue il trascinamento e il target resta davanti
    // alla camera, così WASD/Q-E continuano a muoversi nella stanza.
    if (interiorRoom && !motion.current && controls.current) {
      // La prop disattiva l'orbita, ma il volo di fine animazione la riaccende.
      controls.current.enabled = false;
      // Frecce: rotazione sull'asse verticale della camera, senza spostarla.
      const keys = pressed.current;
      const turn = 1.8 * Math.min(delta, 0.1);
      if (
        keys.has("ArrowLeft") ||
        keys.has("ArrowRight") ||
        keys.has("ArrowUp") ||
        keys.has("ArrowDown")
      ) {
        look.current = {
          yaw:
            look.current.yaw +
            (keys.has("ArrowLeft") ? turn : 0) -
            (keys.has("ArrowRight") ? turn : 0),
          pitch: Math.min(
            INTERIOR_PITCH_LIMIT,
            Math.max(
              -INTERIOR_PITCH_LIMIT,
              look.current.pitch +
                (keys.has("ArrowUp") ? turn : 0) -
                (keys.has("ArrowDown") ? turn : 0),
            ),
          ),
        };
        invalidate();
      }
      camera.quaternion.setFromEuler(
        new THREE.Euler(look.current.pitch, look.current.yaw, 0, "YXZ"),
      );
      const [lookX, lookY, lookZ] = interiorForward(look.current);
      controls.current.target.set(
        camera.position.x + lookX * 2,
        camera.position.y + lookY * 2,
        camera.position.z + lookZ * 2,
      );
    }
    if (controls.current && camera instanceof THREE.PerspectiveCamera) {
      const position = camera.position.toArray() as [number, number, number];
      const target = controls.current.target.toArray() as [
        number,
        number,
        number,
      ];
      // La vista 3D sopravvive al passaggio in 2D e torna esattamente com'era.
      if (!follow)
        rememberViewerCameraPose({
          key: poseRequest.current,
          position,
          target,
          fov: camera.fov,
        });
      // Ogni fotogramma, senza limiti: la Vista Cliente segue alla stessa
      // frequenza dello schermo dell'operatore, non a 30 fotogrammi al secondo.
      if (sync && !follow) {
        const value = [
          sync.projectId,
          sync.floorId,
          ...position.map((n) => n.toFixed(5)),
          ...target.map((n) => n.toFixed(5)),
          camera.fov,
          top,
        ].join("|");
        if (value !== lastBroadcast.current) {
          lastBroadcast.current = value;
          useCustomerCamera.setState({
            camera: {
              projectId: sync.projectId,
              floorId: sync.floorId,
              position,
              target,
              fov: camera.fov,
              top,
            },
          });
        }
      }
    }
    if (
      lastCutPosition.current.x === camera.position.x &&
      lastCutPosition.current.y === camera.position.z
    )
      return;
    lastCutPosition.current.set(camera.position.x, camera.position.z);
    const ids = cutaway
      ? cameraCutWalls(
          walls,
          rooms,
          camera.position,
          follow ? (useCustomerCamera.getState().camera?.top ?? top) : top,
        )
      : new Set<string>();
    const key = [...ids].join("|");
    if (previous.current !== key) {
      previous.current = key;
      onCutWalls(ids);
    }
  });
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enabled={!follow && !orbit && !interiorRoom}
      enableDamping
      dampingFactor={0.12}
      rotateSpeed={0.40}
      panSpeed={0.55}
      minDistance={0.2}
      maxDistance={2000}
      maxPolarAngle={
        interiorRoom || underside || appliedUnderside.current || orbit
          ? Math.PI * 0.85
          : Math.PI / 2 - 0.03
      }
      screenSpacePanning
      mouseButtons={
        sketch
          ? {
              LEFT: sketch === "pan" ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE,
              MIDDLE: THREE.MOUSE.ROTATE,
              RIGHT: THREE.MOUSE.PAN,
            }
          : undefined
      }
    />
  );
}
