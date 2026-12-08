import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  EYE_M,
  clamp,
  ratioLabel,
  realScale,
  recenter,
  roomWorldTarget,
  snapTurn,
  teleport,
  type GuideRoom,
  type Pose,
} from "./vr-scale";

export type VrMode = "table" | "real";
export type GroupKind = "walls" | "ducts" | "terminals" | "radiators";

export type HudGroup = { kind: GroupKind; label: string; visible: boolean };
export type HudRoom = { id: string; name: string };

export type Hud = {
  status: "loading" | "ready" | "error";
  progress: number;
  inSession: boolean;
  supported: boolean | null;
  mode: VrMode;
  ratio: string;
  grid: boolean;
  menuOpen: boolean;
  groups: HudGroup[];
  error: string;
  /** Guida remota: interruttore, canale vivo, link scaduto, stanze, ultima tappa. */
  guideOn: boolean;
  guideActive: boolean;
  expired: boolean;
  rooms: HudRoom[];
  guideRoom: string;
  toast: string;
};

export type VrApi = {
  enter(): Promise<void>;
  leave(): Promise<void>;
  setMode(mode: VrMode): void;
  toggleMode(): void;
  toggleGrid(): void;
  toggleGroup(kind: GroupKind): void;
  recenter(): void;
  snap(direction: 1 | -1): void;
  teleportToCenter(): void;
  toggleGuide(): void;
  dispose(): void;
};

const PEDESTAL_M = 0.72;
const TABLE_DISTANCE_M = 0.95;
const REAL_MARGIN_M = 1.6;
const MAX_TELEPORT_M = 7;
const ROOM_M = 16;

const ARC_SPEED = 5;
const ARC_TIME = 1.2;
const ARC_STEPS = 36;

const ROW_M = 0.023;
const GAP_M = 0.006;
const PANEL_W_M = 0.18;

const COLORS = {
  accent: 0x4f8cff,
  panel: 0x101a2b,
};

/** Cadenza del poll della guida remota (contratto: ~1 s). */
const GUIDE_POLL_MS = 1000;
const UP = new THREE.Vector3(0, 1, 0);

const GROUP_RULES: { kind: GroupKind; label: string; test: RegExp }[] = [
  { kind: "walls", label: "Muri", test: /muro|parete|wall/i },
  { kind: "ducts", label: "Canali", test: /canale|canal|duct|tubo/i },
  {
    kind: "terminals",
    label: "Bocchette",
    test: /bocchetta|diffusore|terminal|griglia/i,
  },
  { kind: "radiators", label: "Radiatori", test: /radiatore|radiator/i },
];

type Hand = {
  controller: THREE.XRTargetRaySpace;
  grip: THREE.XRGripSpace;
  model: THREE.Group;
  arc: THREE.Line;
  arcGeo: THREE.BufferGeometry;
  arcPoints: THREE.Vector3[];
  handedness: XRHandedness | null;
  input: XRInputSource | null;
  aim: { point: THREE.Vector3; valid: boolean } | null;
  hover: THREE.Mesh | null;
  menuPressed: boolean;
  turnHeld: boolean;
};

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

function shownInScene(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent)
    if (!node.visible) return false;
  return true;
}

function pulse(hand: Hand, value: number, ms: number) {
  const actuators = hand.input?.gamepad?.hapticActuators as
    (GamepadHapticActuator[] | undefined) | undefined;
  const actuator = actuators?.[0];
  if (!actuator || typeof actuator.pulse !== "function") return;
  try {
    void actuator.pulse(value, ms).catch(() => {});
  } catch {
    // Implementazioni che non restituiscono una Promise: nessun feedback.
  }
}

function makeLabelTexture(text: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#16233a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = "#3c6dff";
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
  ctx.fillStyle = "#e8f0ff";
  ctx.font = "600 44px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function disposeObject(root: THREE.Object3D) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material as
      THREE.Material | THREE.Material[] | undefined;
    for (const item of Array.isArray(material) ? material : [material]) {
      if (!item) continue;
      (item as THREE.MeshBasicMaterial).map?.dispose();
      item.dispose();
    }
  });
}

function isAncestor(parent: THREE.Object3D, child: THREE.Object3D): boolean {
  for (let node = child.parent; node; node = node.parent)
    if (node === parent) return true;
  return false;
}

/**
 * Scena WebXR da videogioco: il GLB del link AR (già un plastico da 1 m) sta su
 * un piedistallo; la modalità «1:1» lo porta a misura d'uomo. Tutto il contenuto
 * vive in un gruppo `world` che si sposta sotto i piedi: teletrasporto, rotazione
 * a scatti e recenter toccano solo lui. Nessun asset esterno: three + esempi.
 */
export function createVrScene(
  container: HTMLDivElement,
  token: string,
  onHud: (hud: Hud) => void,
  /** Stanza 1:1: niente normalizzazione a plastico, si entra dentro. */
  room = false,
): VrApi {
  try {
    return buildScene(container, token, onHud, room);
  } catch {
    onHud({
      ...initialHud(room),
      status: "error",
      error:
        "WebGL non disponibile: aggiorna il browser o abilita l'accelerazione hardware.",
    });
    return STUB;
  }
}

const STUB: VrApi = {
  enter: async () => {},
  leave: async () => {},
  setMode: () => {},
  toggleMode: () => {},
  toggleGrid: () => {},
  toggleGroup: () => {},
  recenter: () => {},
  snap: () => {},
  teleportToCenter: () => {},
  toggleGuide: () => {},
  dispose: () => {},
};

function initialHud(room = false): Hud {
  return {
    status: "loading",
    progress: 0,
    inSession: false,
    supported: null,
    mode: room ? "real" : "table",
    ratio: room ? "1:1" : "1:12",
    grid: !room,
    menuOpen: false,
    groups: [],
    error: "",
    guideOn: true,
    guideActive: false,
    expired: false,
    rooms: [],
    guideRoom: "",
    toast: "",
  };
}

function buildScene(
  container: HTMLDivElement,
  token: string,
  onHud: (hud: Hud) => void,
  room: boolean,
): VrApi {
  const hud = initialHud(room);
  const notify = () => {
    if (!alive) return;
    onHud({ ...hud, groups: hud.groups.map((group) => ({ ...group })) });
  };
  let alive = true;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.xr.enabled = true;
  try {
    renderer.xr.setFoveation(1);
  } catch {
    // Visori senza foveation: si continua a piena risoluzione.
  }
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b111b);
  const pmrem = new THREE.PMREMGenerator(renderer);
  try {
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
  } catch {
    // Ambiente procedurale non disponibile: restano le luci dirette.
  }
  pmrem.dispose();

  scene.add(new THREE.HemisphereLight(0xdfefff, 0x202b3a, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.1);
  sun.position.set(3, 7, 4);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbcd4ff, 0.7);
  fill.position.set(-4, 3, -5);
  scene.add(fill);

  const camera = new THREE.PerspectiveCamera(
    55,
    container.clientWidth / Math.max(1, container.clientHeight),
    0.02,
    300,
  );
  camera.position.set(0, 1.6, 0);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxDistance = 40;
  controls.minDistance = 0.35;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.target.set(0, 0.6, -1);

  /** Il plastico normalizzato sta in 1 m: la distanza cresce col FOV invece di essere fissa. */
  const tableDistance = () =>
    Math.max(
      TABLE_DISTANCE_M,
      ((0.5 / Math.tan((camera.fov * Math.PI) / 360)) * 1.6) /
        Math.min(1, camera.aspect),
    );

  const world = new THREE.Group();
  scene.add(world);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_M, ROOM_M),
    new THREE.MeshStandardMaterial({ color: 0x141b26, roughness: 0.95 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.01;
  world.add(floor);

  const grid = new THREE.GridHelper(ROOM_M, 48, 0x3d6597, 0x22303f);
  grid.position.y = 0.002;
  world.add(grid);

  const pedestal = new THREE.Group();
  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.72, PEDESTAL_M, 40),
    new THREE.MeshStandardMaterial({ color: 0x1b2637, roughness: 0.55 }),
  );
  column.position.y = PEDESTAL_M / 2;
  pedestal.add(column);
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.66, 0.66, 0.03, 40),
    new THREE.MeshStandardMaterial({
      color: 0x2c3d55,
      roughness: 0.35,
      metalness: 0.2,
    }),
  );
  cap.position.y = PEDESTAL_M;
  pedestal.add(cap);
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.68, 0.72, 64),
    new THREE.MeshBasicMaterial({
      color: COLORS.accent,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    }),
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = PEDESTAL_M + 0.016;
  pedestal.add(halo);
  world.add(pedestal);

  const modelPivot = new THREE.Group();
  const normalised = new THREE.Group();
  modelPivot.add(normalised);
  world.add(modelPivot);

  let modelRadius = 0.5;
  let floorScale = 12;
  /** Ingombro della stanza rispetto al suo centro: il teletrasporto resta dentro. */
  const roomBounds = {
    minX: -1,
    maxX: 1,
    minZ: -1,
    maxZ: 1,
  };
  /** Normalizzazione applicata al GLB sotto `modelPivot`: p → k·p + shift. */
  let normalK = 1;
  const normalShift = new THREE.Vector3();

  const pose: Pose = { x: 0, y: 0, z: -tableDistance(), yaw: 0 };
  const applyPose = (next: Pose) => {
    pose.x = next.x;
    pose.y = next.y;
    pose.z = next.z;
    pose.yaw = next.yaw;
    world.position.set(pose.x, pose.y, pose.z);
    world.rotation.set(0, pose.yaw, 0);
    if (!hud.inSession)
      controls.target.set(
        pose.x,
        pose.y + (hud.mode === "table" ? 0.8 : 1.2),
        pose.z,
      );
  };

  const groups = new Map<GroupKind, THREE.Object3D[]>();
  const hidden = new Map<GroupKind, boolean>();

  const setGrid = (on: boolean) => {
    hud.grid = on;
    grid.visible = on;
    notify();
  };

  const applyMode = () => {
    hud.ratio = room
      ? "1:1"
      : hud.mode === "table"
        ? ratioLabel(floorScale)
        : "1:1";
    modelPivot.scale.setScalar(
      room ? 1 : hud.mode === "table" ? 1 : floorScale,
    );
    modelPivot.position.y = room ? 0 : hud.mode === "table" ? PEDESTAL_M : 0;
    pedestal.visible = !room && hud.mode === "table";
    if (!room) modelRadius = 0.5 * (hud.mode === "table" ? 1 : floorScale);
    setGrid(!room && hud.mode === "table");
  };

  const recenterNow = () => {
    if (room) {
      // Dentro la stanza: il pavimento del modello sta sotto i piedi.
      applyPose({ x: 0, y: floorY(), z: 0, yaw: 0 });
      return;
    }
    const head = activeCamera().getWorldPosition(tmpA);
    const distance =
      hud.mode === "table" ? tableDistance() : modelRadius + REAL_MARGIN_M;
    applyPose(
      recenter({ x: head.x, y: floorY(), z: head.z }, heading(), distance),
    );
  };

  const flash = (peak: number, ms: number) => {
    fadePeak = peak;
    fadeStart = performance.now();
    fadeDur = ms;
  };

  const toggleMode = () => {
    if (room) return;
    hud.mode = hud.mode === "table" ? "real" : "table";
    applyMode();
    recenterNow();
    rebuildMenu();
    notify();
  };

  const toggleGroup = (kind: GroupKind) => {
    const list = groups.get(kind);
    if (!list) return;
    const visible = hidden.get(kind) ?? true;
    hidden.set(kind, !visible);
    for (const object of list) object.visible = !visible;
    hud.groups = hud.groups.map((group) =>
      group.kind === kind ? { ...group, visible: !visible } : group,
    );
    rebuildMenu();
    notify();
  };

  const teleportToCenter = () => {
    flash(0.9, 380);
    const head = activeCamera().getWorldPosition(tmpA);
    applyPose(
      teleport(
        pose,
        { x: head.x, y: floorY(), z: head.z },
        { x: pose.x, y: pose.y, z: pose.z },
      ),
    );
  };

  const snap = (direction: 1 | -1) => {
    flash(0.55, 220);
    const head = activeCamera().getWorldPosition(tmpA);
    applyPose(snapTurn(pose, { x: head.x, y: floorY(), z: head.z }, direction));
  };

  // ---- Guida remota: il PC sceglie la stanza, il visore la raggiunge -------

  let guideRooms: GuideRoom[] = [];
  let guideVersion = -1;
  let guideTimer: ReturnType<typeof setInterval> | null = null;
  let guideBusy = false;
  let infoBusy = false;
  let infoLoaded = false;
  let guideExpired = false;
  let pendingRoom = "";
  let pendingLabel = "";
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const showToast = (text: string) => {
    hud.toast = text;
    notify();
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      hud.toast = "";
      notify();
    }, 4500);
  };

  function expireLink() {
    if (guideExpired) return;
    guideExpired = true;
    stopGuide();
    hud.expired = true;
    hud.guideActive = false;
    hud.guideRoom = "";
    notify();
    showToast("Link scaduto");
  }

  /** Porta la stanza richiesta sotto i piedi (1:1) o davanti al plastico (tavolo). */
  function focusRoom(room: GuideRoom, label: string) {
    const name = label || room.name;
    if (hud.status !== "ready") {
      pendingRoom = room.id;
      pendingLabel = name;
      return;
    }
    flash(0.95, 420);
    const scale = hud.mode === "table" ? 1 : floorScale;
    const pivotY = hud.mode === "table" ? PEDESTAL_M : 0;
    // Il GLB sta sotto `normalised` (p → k·p + shift) e `modelPivot` (scala+h).
    const shift = normalShift
      .clone()
      .multiplyScalar(scale)
      .add(new THREE.Vector3(0, pivotY, 0))
      .applyAxisAngle(UP, pose.yaw);
    const target = roomWorldTarget(
      room,
      { x: pose.x + shift.x, y: pose.y + shift.y, z: pose.z + shift.z },
      scale * normalK,
      pose.yaw,
    );
    const head = activeCamera().getWorldPosition(new THREE.Vector3());
    if (hud.mode === "table") {
      // Il piano del plastico resta alla sua quota: si sposta solo in orizzontale.
      const yaw = heading();
      applyPose(
        teleport(
          pose,
          {
            x: head.x - Math.sin(yaw) * tableDistance(),
            y: target.y,
            z: head.z - Math.cos(yaw) * tableDistance(),
          },
          target,
        ),
      );
    } else {
      applyPose(teleport(pose, { x: head.x, y: floorY(), z: head.z }, target));
    }
    hud.guideRoom = name;
    showToast(`Ti porto in ${name}`);
  }

  function parseRooms(value: unknown): GuideRoom[] {
    if (!Array.isArray(value)) return [];
    const rooms: GuideRoom[] = [];
    for (const raw of value.slice(0, 200)) {
      const room = raw as Partial<GuideRoom> | null;
      if (!room || typeof room.id !== "string" || typeof room.name !== "string")
        continue;
      if (!Number.isFinite(room.x) || !Number.isFinite(room.z)) continue;
      rooms.push({
        id: room.id,
        name: room.name,
        x: room.x as number,
        z: room.z as number,
      });
    }
    return rooms;
  }

  async function loadInfo() {
    if (infoBusy || guideExpired) return;
    infoBusy = true;
    try {
      const response = await fetch(`/api/vr/${token}/info`, {
        cache: "no-store",
      });
      if (response.status === 404) return expireLink();
      if (!response.ok) return;
      const body = (await response.json()) as { rooms?: unknown };
      guideRooms = parseRooms(body.rooms);
      infoLoaded = true;
      hud.rooms = guideRooms.map((room) => ({ id: room.id, name: room.name }));
      if (!hud.guideActive) hud.guideActive = true;
      notify();
    } catch {
      // Rete assente: riprova al giro successivo del poll.
    } finally {
      infoBusy = false;
    }
  }

  async function pollGuide() {
    if (guideBusy || guideExpired || document.hidden) return;
    if (!infoLoaded) {
      void loadInfo();
      return;
    }
    guideBusy = true;
    try {
      const response = await fetch(`/api/vr/${token}/guide`, {
        cache: "no-store",
      });
      if (response.status === 404) return expireLink();
      if (!response.ok) return;
      const body = (await response.json()) as {
        version?: number;
        roomId?: string | null;
        label?: string;
      };
      if (typeof body.version !== "number") return;
      if (!hud.guideActive) {
        hud.guideActive = true;
        notify();
      }
      if (body.version === guideVersion) return;
      guideVersion = body.version;
      if (!hud.guideOn || !body.roomId) return;
      const room = guideRooms.find((item) => item.id === body.roomId);
      if (room) focusRoom(room, body.label || room.name);
    } catch {
      // Rete assente: si riprova al giro successivo.
    } finally {
      guideBusy = false;
    }
  }

  function startGuide() {
    if (room || guideTimer || guideExpired) return;
    guideTimer = setInterval(() => void pollGuide(), GUIDE_POLL_MS);
    void pollGuide();
  }

  function stopGuide() {
    if (guideTimer) clearInterval(guideTimer);
    guideTimer = null;
  }

  const toggleGuide = () => {
    hud.guideOn = !hud.guideOn;
    rebuildMenu();
    notify();
  };

  // ---- Puntatori e teletrasporto -----------------------------------------

  const raycaster = new THREE.Raycaster();
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(0.09, 0.13, 40),
    new THREE.MeshBasicMaterial({
      color: COLORS.accent,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  marker.rotation.x = -Math.PI / 2;
  marker.visible = false;
  scene.add(marker);
  const markerDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.035, 24),
    new THREE.MeshBasicMaterial({
      color: COLORS.accent,
      transparent: true,
      opacity: 0.6,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  marker.add(markerDot);
  markerDot.rotation.x = Math.PI / 2;
  markerDot.position.z = 0.001;

  function walkable(
    object: THREE.Object3D,
    face: THREE.Face | null | undefined,
  ): boolean {
    if (object === floor) return true;
    if (!face || !shownInScene(object)) return false;
    tmpN.copy(face.normal).transformDirection(object.matrixWorld);
    return tmpN.y > 0.55;
  }

  function closestHit(far: number): THREE.Intersection | null {
    raycaster.far = far;
    const candidates = raycaster.intersectObject(floor, false);
    if (hud.mode === "real")
      candidates.push(...raycaster.intersectObject(modelPivot, true));
    let best: THREE.Intersection | null = null;
    for (const hit of candidates) {
      if (!(hit.object as THREE.Mesh).isMesh) continue;
      if (!walkable(hit.object, hit.face)) continue;
      if (!best || hit.distance < best.distance) best = hit;
    }
    // Dentro una stanza non si esce dalle pareti: il raggio vale solo sul pavimento.
    if (best && room) {
      const dx = best.point.x - pose.x;
      const dz = best.point.z - pose.z;
      if (
        dx < roomBounds.minX ||
        dx > roomBounds.maxX ||
        dz < roomBounds.minZ ||
        dz > roomBounds.maxZ
      )
        return null;
    }
    return best;
  }

  function updateAim(hand: Hand) {
    const origin = hand.controller.getWorldPosition(new THREE.Vector3());
    const forward = new THREE.Vector3()
      .copy(hand.controller.getWorldDirection(tmpB))
      .negate();
    const positions = hand.arcGeo.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    const array = positions.array as Float32Array;
    const head = new THREE.Vector3().copy(
      activeCamera().getWorldPosition(tmpN),
    );
    const feetY = floorY();

    let count = 0;
    let hit: THREE.Intersection | null = null;
    const previous = hand.arcPoints[0].copy(origin);
    for (let i = 0; i <= ARC_STEPS; i++) {
      const t = (i / ARC_STEPS) * ARC_TIME;
      const point = hand.arcPoints[i];
      point.set(
        origin.x + forward.x * ARC_SPEED * t,
        origin.y + forward.y * ARC_SPEED * t - 0.5 * 9.8 * t * t,
        origin.z + forward.z * ARC_SPEED * t,
      );
      array[count * 3] = point.x;
      array[count * 3 + 1] = point.y;
      array[count * 3 + 2] = point.z;
      count++;

      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      const dz = point.z - previous.z;
      const length = Math.hypot(dx, dy, dz);
      if (length > 0) {
        raycaster.set(
          previous,
          new THREE.Vector3(dx / length, dy / length, dz / length),
        );
        const found = closestHit(length);
        if (found) {
          hit = found;
          array[count * 3 - 3] = found.point.x;
          array[count * 3 - 2] = found.point.y;
          array[count * 3 - 1] = found.point.z;
          break;
        }
      }
      previous.copy(point);
      if (point.y < feetY - 0.6) break;
      if (Math.hypot(point.x - head.x, point.z - head.z) > MAX_TELEPORT_M)
        break;
    }
    positions.needsUpdate = true;
    hand.arcGeo.setDrawRange(0, count);

    const point = hit?.point ?? null;
    hand.aim = point
      ? {
          point: point.clone(),
          valid:
            Math.hypot(point.x - head.x, point.z - head.z) <= MAX_TELEPORT_M &&
            point.y > feetY - 0.4,
        }
      : null;
    return hand.aim;
  }

  // ---- Controller XR ------------------------------------------------------

  const hands: Hand[] = [];
  const menuRoot = new THREE.Group();
  menuRoot.visible = false;
  menuRoot.position.set(0, 0.05, 0.03);
  menuRoot.rotation.x = -Math.PI / 2.6;
  let menuButtons: THREE.Mesh[] = [];
  let menuHost: Hand | null = null;

  function attachMenu(hand: Hand) {
    if (menuHost) menuHost.grip.remove(menuRoot);
    menuHost = hand;
    hand.grip.add(menuRoot);
  }

  function detachMenu(hand: Hand) {
    if (menuHost !== hand) return;
    hand.grip.remove(menuRoot);
    menuHost = null;
    hud.menuOpen = false;
    menuRoot.visible = false;
    notify();
  }

  function setMenu(open: boolean) {
    if (open && !menuHost) return;
    hud.menuOpen = open;
    menuRoot.visible = open;
    if (!open) for (const hand of hands) hand.hover = null;
    notify();
  }

  function menuAction(action: string) {
    if (action === "recenter") recenterNow();
    else if (action === "mode") toggleMode();
    else if (action === "grid") setGrid(!hud.grid);
    else if (action === "guide") toggleGuide();
    else if (action === "exit") void leaveSession();
    else if (action.startsWith("group:"))
      toggleGroup(action.slice(6) as GroupKind);
  }

  function rebuildMenu() {
    for (const child of [...menuRoot.children]) {
      menuRoot.remove(child);
      disposeObject(child);
    }
    for (const hand of hands) hand.hover = null;

    const rows: { label: string; action: string }[] = [
      { label: "Recenter", action: "recenter" },
      ...(room
        ? []
        : [
            {
              label: hud.mode === "table" ? "Scala 1:1" : "Torna al tavolo",
              action: "mode",
            },
          ]),
      { label: hud.grid ? "Griglia: sì" : "Griglia: no", action: "grid" },
      ...(room
        ? []
        : [
            {
              label: hud.guideOn ? "Guida remota: ON" : "Guida remota: OFF",
              action: "guide",
            },
          ]),
      ...hud.groups.map((group) => ({
        label: `${group.label}: ${group.visible ? "sì" : "no"}`,
        action: `group:${group.kind}`,
      })),
      { label: "Esci dalla VR", action: "exit" },
    ];

    const height = rows.length * ROW_M + (rows.length - 1) * GAP_M;
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(PANEL_W_M + 0.014, height + 0.014),
      new THREE.MeshBasicMaterial({
        color: COLORS.panel,
        transparent: true,
        opacity: 0.94,
      }),
    );
    panel.position.z = -0.001;
    menuRoot.add(panel);

    menuButtons = rows.map((row, index) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(PANEL_W_M, ROW_M),
        new THREE.MeshBasicMaterial({ map: makeLabelTexture(row.label) }),
      );
      mesh.position.set(
        0,
        height / 2 - ROW_M / 2 - index * (ROW_M + GAP_M),
        0.001,
      );
      mesh.userData.action = row.action;
      menuRoot.add(mesh);
      return mesh;
    });
  }

  function makeHandModel(): THREE.Group {
    const group = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.015, 0.075, 6, 12),
      new THREE.MeshStandardMaterial({
        color: 0xdfe9ff,
        roughness: 0.35,
        metalness: 0.15,
        emissive: 0x1b2b4a,
        emissiveIntensity: 0.8,
      }),
    );
    body.rotation.x = Math.PI / 2;
    body.position.z = -0.035;
    group.add(body);
    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.011, 12, 10),
      new THREE.MeshBasicMaterial({ color: COLORS.accent }),
    );
    tip.position.z = -0.083;
    group.add(tip);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.02, 0.0035, 8, 20),
      new THREE.MeshBasicMaterial({ color: COLORS.accent }),
    );
    ring.rotation.x = Math.PI / 2;
    group.add(ring);
    return group;
  }

  function createHand(index: number): Hand {
    const controller = renderer.xr.getController(index);
    const grip = renderer.xr.getControllerGrip(index);
    scene.add(controller);
    scene.add(grip);
    const model = makeHandModel();
    grip.add(model);

    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(new Float32Array((ARC_STEPS + 1) * 3), 3),
    );
    arcGeo.setDrawRange(0, 0);
    const arc = new THREE.Line(
      arcGeo,
      new THREE.LineBasicMaterial({ color: COLORS.accent }),
    );
    arc.frustumCulled = false;
    arc.visible = false;
    scene.add(arc);

    const hand: Hand = {
      controller,
      grip,
      model,
      arc,
      arcGeo,
      arcPoints: Array.from(
        { length: ARC_STEPS + 1 },
        () => new THREE.Vector3(),
      ),
      handedness: null,
      input: null,
      aim: null,
      hover: null,
      menuPressed: false,
      turnHeld: false,
    };
    hands.push(hand);

    controller.addEventListener("connected", (event) => {
      hand.input = event.data;
      hand.handedness = event.data.handedness;
      model.visible = true;
      if (event.data.handedness === "left") attachMenu(hand);
    });
    controller.addEventListener("disconnected", () => {
      hand.input = null;
      hand.handedness = null;
      hand.aim = null;
      hand.hover = null;
      arc.visible = false;
      model.visible = false;
      detachMenu(hand);
    });
    controller.addEventListener("selectstart", () => {
      if (!renderer.xr.isPresenting) return;
      if (hud.menuOpen && hand.hover) {
        pulse(hand, 0.65, 45);
        const action = hand.hover.userData.action as string | undefined;
        if (action) menuAction(action);
        return;
      }
      if (hand.aim?.valid) {
        pulse(hand, 0.5, 35);
        flash(0.95, 400);
        const head = activeCamera().getWorldPosition(tmpA);
        applyPose(
          teleport(pose, { x: head.x, y: floorY(), z: head.z }, hand.aim.point),
        );
      }
    });
    return hand;
  }
  createHand(0);
  createHand(1);

  function updateMenuHover(hand: Hand): THREE.Intersection | null {
    if (!hud.menuOpen || !menuButtons.length || hand === menuHost) {
      hand.hover = null;
      return null;
    }
    const origin = hand.controller.getWorldPosition(tmpA);
    const direction = hand.controller.getWorldDirection(tmpB).negate();
    raycaster.set(origin, direction.clone());
    raycaster.far = 1.2;
    const hit = raycaster.intersectObjects(menuButtons, false)[0] ?? null;
    const button = (hit?.object as THREE.Mesh | undefined) ?? null;
    if (button !== hand.hover) {
      if (hand.hover)
        (hand.hover.material as THREE.MeshBasicMaterial).color.set(0xffffff);
      if (button) {
        (button.material as THREE.MeshBasicMaterial).color.set(0x9ec1ff);
        pulse(hand, 0.18, 18);
      }
      hand.hover = button;
    }
    return hit;
  }

  function updatePointer(hand: Hand, menuHit: THREE.Intersection | null) {
    if (!menuHit) {
      (hand.arc.material as THREE.LineBasicMaterial).color.set(COLORS.accent);
      hand.arc.visible = true;
      return;
    }
    const positions = hand.arcGeo.getAttribute(
      "position",
    ) as THREE.BufferAttribute;
    const array = positions.array as Float32Array;
    const origin = hand.controller.getWorldPosition(tmpA);
    array[0] = origin.x;
    array[1] = origin.y;
    array[2] = origin.z;
    array[3] = menuHit.point.x;
    array[4] = menuHit.point.y;
    array[5] = menuHit.point.z;
    positions.needsUpdate = true;
    hand.arcGeo.setDrawRange(0, 2);
    hand.arc.visible = true;
    (hand.arc.material as THREE.LineBasicMaterial).color.set(0x9ec1ff);
  }

  // ---- Dissolvenza / vignetta --------------------------------------------

  const veilMaterial = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
  });
  const veil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), veilMaterial);
  veil.renderOrder = 1000;
  veil.frustumCulled = false;
  scene.add(veil);
  let fadePeak = 0;
  let fadeStart = 0;
  let fadeDur = 1;

  function updateVeil(now: number) {
    const remaining = 1 - (now - fadeStart) / fadeDur;
    veilMaterial.opacity = remaining > 0 ? fadePeak * remaining : 0;
    const cam = activeCamera();
    cam.getWorldPosition(tmpA);
    cam.getWorldQuaternion(tmpQ);
    tmpB.set(0, 0, -0.35).applyQuaternion(tmpQ);
    veil.position.copy(tmpA).add(tmpB);
    veil.quaternion.copy(tmpQ);
    veil.scale.setScalar(0.95);
  }

  // ---- Camera, riferimento e sessione ------------------------------------

  let localFloor = true;
  let referenceFloorY: number | null = null;
  let session: XRSession | null = null;

  function floorY(): number {
    if (!renderer.xr.isPresenting) return 0;
    if (!localFloor) return referenceFloorY ?? -EYE_M;
    return 0;
  }

  function activeCamera(): THREE.Camera {
    return renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
  }

  function heading(): number {
    activeCamera().getWorldQuaternion(tmpQ);
    tmpB.set(0, 0, -1).applyQuaternion(tmpQ);
    return Math.atan2(-tmpB.x, -tmpB.z);
  }

  // ---- Modello ------------------------------------------------------------

  new GLTFLoader().load(
    `/ar/${token}/m/0/0.glb`,
    (gltf) => {
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      // La stanza è già in metri e con l'origine al centro: non si normalizza.
      const k = room ? 1 : Math.min(1, 1 / Math.max(size.x, size.z, 0.001));

      normalised.add(gltf.scene);
      normalised.scale.setScalar(k);
      normalised.position.set(
        room ? 0 : -center.x * k,
        room ? 0 : -box.min.y * k,
        room ? 0 : -center.z * k,
      );
      normalK = k;
      normalShift.set(
        room ? 0 : -center.x * k,
        room ? 0 : -box.min.y * k,
        room ? 0 : -center.z * k,
      );

      const floors = gltf.scene.getObjectByName("Casa")?.children.length || 1;
      floorScale = room ? 1 : realScale(floors, Math.max(0.05, size.y * k));
      modelRadius = 0.5 * Math.max(size.x, size.z) * (room ? 1 : k);
      roomBounds.minX = box.min.x;
      roomBounds.maxX = box.max.x;
      roomBounds.minZ = box.min.z;
      roomBounds.maxZ = box.max.z;

      for (const rule of GROUP_RULES) {
        const found: THREE.Object3D[] = [];
        gltf.scene.traverse((object) => {
          if (!object.name || !rule.test.test(object.name)) return;
          if (found.some((parent) => isAncestor(parent, object))) return;
          found.push(object);
        });
        if (!found.length) continue;
        groups.set(rule.kind, found);
        hidden.set(rule.kind, true);
        hud.groups.push({ kind: rule.kind, label: rule.label, visible: true });
      }

      hud.status = "ready";
      hud.progress = 100;
      applyMode();
      rebuildMenu();
      recenterNow();
      // Anteprima desktop della stanza: la guardi da fuori, in VR sei dentro.
      if (room && !hud.inSession) {
        camera.position.set(3.4, 6, 3.4);
        controls.target.set(0, 0.8, 0);
        controls.update();
      }
      if (pendingRoom) {
        const room = guideRooms.find((item) => item.id === pendingRoom);
        pendingRoom = "";
        if (room) focusRoom(room, pendingLabel || room.name);
        pendingLabel = "";
      }
      notify();
    },
    (event) => {
      if (!event.total) return;
      hud.progress = clamp(
        Math.round((event.loaded / event.total) * 100),
        0,
        99,
      );
      notify();
    },
    () => {
      hud.status = "error";
      notify();
    },
  );

  async function enterSession() {
    const xr = navigator.xr;
    if (!xr) throw new Error("WebXR non disponibile in questo browser.");
    hud.error = "";
    notify();
    const created = await xr.requestSession("immersive-vr", {
      optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"],
    });
    try {
      localFloor = true;
      let type: XRReferenceSpaceType = "local-floor";
      let space: XRReferenceSpace;
      try {
        space = await created.requestReferenceSpace("local-floor");
      } catch {
        localFloor = false;
        type = "local";
        space = await created.requestReferenceSpace("local");
      }
      // setSession richiede il tipo: lo spazio personalizzato si passa dopo.
      renderer.xr.setReferenceSpaceType(type);
      await renderer.xr.setSession(created);
      renderer.xr.setReferenceSpace(space);
    } catch (error) {
      await created.end().catch(() => {});
      throw error;
    }
    session = created;
    referenceFloorY = null;
    controls.enabled = false;
    hud.inSession = true;
    setMenu(false);
  }

  async function leaveSession() {
    await renderer.xr
      .getSession()
      ?.end()
      .catch(() => {});
  }

  renderer.xr.addEventListener("sessionend", () => {
    session = null;
    referenceFloorY = null;
    hud.inSession = false;
    controls.enabled = true;
    camera.position.set(0, 1.6, 0);
    setMenu(false);
    recenterNow();
    if (room) {
      camera.position.set(3.4, 6, 3.4);
      controls.target.set(0, 0.8, 0);
      controls.update();
    }
    notify();
  });

  // ---- Desktop: clic per teletrasportarsi --------------------------------

  let downX = 0;
  let downY = 0;
  const onPointerDown = (event: PointerEvent) => {
    downX = event.clientX;
    downY = event.clientY;
  };
  const onPointerUp = (event: PointerEvent) => {
    if (renderer.xr.isPresenting || event.button !== 0) return;
    if (Math.hypot(event.clientX - downX, event.clientY - downY) > 6) return;
    const rect = renderer.domElement.getBoundingClientRect();
    raycaster.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      ),
      camera,
    );
    const hit = closestHit(MAX_TELEPORT_M);
    if (!hit) return;
    flash(0.9, 360);
    const head = camera.getWorldPosition(tmpA);
    applyPose(teleport(pose, { x: head.x, y: 0, z: head.z }, hit.point));
  };
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  renderer.domElement.addEventListener("pointerup", onPointerUp);

  // ---- Loop ---------------------------------------------------------------

  let looping = false;
  function frame(now: number) {
    if (session && referenceFloorY === null) {
      const head = renderer.xr.getCamera().getWorldPosition(tmpA);
      referenceFloorY = localFloor ? 0 : head.y - EYE_M;
      recenterNow();
    }
    scene.updateMatrixWorld();
    if (!renderer.xr.isPresenting) controls.update();

    let showingMarker = false;
    for (const hand of hands) {
      if (!hand.input) continue;
      const pad = hand.input.gamepad;

      const menuPressed = !!pad?.buttons?.[5]?.pressed;
      if (menuPressed && !hand.menuPressed) setMenu(!hud.menuOpen);
      hand.menuPressed = menuPressed;

      const stick = pad?.axes?.[2] ?? 0;
      if (Math.abs(stick) > 0.72 && !hand.turnHeld) {
        hand.turnHeld = true;
        snap(stick > 0 ? 1 : -1);
      } else if (Math.abs(stick) < 0.35) {
        hand.turnHeld = false;
      }

      const menuHit = updateMenuHover(hand);
      const aim = updateAim(hand);
      updatePointer(hand, menuHit);
      if (aim?.valid && !menuHit && hand !== menuHost) {
        marker.visible = true;
        marker.position.copy(aim.point);
        marker.position.y += 0.006;
        (marker.material as THREE.MeshBasicMaterial).color.set(COLORS.accent);
        showingMarker = true;
      }
    }
    if (!showingMarker) marker.visible = false;

    updateVeil(now);
    renderer.render(scene, camera);
  }

  function startLoop() {
    if (looping) return;
    looping = true;
    renderer.setAnimationLoop(frame);
  }
  function stopLoop() {
    if (!looping) return;
    looping = false;
    renderer.setAnimationLoop(null);
  }
  startLoop();
  startGuide();

  const onVisibility = () => {
    if (document.hidden) {
      if (!renderer.xr.isPresenting) stopLoop();
      stopGuide();
    } else {
      startLoop();
      startGuide();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);

  const resize = () => {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (!renderer.xr.isPresenting) renderer.setSize(width, height);
  };
  // La colonna del palco cambia altezza senza resize (chip che compaiono a modello pronto).
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  // Solo la finestra rifà l'inquadratura; i riflussi della scheda non spostano la camera.
  const onWindowResize = () => {
    resize();
    if (hud.status === "ready" && !renderer.xr.isPresenting) recenterNow();
  };
  window.addEventListener("resize", onWindowResize);

  // ---- WebXR disponibile? -------------------------------------------------

  const xr = navigator.xr;
  if (xr)
    xr.isSessionSupported("immersive-vr")
      .then((ok) => {
        hud.supported = ok;
        notify();
      })
      .catch(() => {
        hud.supported = false;
        notify();
      });
  else {
    hud.supported = false;
    notify();
  }

  notify();

  return {
    async enter() {
      try {
        await enterSession();
      } catch (reason) {
        hud.error =
          reason instanceof Error
            ? `VR non avviata: ${reason.message}`
            : "VR non avviata dal visore.";
        notify();
      }
    },
    async leave() {
      await leaveSession();
    },
    setMode(mode) {
      if (!room && hud.mode !== mode) toggleMode();
    },
    toggleMode,
    toggleGrid() {
      setGrid(!hud.grid);
    },
    toggleGroup,
    recenter: recenterNow,
    snap,
    teleportToCenter,
    toggleGuide,
    dispose() {
      alive = false;
      stopLoop();
      stopGuide();
      if (toastTimer) clearTimeout(toastTimer);
      resizeObserver.disconnect();
      window.removeEventListener("resize", onWindowResize);
      document.removeEventListener("visibilitychange", onVisibility);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      void renderer.xr
        .getSession()
        ?.end()
        .catch(() => {});
      controls.dispose();
      disposeObject(scene);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
