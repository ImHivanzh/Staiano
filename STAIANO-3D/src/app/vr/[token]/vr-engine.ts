import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  EYE_M,
  clamp,
  desktopMoveVector,
  ratioLabel,
  realScale,
  realScaleFromSpan,
  recenter,
  roomWorldTarget,
  snapTurn,
  stepMove,
  stickMoveVector,
  teleport,
  type GuideRoom,
  type Pose,
} from "./vr-scale";
import {
  MENU_DWELL_MS,
  TELEPORT_DWELL_MS,
  createDwellState,
  stepDwell,
  type DwellState,
} from "./vr-dwell";

export type VrMode = "table" | "real";
export type GroupKind = "walls" | "ducts" | "terminals" | "radiators";

export type HudGroup = { kind: GroupKind; label: string; visible: boolean };
export type HudRoom = { id: string; name: string };

export type Hud = {
  status: "loading" | "ready" | "error";
  progress: number;
  inSession: boolean;
  /** Sessione immersiva senza controller connessi: si guida solo con lo sguardo. */
  handsfree: boolean;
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
  /** Desktop in prima persona (pointer lock + WASD): OrbitControls spenti. */
  walking: boolean;
};

export type VrApi = {
  enter(): Promise<void>;
  leave(): Promise<void>;
  retryLoad(): void;
  setMode(mode: VrMode): void;
  toggleMode(): void;
  toggleGrid(): void;
  toggleGroup(kind: GroupKind): void;
  recenter(): void;
  snap(direction: 1 | -1): void;
  toggleWalk(): void;
  teleportToCenter(): void;
  toggleGuide(): void;
  dispose(): void;
};

const PEDESTAL_M = 0.72;
const TABLE_DISTANCE_M = 0.95;
const MAX_TELEPORT_M = 7;
const ROOM_M = 16;
/** Locomozione continua (levetta XR / WASD desktop): velocità, raggio, quota raggio muri. */
const WALK_SPEED_M_S = 2;
const PLAYER_RADIUS_M = 0.25;
const WALL_RAY_Y_M = 1.1;
const STICK_DEADZONE = 0.15;

const ARC_SPEED = 5;
const ARC_TIME = 1.2;
const ARC_STEPS = 36;

const ROW_M = 0.023;
const GAP_M = 0.006;
const PANEL_W_M = 0.18;

/** Pannello comandi nel mondo (handsfree): distanza e ingrandimento per leggibilità a 1,3 m. */
const WORLD_MENU_DISTANCE_M = 1.3;
const WORLD_MENU_SCALE = 1.5;
/** Reticolo da sguardo davanti alla camera. */
const GAZE_DISTANCE_M = 0.5;

const COLORS = {
  accent: 0x4f8cff,
  panel: 0x101a2b,
};

/** Cadenza del poll della guida remota (contratto: ~1 s). */
const GUIDE_POLL_MS = 1000;
/** Durata del toast 3D in immersione. */
const TOAST_3D_MS = 3000;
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
  // Testi lunghi (nomi stanza) si rimpiccioliscono per restare nella riga.
  let fontPx = 44;
  ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
  while (ctx.measureText(text).width > canvas.width - 32 && fontPx > 18) {
    fontPx -= 4;
    ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
  }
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
  retryLoad: () => {},
  setMode: () => {},
  toggleMode: () => {},
  toggleGrid: () => {},
  toggleGroup: () => {},
  recenter: () => {},
  snap: () => {},
  toggleWalk: () => {},
  teleportToCenter: () => {},
  toggleGuide: () => {},
  dispose: () => {},
};

function initialHud(room = false): Hud {
  return {
    status: "loading",
    progress: 0,
    inSession: false,
    handsfree: false,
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
    walking: false,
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
  /** Span verticale reale (m) dalle info del link; null = euristica per piani. */
  let realHeightM: number | null = null;
  /** Altezza normalizzata e piani dell'ultimo modello caricato (ricalcolo
   *  della scala se le info arrivano dopo il modello). */
  let modelHeightNorm = 0;
  let modelFloors = 1;
  let modelFromSpan = false;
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
    if (hud.walking) exitWalk();
    if (room) {
      // Dentro la stanza: il pavimento del modello sta sotto i piedi.
      applyPose({ x: 0, y: floorY(), z: 0, yaw: 0 });
      placeWorldMenu();
      return;
    }
    if (hud.mode === "real") {
      // 1:1: si ricentra dentro la prima stanza, non più davanti alla casa.
      spawnInside();
      return;
    }
    const head = activeCamera().getWorldPosition(tmpA);
    applyPose(
      recenter(
        { x: head.x, y: floorY(), z: head.z },
        heading(),
        tableDistance(),
      ),
    );
    placeWorldMenu();
  };

  const flash = (peak: number, ms: number) => {
    fadePeak = peak;
    fadeStart = performance.now();
    fadeDur = ms;
  };

  const toggleMode = () => {
    if (hud.walking) exitWalk();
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

  // ---- Locomozione continua (XR levetta Y / desktop WASD) ------------------

  const collisionRay = new THREE.Raycaster();
  /**
   * Un muro entro passo + raggio giocatore nella direzione del moto?
   * Tre raggi (centro + laterali perpendicolari a ±0,85·raggio): il solo
   * centrale lascerebbe incastrare il corpo a spigoli e muri laterali.
   * Effetto voluto: il "corpo" occupa ~0,43 m, i passaggi più stretti
   * restano chiusi come col raggio pieno.
   */
  function axisBlocked(dx: number, dz: number): boolean {
    const len = Math.hypot(dx, dz);
    if (!len) return false;
    const walls = groups.get("walls");
    if (!walls?.length) return false;
    // Il gruppo mondo si è appena mosso (asse precedente): riallinea le matrici.
    world.updateMatrixWorld(true);
    const head = activeCamera().getWorldPosition(tmpA);
    const ux = dx / len,
      uz = dz / len;
    collisionRay.far = len + PLAYER_RADIUS_M;
    for (const off of [0, -PLAYER_RADIUS_M * 0.85, PLAYER_RADIUS_M * 0.85]) {
      collisionRay.set(
        new THREE.Vector3(
          head.x - uz * off,
          floorY() + WALL_RAY_Y_M,
          head.z + ux * off,
        ),
        tmpB.set(ux, 0, uz),
      );
      if (
        collisionRay
          .intersectObjects(walls, true)
          .some((hit) => shownInScene(hit.object))
      )
        return true;
    }
    return false;
  }

  /**
   * Muove il giocatore di (dx, dz) metri di scena, un asse alla volta così
   * si scorre lungo i muri. Solo 1:1/stanza: sul plastico il passo non ha
   * senso. Gruppo muri vuoto = nessun blocco.
   */
  const tryMove = (dx: number, dz: number) => {
    if (hud.mode === "table" && !room) return;
    if (dx && !axisBlocked(dx, 0)) applyPose(stepMove(pose, dx, 0));
    if (dz && !axisBlocked(0, dz)) applyPose(stepMove(pose, 0, dz));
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
  /** Versione accodata in `pendingRoom`: consumata e ackata solo all'applicazione in onLoad. */
  let pendingGuideVersion = 0;
  /** Versione già applicata il cui ack non ha ancora avuto risposta ok. */
  let pendingAckVersion: number | null = null;
  let pendingAckAttempts = 0;
  let ackBusy = false;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  const showToast = (text: string) => {
    hud.toast = text;
    // In immersione il DOM non si vede: lo stesso avviso va anche sul toast 3D.
    showToast3D(text);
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

  /** Punto (x/z in coordinate GLB) in coordinate mondo scena, stessa
   *  convenzione di `focusRoom`: GLB sotto `normalised` (p → k·p + shift)
   *  e `modelPivot` (scala + quota), poi il gruppo mondo. */
  function roomWorldPoint(room: { x: number; z: number }) {
    const scale = hud.mode === "table" ? 1 : floorScale;
    const pivotY = hud.mode === "table" ? PEDESTAL_M : 0;
    const shift = normalShift
      .clone()
      .multiplyScalar(scale)
      .add(new THREE.Vector3(0, pivotY, 0))
      .applyAxisAngle(UP, pose.yaw);
    return roomWorldTarget(
      room,
      { x: pose.x + shift.x, y: pose.y + shift.y, z: pose.z + shift.z },
      scale * normalK,
      pose.yaw,
    );
  }

  /** Porta la stanza richiesta sotto i piedi (1:1) o davanti al plastico (tavolo).
   *  `true` = applicata subito; `false` = solo accodata, da applicare in onLoad.
   *  Con `announce=false` (spawn locale) niente toast, `guideRoom` o accodamento. */
  function focusRoom(room: GuideRoom, label: string, announce = true) {
    const name = label || room.name;
    if (hud.status !== "ready") {
      if (announce) {
        pendingRoom = room.id;
        pendingLabel = name;
      }
      return false;
    }
    flash(0.95, 420);
    const target = roomWorldPoint(room);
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
      // `target` è il centro stanza e il teletrasporto ci mette i piedi:
      // nessuno yaw d'ingresso (guardare dal centro verso il centro non ha
      // verso); lo yaw resterebbe da definire solo con un atterraggio fuori centro.
      applyPose(teleport(pose, { x: head.x, y: floorY(), z: head.z }, target));
    }
    // Il teletrasporto remoto sposta il mondo: il pannello handsfree va
    // riposizionato e un dwell in corso non deve scattare sul vecchio bersaglio.
    // Se era già scattato, l'aggancio resta: si riarmo solo sollevando lo sguardo.
    dwell =
      dwell.needsRearm || dwell.fired
        ? { ...createDwellState(), fired: true, needsRearm: true }
        : createDwellState();
    setGazeProgress(0);
    placeWorldMenu();
    if (announce) {
      hud.guideRoom = name;
      showToast(`Ti porto in ${name}`);
    }
    return true;
  }

  /**
   * Spawn «dentro»: prima stanza nota dalle guide/info (quota: piano terra,
   * il contratto `/info` non porta la y della stanza). Senza stanze note
   * ripiega sul centro del bbox del modello a terra. Usato da walk desktop
   * e dal ricentro in 1:1; tavolo e link stanza restano invariati.
   */
  function spawnInside() {
    const first = guideRooms[0];
    if (first) {
      focusRoom(first, first.name, false);
      return;
    }
    const target = roomWorldPoint({
      x: (roomBounds.minX + roomBounds.maxX) / 2,
      z: (roomBounds.minZ + roomBounds.maxZ) / 2,
    });
    const head = activeCamera().getWorldPosition(new THREE.Vector3());
    applyPose(
      teleport(pose, { x: head.x, y: floorY(), z: head.z }, target),
    );
    placeWorldMenu();
  }

  /**
   * Ack della guida applicata: un tentativo per volta (niente doppi ack).
   * Se non arriva un ok la versione resta in `pendingAckVersion` e il poll
   * ritenta (~1 s, tetto 30 tentativi); una guida più nuova la sostituisce.
   */
  async function sendAck() {
    if (ackBusy || pendingAckVersion == null || guideExpired) return;
    ackBusy = true;
    const version = pendingAckVersion;
    try {
      const response = await fetch(`/api/vr/${token}/guide-ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version }),
      });
      if (response.status === 404) {
        pendingAckVersion = null;
        expireLink();
        return;
      }
      if (!response.ok) return;
      if (pendingAckVersion === version) pendingAckVersion = null;
    } catch {
      // Rete assente: si riprova al giro successivo del poll.
    } finally {
      ackBusy = false;
      // Solo i fallimenti contano: oltre il tetto si rinuncia e il PC
      // resta onestamente "non confermato" invece di martellare il server.
      if (pendingAckVersion === version) {
        pendingAckAttempts += 1;
        if (pendingAckAttempts >= 30) pendingAckVersion = null;
      }
    }
  }

  /** Guida applicata davvero: consuma la versione e mette l'ack in coda. */
  function appliedGuide(version: number) {
    guideVersion = version;
    if (pendingAckVersion !== version) {
      pendingAckVersion = version;
      pendingAckAttempts = 0;
    }
    void sendAck();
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
      const body = (await response.json()) as {
        rooms?: unknown;
        heightSpanM?: unknown;
      };
      guideRooms = parseRooms(body.rooms);
      if (typeof body.heightSpanM === "number" && body.heightSpanM > 0) {
        realHeightM = body.heightSpanM;
        // Info arrivate dopo il modello: ricalcola la scala vera e riposiziona.
        if (loadedModel && !room && !modelFromSpan && modelHeightNorm > 0) {
          const fromSpan = realScaleFromSpan(
            realHeightM,
            Math.max(0.05, modelHeightNorm),
          );
          if (fromSpan != null) {
            floorScale = fromSpan;
            modelFromSpan = true;
            applyMode();
            notify();
          }
        }
      }
      rebuildRoomLabels();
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
    // Ack di una guida già applicata ma non ancora confermato: ritenta qui.
    if (pendingAckVersion != null) void sendAck();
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
      // La versione si consuma (e si ack-a) solo ad applicazione avvenuta:
      // accodata in `pendingRoom` prima del ready resta da applicare in
      // onLoad; scartata per guida spenta resta da riprovare.
      if (!hud.guideOn || !body.roomId) return;
      const room = guideRooms.find((item) => item.id === body.roomId);
      if (!room) return;
      if (!focusRoom(room, body.label || room.name)) {
        pendingGuideVersion = body.version;
        return;
      }
      appliedGuide(body.version);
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

  // Reticolo da sguardo per il cliente senza controller: punto centrale e
  // anello di progresso che si chiude col dwell. Non è figlio della camera
  // perché in WebXR three rende con cameraXR (i figli della camera utente
  // non compaiono): come il velo, viene allineato alla posa attiva a ogni
  // frame. Visibile solo in sessione handsfree.
  const gazeGroup = new THREE.Group();
  gazeGroup.visible = false;
  scene.add(gazeGroup);
  const gazeDotMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.0035, 20),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      depthWrite: false,
    }),
  );
  gazeDotMesh.renderOrder = 999;
  gazeGroup.add(gazeDotMesh);
  const gazeProgress = new THREE.Mesh(
    new THREE.TorusGeometry(0.011, 0.0016, 8, 40, 0.0001),
    new THREE.MeshBasicMaterial({
      color: COLORS.accent,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      depthWrite: false,
    }),
  );
  gazeProgress.rotation.z = Math.PI / 2;
  gazeProgress.renderOrder = 999;
  gazeProgress.visible = false;
  gazeGroup.add(gazeProgress);
  let gazeArcStep = -1;
  function setGazeProgress(progress: number) {
    const step = Math.round(progress * 24);
    if (step === gazeArcStep) return;
    gazeArcStep = step;
    if (step <= 0) {
      gazeProgress.visible = false;
      return;
    }
    gazeProgress.visible = true;
    gazeProgress.geometry.dispose();
    gazeProgress.geometry = new THREE.TorusGeometry(
      0.011,
      0.0016,
      8,
      40,
      (step / 24) * Math.PI * 2,
    );
  }

  // Marcatore a terra guardato: il centro si riempie col dwell, poi scatta.
  const gazeMarker = new THREE.Group();
  const gazeMarkerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.09, 0.13, 40),
    new THREE.MeshBasicMaterial({
      color: COLORS.accent,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  gazeMarkerRing.rotation.x = -Math.PI / 2;
  gazeMarker.add(gazeMarkerRing);
  const gazeMarkerDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.035, 24),
    new THREE.MeshBasicMaterial({
      color: COLORS.accent,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  gazeMarkerDot.rotation.x = Math.PI / 2;
  gazeMarkerDot.position.z = 0.001;
  gazeMarker.add(gazeMarkerDot);
  gazeMarker.visible = false;
  scene.add(gazeMarker);

  // Toast in-world: sprite con la stessa etichetta dei menù, ancorato sopra
  // il pannello mondo (o in basso davanti alla camera senza pannello mondo).
  // Scade col timestamp controllato nel loop; fuori immersione resta nascosto
  // (sul PC comanda il toast DOM in `hud.toast`).
  const toastSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  toastSprite.scale.set(0.6, 0.1125, 1);
  toastSprite.renderOrder = 998;
  toastSprite.visible = false;
  scene.add(toastSprite);
  let toast3DExpiresAt = 0;

  function showToast3D(text: string) {
    const material = toastSprite.material;
    material.map?.dispose();
    material.map = makeLabelTexture(text);
    material.needsUpdate = true;
    toast3DExpiresAt = performance.now() + TOAST_3D_MS;
    if (!renderer.xr.isPresenting) {
      toastSprite.visible = false;
      return;
    }
    if (menuRoot.parent === scene) {
      toastSprite.position.copy(menuRoot.position);
      const panelHeight =
        menuButtons.length * (ROW_M + GAP_M) * WORLD_MENU_SCALE;
      toastSprite.position.y += panelHeight / 2 + 0.1;
    } else {
      const cam = activeCamera();
      const origin = cam.getWorldPosition(new THREE.Vector3());
      const quat = cam.getWorldQuaternion(new THREE.Quaternion());
      tmpB.set(0, -0.22, -0.9).applyQuaternion(quat);
      toastSprite.position.copy(origin).add(tmpB);
    }
    toastSprite.visible = true;
  }

  function updateToast3D(now: number) {
    if (
      toastSprite.visible &&
      (!renderer.xr.isPresenting || now >= toast3DExpiresAt)
    )
      toastSprite.visible = false;
  }

  // Etichette stanza 1:1: sprite ai centri già caricati da `info` (x/z in
  // coordinate GLB), visibili solo a modello pronto in scala reale. Poche
  // (prime 32 stanze), riposizionate a ogni frame con la stessa formula di
  // `focusRoom`/`roomWorldTarget`; in tavolo restano nascoste.
  const roomLabels: THREE.Sprite[] = [];

  function rebuildRoomLabels() {
    for (const sprite of roomLabels) {
      scene.remove(sprite);
      sprite.material.map?.dispose();
      sprite.material.dispose();
    }
    roomLabels.length = 0;
    for (const guideRoom of guideRooms.slice(0, 32)) {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: makeLabelTexture(guideRoom.name),
          transparent: true,
          depthWrite: false,
        }),
      );
      sprite.scale.set(0.9, 0.169, 1);
      sprite.visible = false;
      sprite.userData.room = guideRoom;
      scene.add(sprite);
      roomLabels.push(sprite);
    }
  }

  function updateRoomLabels() {
    const show = !room && hud.status === "ready" && hud.mode === "real";
    for (const sprite of roomLabels) {
      sprite.visible = show;
      if (!show) continue;
      const guideRoom = sprite.userData.room as GuideRoom;
      const shift = normalShift
        .clone()
        .multiplyScalar(floorScale)
        .applyAxisAngle(UP, pose.yaw);
      const target = roomWorldTarget(
        guideRoom,
        { x: pose.x + shift.x, y: pose.y + shift.y, z: pose.z + shift.z },
        floorScale * normalK,
        pose.yaw,
      );
      sprite.position.set(target.x, target.y + 1.5, target.z);
    }
  }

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
  let menuPanel: THREE.Mesh | null = null;
  let menuHost: Hand | null = null;

  /** Ripristina posa e scala del pannello quando torna al polso del controller. */
  function restoreWristMenuTransform() {
    menuRoot.position.set(0, 0.05, 0.03);
    menuRoot.rotation.set(-Math.PI / 2.6, 0, 0);
    menuRoot.scale.setScalar(1);
  }

  /**
   * Pannello handsfree nel mondo: 1,3 m davanti alla testa, un poco a destra
   * e in basso, rivolto all'utente. Si richiama solo al riposizionamento
   * (attivazione, teletrasporto, recenter): poi resta fermo nel mondo.
   */
  function placeWorldMenu() {
    if (menuRoot.parent !== scene || !renderer.xr.isPresenting) return;
    const head = activeCamera().getWorldPosition(new THREE.Vector3());
    const yaw = heading();
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    menuRoot.position.set(
      head.x - sin * WORLD_MENU_DISTANCE_M + cos * 0.18,
      head.y - 0.18,
      head.z - cos * WORLD_MENU_DISTANCE_M - sin * 0.18,
    );
    menuRoot.lookAt(head.x, head.y, head.z);
  }

  /** Ancoraggio nel mondo e apertura immediata per chi guarda senza controller. */
  function activateWorldMenu() {
    if (menuHost) {
      menuHost.grip.remove(menuRoot);
      menuHost = null;
    }
    if (menuRoot.parent !== scene) scene.add(menuRoot);
    menuRoot.scale.setScalar(WORLD_MENU_SCALE);
    placeWorldMenu();
    hud.menuOpen = true;
    menuRoot.visible = true;
  }

  /** Con un controller connesso il pannello torna al polso (setup operatore). */
  function deactivateWorldMenu() {
    if (menuRoot.parent === scene) scene.remove(menuRoot);
    restoreWristMenuTransform();
    hud.menuOpen = false;
    menuRoot.visible = false;
  }

  /**
   * Handsfree = sessione immersiva senza alcun input controller: lo sguardo
   * è l'unico puntatore. Aggiorna `hud.handsfree` e il pannello, un'unica
   * notifica per transizione.
   */
  function refreshHandsfree() {
    const next = renderer.xr.isPresenting && !hands.some((hand) => hand.input);
    if (next === hud.handsfree) return;
    hud.handsfree = next;
    if (next) activateWorldMenu();
    else deactivateWorldMenu();
    notify();
  }

  function attachMenu(hand: Hand) {
    if (menuHost) menuHost.grip.remove(menuRoot);
    menuHost = hand;
    if (menuRoot.parent === scene) scene.remove(menuRoot);
    restoreWristMenuTransform();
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
    if (open && !menuHost && !hud.handsfree) return;
    if (open && !menuHost) placeWorldMenu();
    hud.menuOpen = open;
    menuRoot.visible = open;
    if (!open) for (const hand of hands) hand.hover = null;
    notify();
  }

  function menuAction(action: string) {
    if (action === "recenter") recenterNow();
    else if (action.startsWith("rotate:"))
      snap(Number(action.slice(7)) < 0 ? -1 : 1);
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
      // Rotazione a scatti dal menù (anche handsfree): comando esplicito
      // dell'utente, consentita anche in modalità tavolo come da controller.
      { label: "Gira a sinistra 30°", action: "rotate:-30" },
      { label: "Gira a destra 30°", action: "rotate:30" },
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
    menuPanel = panel;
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
      // Menu sul primo controller connesso, qualsiasi mano (anche destro da
      // solo: senza, il cliente restava senza menù). Se poi arriva il
      // sinistro, il menù migra al suo polso (`attachMenu` lo stacca prima).
      if (event.data.handedness === "left" || !menuHost) attachMenu(hand);
      refreshHandsfree();
    });
    controller.addEventListener("disconnected", () => {
      hand.input = null;
      hand.handedness = null;
      hand.aim = null;
      hand.hover = null;
      arc.visible = false;
      model.visible = false;
      detachMenu(hand);
      // Se resta un altro controller connesso, il menù passa al suo polso.
      const remaining = hands.find((item) => item.input);
      if (remaining) attachMenu(remaining);
      refreshHandsfree();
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
    // La mano host è esclusa solo se un'altra mano connessa può puntare il
    // pannello al suo polso: da sola (es. solo controller destro) deve poterlo
    // usare lei, altrimenti il menù si apre ma nessuna riga è selezionabile.
    const anotherConnected = hands.some((item) => item !== hand && item.input);
    if (
      !hud.menuOpen ||
      !menuButtons.length ||
      (hand === menuHost && anotherConnected)
    ) {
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

  // ---- Sguardo handsfree ---------------------------------------------------
  // Il raggio è la direzione della camera: sulle righe del pannello attiva
  // `menuAction` (1500 ms), sul pavimento/modello teletrasporta (1200 ms) con
  // lo stesso percorso del controller. La rotazione resta fisica 1:1: niente
  // scatti da sguardo, che darebbero motion sickness.

  let dwell: DwellState = createDwellState();
  let gazeHover: THREE.Mesh | null = null;

  function clearGazeHover() {
    if (gazeHover)
      (gazeHover.material as THREE.MeshBasicMaterial).color.set(0xffffff);
    gazeHover = null;
  }

  function updateGaze(now: number) {
    const cam = activeCamera();
    const origin = cam.getWorldPosition(new THREE.Vector3());
    const quat = cam.getWorldQuaternion(new THREE.Quaternion());
    const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(quat);

    tmpB.set(0, 0, -GAZE_DISTANCE_M).applyQuaternion(quat);
    gazeGroup.position.copy(origin).add(tmpB);
    gazeGroup.quaternion.copy(quat);
    gazeGroup.visible = true;

    let targetId: string | null = null;
    let threshold = TELEPORT_DWELL_MS;
    let menuButton: THREE.Mesh | null = null;
    let groundHit: THREE.Intersection | null = null;

    // Prima il pannello: se lo sguardo è sul fondo tra le righe non deve
    // trapassare e far partire un teletrasporto dietro il pannello.
    // (La rotazione a scatti resta possibile solo dalle righe «Gira …» del
    // menù: comando volontario, mai snap-turn continuo da rotazione della testa.)
    raycaster.set(origin, direction);
    raycaster.far = 6;
    const menuTargets = menuPanel ? [...menuButtons, menuPanel] : menuButtons;
    const menuHit = hud.menuOpen
      ? (raycaster.intersectObjects(menuTargets, false)[0] ?? null)
      : null;
    if (menuHit) {
      const action = (menuHit.object as THREE.Mesh).userData.action as
        string | undefined;
      if (action) {
        menuButton = menuHit.object as THREE.Mesh;
        targetId = `menu:${action}`;
        threshold = MENU_DWELL_MS;
      }
    } else {
      const hit = closestHit(10);
      if (
        hit &&
        Math.hypot(hit.point.x - origin.x, hit.point.z - origin.z) <=
          MAX_TELEPORT_M &&
        hit.point.y > floorY() - 0.4
      ) {
        groundHit = hit;
        // Bucket da 0,5 m: i micro-movimenti dello sguardo non azzerano il dwell.
        targetId = `teleport:${Math.round(hit.point.x / 0.5)}:${Math.round(
          hit.point.z / 0.5,
        )}:${Math.round(hit.point.y / 0.5)}`;
      }
    }

    const step = stepDwell(dwell, targetId, now, threshold);
    dwell = step.state;
    setGazeProgress(step.progress);

    if (groundHit) {
      gazeMarker.visible = true;
      gazeMarker.position.copy(groundHit.point);
      gazeMarker.position.y += 0.006;
      gazeMarkerDot.scale.setScalar(0.25 + 0.75 * step.progress);
    } else {
      gazeMarker.visible = false;
    }

    if (menuButton !== gazeHover) {
      clearGazeHover();
      gazeHover = menuButton;
      if (gazeHover)
        (gazeHover.material as THREE.MeshBasicMaterial).color.set(0x9ec1ff);
    }

    if (!step.triggered) return;
    if (menuButton) {
      const action = menuButton.userData.action as string | undefined;
      clearGazeHover();
      if (action) menuAction(action);
    } else if (groundHit) {
      flash(0.95, 400);
      applyPose(
        teleport(
          pose,
          { x: origin.x, y: floorY(), z: origin.z },
          groundHit.point,
        ),
      );
      // Niente reset: `step.state` è agganciato (`needsRearm`) finché lo
      // sguardo non lascia ogni bersaglio (null) — niente teleport a catena
      // tenendo gli occhi sul pavimento.
      setGazeProgress(0);
      gazeMarker.visible = false;
      placeWorldMenu();
    }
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

  let lastHeading = 0;
  function heading(): number {
    activeCamera().getWorldQuaternion(tmpQ);
    tmpB.set(0, 0, -1).applyQuaternion(tmpQ);
    // Sguardo quasi verticale: la componente orizzontale svanisce e
    // atan2(0,0) darebbe uno yaw arbitrario — tieni l'ultimo valido.
    if (tmpB.x * tmpB.x + tmpB.z * tmpB.z < 1e-4) return lastHeading;
    lastHeading = Math.atan2(-tmpB.x, -tmpB.z);
    return lastHeading;
  }

  // ---- Modello ------------------------------------------------------------

  let loadedModel: THREE.Object3D | null = null;
  /** Generazione del caricamento GLB: un loadModel più nuovo invalida i
   *  turnaround di quelli vecchi (scena tardiva da disporre, non da mostrare). */
  let loadGeneration = 0;

  const loadModel = () => {
    if (loadedModel) {
      normalised.remove(loadedModel);
      disposeObject(loadedModel);
      loadedModel = null;
      groups.clear();
      hidden.clear();
      hud.groups = [];
    }
    hud.status = "loading";
    hud.progress = 0;
    hud.error = "";
    notify();
    // Timeout 30 s sull'INATTIVITÀ (semantica: misurato dall'ultimo evento,
    // non dall'avvio — ogni onProgress lo riarmo): GLTFLoader in three 0.183
    // non espone setAbortController, quindi niente annullo del download.
    // Allo scadere: stato error con Riprova visibile; se il load originale
    // si risolve dopo ed è ancora la generazione corrente, la scena è
    // accettata come success (errore pulito dal corpo sotto); se invece è
    // attiva una generazione più nuova, la scena tardiva è disposta.
    const gen = ++loadGeneration;
    let finished = false;
    let loadTimer: ReturnType<typeof setTimeout> | undefined;
    const armDeadline = () => {
      clearTimeout(loadTimer);
      loadTimer = setTimeout(() => {
        if (gen !== loadGeneration || finished) return;
        hud.status = "error";
        notify();
      }, 30_000);
    };
    armDeadline();
    new GLTFLoader().load(
      `/ar/${token}/m/0/0.glb`,
      (gltf) => {
        if (gen !== loadGeneration) {
          disposeObject(gltf.scene);
          return;
        }
        finished = true;
        clearTimeout(loadTimer);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        // La stanza è già in metri e con l'origine al centro: non si normalizza.
        const k = room ? 1 : Math.min(1, 1 / Math.max(size.x, size.z, 0.001));

        normalised.add(gltf.scene);
        loadedModel = gltf.scene;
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
        modelFloors = floors;
        modelHeightNorm = size.y * k;
        // Scala vera dallo span registrato sul link; senza metadati (link
        // vecchi, catalogo) resta l'euristica 2,7 m/piano di realScale.
        const fromSpan = room
          ? null
          : realScaleFromSpan(realHeightM, Math.max(0.05, modelHeightNorm));
        modelFromSpan = fromSpan != null;
        floorScale = room
          ? 1
          : (fromSpan ?? realScale(floors, Math.max(0.05, modelHeightNorm)));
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
          hud.groups.push({
            kind: rule.kind,
            label: rule.label,
            visible: true,
          });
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
          const label = pendingLabel;
          pendingRoom = "";
          pendingLabel = "";
          // Solo ora la guida accodata è applicata: consumo e ack qui.
          if (room && focusRoom(room, label || room.name)) {
            if (pendingGuideVersion > 0) appliedGuide(pendingGuideVersion);
          }
          pendingGuideVersion = 0;
        }
        notify();
      },
      (event) => {
        if (gen !== loadGeneration || finished || !event.total) return;
        hud.progress = clamp(
          Math.round((event.loaded / event.total) * 100),
          0,
          99,
        );
        // Download in corso ≠ stallato: la deadline riparte dall'ultimo byte.
        armDeadline();
        notify();
      },
      () => {
        if (gen !== loadGeneration || finished) return;
        finished = true;
        clearTimeout(loadTimer);
        hud.status = "error";
        notify();
      },
    );
  };

  loadModel();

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
      if (hud.walking) exitWalk(false);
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
    // Senza controller già connessi si parte subito in modalità sguardo.
    refreshHandsfree();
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
    hud.walking = false;
    walkKeys.clear();
    walkRestore = null;
    hud.inSession = false;
    controls.enabled = true;
    camera.position.set(0, 1.6, 0);
    setMenu(false);
    hud.handsfree = false;
    deactivateWorldMenu();
    dwell = createDwellState();
    gazeGroup.visible = false;
    gazeMarker.visible = false;
    setGazeProgress(0);
    clearGazeHover();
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
    if (hud.walking || renderer.xr.isPresenting || event.button !== 0) return;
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

  // ---- Desktop in prima persona («Cammina»): pointer lock + WASD ----------
  // La camera desktop è fissa a (0,1.6,0) con yaw/pitch propri; il mondo si
  // muove sotto i piedi come in XR. ESC (uscita dal lock) chiude il walk e
  // OrbitControls riprende dallo stato corrente del mondo.

  let walkYaw = 0;
  let walkPitch = 0;
  const walkKeys = new Set<string>();
  /** Stato pre-walk da ripristinare se il pointer lock viene negato. */
  let walkRestore: {
    mode: VrMode;
    pose: Pose;
    cameraPos: THREE.Vector3;
    target: THREE.Vector3;
  } | null = null;

  const exitWalk = (resync = true) => {
    if (!hud.walking) return;
    hud.walking = false;
    walkRestore = null;
    walkKeys.clear();
    if (document.pointerLockElement === renderer.domElement)
      document.exitPointerLock();
    controls.enabled = true;
    if (resync) {
      // Come nel rientro da sessione: camera e target riallineati al mondo.
      if (room) {
        camera.position.set(pose.x + 3.4, pose.y + 6, pose.z + 3.4);
        controls.target.set(pose.x, pose.y + 0.8, pose.z);
      } else {
        camera.position.set(0, 1.6, 0);
        applyPose({ x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw });
      }
      controls.update();
    }
    notify();
  };

  const failWalk = () => {
    const restore = walkRestore;
    walkRestore = null;
    // Doppio segnale (pointerlockerror + reject promise): il primo fallimento
    // consuma lo snapshot; il secondo non deve ripetere toast/effetti.
    if (!restore && !hud.walking) return;
    if (!restore) {
      exitWalk(false);
      controls.enabled = true;
    } else {
      hud.walking = false;
      walkKeys.clear();
      if (document.pointerLockElement === renderer.domElement)
        document.exitPointerLock();
      hud.mode = restore.mode;
      applyMode();
      rebuildMenu();
      applyPose(restore.pose);
      camera.position.copy(restore.cameraPos);
      controls.target.copy(restore.target);
      controls.enabled = true;
      controls.update();
    }
    showToast("Cammina non disponibile in questo browser");
  };

  const toggleWalk = () => {
    if (hud.walking) {
      exitWalk();
      return;
    }
    if (hud.status !== "ready" || renderer.xr.isPresenting) return;
    walkRestore = {
      mode: hud.mode,
      pose: { ...pose },
      cameraPos: camera.position.clone(),
      target: controls.target.clone(),
    };
    const canvas = renderer.domElement;
    if (typeof canvas.requestPointerLock !== "function") {
      failWalk();
      return;
    }
    if (!room && hud.mode === "table") {
      hud.mode = "real";
      applyMode();
      rebuildMenu();
    }
    walkYaw = heading();
    walkPitch = 0;
    // Prima lo spawn: i piedi del walk sono l'origine, non la camera orbitale.
    camera.position.set(0, 1.6, 0);
    spawnInside();
    walkKeys.clear();
    hud.walking = true;
    controls.enabled = false;
    notify();
    try {
      const request = canvas.requestPointerLock() as unknown as
        | Promise<void>
        | undefined;
      request?.catch(() => failWalk());
    } catch {
      failWalk();
    }
  };

  const onWalkMouseMove = (event: MouseEvent) => {
    if (!hud.walking || document.pointerLockElement !== renderer.domElement)
      return;
    walkYaw -= event.movementX * 0.0022;
    walkPitch = clamp(
      walkPitch - event.movementY * 0.0022,
      -1.484,
      1.484,
    );
  };
  const onWalkKey = (event: KeyboardEvent, down: boolean) => {
    if (!hud.walking) return;
    if (down) walkKeys.add(event.code);
    else walkKeys.delete(event.code);
    if (event.code.startsWith("Arrow")) event.preventDefault();
  };
  const onKeyDown = (event: KeyboardEvent) => onWalkKey(event, true);
  const onKeyUp = (event: KeyboardEvent) => onWalkKey(event, false);
  const onPointerLockChange = () => {
    if (document.pointerLockElement === renderer.domElement)
      walkRestore = null; // Lock concesso: lo snapshot non serve più.
    else if (hud.walking) exitWalk();
  };
  const onPointerLockError = () => {
    if (hud.walking) failWalk();
  };
  document.addEventListener("mousemove", onWalkMouseMove);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  document.addEventListener("pointerlockchange", onPointerLockChange);
  document.addEventListener("pointerlockerror", onPointerLockError);

  /** Camera desktop del walk + WASD/frecce del frame (chiamata nel loop). */
  function updateDesktopWalk(dt: number) {
    if (!hud.walking || renderer.xr.isPresenting) return;
    camera.quaternion.setFromEuler(
      new THREE.Euler(walkPitch, walkYaw, 0, "YXZ"),
    );
    camera.position.set(0, 1.6, 0);
    const forward =
      (walkKeys.has("KeyW") || walkKeys.has("ArrowUp") ? 1 : 0) -
      (walkKeys.has("KeyS") || walkKeys.has("ArrowDown") ? 1 : 0);
    const strafe =
      (walkKeys.has("KeyD") || walkKeys.has("ArrowRight") ? 1 : 0) -
      (walkKeys.has("KeyA") || walkKeys.has("ArrowLeft") ? 1 : 0);
    const move = desktopMoveVector(walkYaw, forward, strafe);
    if (!move.x && !move.z) return;
    const dist = WALK_SPEED_M_S * dt;
    tryMove(move.x * dist, move.z * dist);
  }

  // ---- Loop ---------------------------------------------------------------

  let looping = false;
  let lastNow: number | null = null;
  function frame(now: number) {
    const dt =
      lastNow === null ? 0 : clamp((now - lastNow) / 1000, 0, 0.05);
    lastNow = now;
    if (session && referenceFloorY === null) {
      const head = renderer.xr.getCamera().getWorldPosition(tmpA);
      referenceFloorY = localFloor ? 0 : head.y - EYE_M;
      recenterNow();
    }
    scene.updateMatrixWorld();
    // In walk OrbitControls.update() ri-orienterebbe comunque la camera.
    if (!renderer.xr.isPresenting && !hud.walking) controls.update();
    updateDesktopWalk(dt);

    refreshHandsfree();
    let showingMarker = false;
    let walkStickY = 0;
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

      // Levetta Y: raccolta per mano, applicata una volta sola dopo il loop
      // (con due stick deflessi la locomozione non deve raddoppiare).
      const stickY = pad?.axes?.[3] ?? pad?.axes?.[1];
      if (stickY != null && Math.abs(stickY) > Math.abs(walkStickY))
        walkStickY = stickY;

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
    if (Math.abs(walkStickY) > STICK_DEADZONE) {
      const move = stickMoveVector(heading(), walkStickY);
      tryMove(move.x * WALK_SPEED_M_S * dt, move.z * WALK_SPEED_M_S * dt);
    }
    if (!showingMarker) marker.visible = false;

    if (hud.handsfree) {
      updateGaze(now);
    } else {
      gazeGroup.visible = false;
      gazeMarker.visible = false;
      // Azzera il dwell: se l'handsfree torna nella stessa sessione,
      // stepDwell non deve riprendere dal vecchio `since`.
      dwell = createDwellState();
      setGazeProgress(0);
      if (gazeHover) clearGazeHover();
    }

    updateVeil(now);
    updateToast3D(now);
    updateRoomLabels();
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
    if (hud.walking) return;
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
    retryLoad() {
      loadModel();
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
    toggleWalk,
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
      document.removeEventListener("mousemove", onWalkMouseMove);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("pointerlockchange", onPointerLockChange);
      document.removeEventListener("pointerlockerror", onPointerLockError);
      if (document.pointerLockElement === renderer.domElement)
        document.exitPointerLock();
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
