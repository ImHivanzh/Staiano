"use client";
import { Suspense, useCallback, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import type { Project } from "@/schemas/project";
import { ArchitectureMeshes } from "@/configurator/viewer3d/ArchitectureMeshes";
import { floorOffsetM } from "@/configurator/viewer3d/ContextFloors";
import { DeviceMeshes } from "@/configurator/viewer3d/DeviceMeshes";
import { DuctMeshes } from "@/configurator/viewer3d/DuctMeshes";
import { RenderBoundary } from "./export";
import { houseRoomTargets, type HouseRoomTarget } from "./ar-rooms";
import { plateFont } from "./ar-plate-font";

const noSelection = () => {};
type HouseExport = {
  glb: ArrayBuffer;
  rooms: HouseRoomTarget[];
  /** Span verticale reale dei piani prima della normalizzazione (m). */
  heightSpanM: number;
};

/** Piani con quota relativa al più basso, che sta a terra. */
function floorOffsets(project: Project) {
  const { floors } = project;
  const lowest = floors.reduce((a, b) => (b.elevationM < a.elevationM ? b : a));
  const storeyM = project.projectSettings.defaultHeightM;
  const raw = floors.map((floor) => ({
    floor,
    offsetM: floorOffsetM(floors, floor, lowest, storeyM),
  }));
  const min = Math.min(...raw.map((item) => item.offsetM));
  return raw.map((item) => ({ ...item, offsetM: item.offsetM - min }));
}

type DrawableImage =
  | HTMLImageElement
  | HTMLCanvasElement
  | ImageBitmap
  | OffscreenCanvas;

function isDrawableImage(image: unknown): image is DrawableImage {
  return (
    (typeof HTMLImageElement !== "undefined" &&
      image instanceof HTMLImageElement) ||
    (typeof HTMLCanvasElement !== "undefined" &&
      image instanceof HTMLCanvasElement) ||
    (typeof ImageBitmap !== "undefined" && image instanceof ImageBitmap) ||
    (typeof OffscreenCanvas !== "undefined" &&
      image instanceof OffscreenCanvas)
  );
}

/**
 * GLTFExporter disegna ogni texture su canvas e deduplica solo per oggetto
 * immagine: texture diverse con gli stessi pixel (cloni che condividono la
 * sorgente, carichi ripetuti della stessa URL) finiscono come copie separate
 * nel GLB. Qui ogni sorgente provata (Source condivisa, stessa immagine,
 * stessa URL) viene cotta una volta su un canvas condiviso dai cloni
 * esportati, senza toccare texture/materiali della vista normale.
 * Superfici fotografiche opache (/materials3d/): max 512 px e JPEG;
 * tutto il resto: max 1024 px PNG, alpha inclusa.
 */
function bakeExportTextures(root: THREE.Object3D) {
  const canvases = new Map<string, HTMLCanvasElement>();
  const wrappers = new Map<string, THREE.CanvasTexture>();
  const identityIds = new WeakMap<object, number>();
  let nextId = 0;
  const identity = (value: object) => {
    let id = identityIds.get(value);
    if (!id) identityIds.set(value, (id = ++nextId));
    return id;
  };
  const bake = (texture: THREE.Texture, material: THREE.Material) => {
    const image = texture.image as
      | ({ width: number; height: number; data?: Uint8Array } & DrawableImage)
      | null;
    const data = image?.data;
    const isDataTexture =
      texture instanceof THREE.DataTexture && data instanceof Uint8Array;
    if (!image || (!isDataTexture && !isDrawableImage(image)))
      return texture;
    const src =
      !isDataTexture && image instanceof HTMLImageElement ? image.src : "";
    const width = isDataTexture
      ? image.width
      : ((image as HTMLImageElement).naturalWidth ?? image.width);
    const height = isDataTexture
      ? image.height
      : ((image as HTMLImageElement).naturalHeight ?? image.height);
    if (!width || !height) return texture;
    const surface = src.includes("/materials3d/");
    const cap = surface ? 512 : 1024;
    const scale = Math.min(1, cap / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    // JPEG solo se l'alpha non serve: nessun canale trasparente sul materiale.
    const jpeg =
      surface &&
      !material.transparent &&
      !((material as { alphaTest?: number }).alphaTest ?? 0);
    const sourceKey = isDataTexture
      ? `data:${identity(texture.source ?? image)}`
      : src
        ? `url:${src}`
        : `obj:${identity(image)}`;
    const canvasKey = `${sourceKey}|${width}x${height}|${targetW}x${targetH}`;
    let canvas = canvases.get(canvasKey);
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const context = canvas.getContext("2d")!;
      if (isDataTexture) {
        const pixels = new ImageData(
          new Uint8ClampedArray(data),
          width,
          height,
        );
        if (scale < 1) {
          const sourceCanvas = document.createElement("canvas");
          sourceCanvas.width = width;
          sourceCanvas.height = height;
          sourceCanvas.getContext("2d")!.putImageData(pixels, 0, 0);
          context.drawImage(sourceCanvas, 0, 0, targetW, targetH);
        } else {
          context.putImageData(pixels, 0, 0);
        }
      } else {
        context.drawImage(image, 0, 0, targetW, targetH);
      }
      canvases.set(canvasKey, canvas);
    }
    // Un wrapper per combinazione di trasformate/sampler: l'exporter scrive
    // la trasforma per materiale da queste proprieta', ma deduplica
    // l'immagine per identita' del canvas condiviso.
    const { repeat, offset, center } = texture;
    const wrapperKey = [
      canvasKey,
      texture.flipY,
      jpeg ? 1 : 0,
      repeat.x,
      repeat.y,
      offset.x,
      offset.y,
      center.x,
      center.y,
      texture.rotation,
      texture.wrapS,
      texture.wrapT,
      texture.colorSpace,
      texture.magFilter,
      texture.minFilter,
    ].join("|");
    let copy = wrappers.get(wrapperKey);
    if (!copy) {
      copy = new THREE.CanvasTexture(canvas);
      copy.repeat.copy(repeat);
      copy.offset.copy(offset);
      copy.center.copy(center);
      copy.rotation = texture.rotation;
      copy.flipY = texture.flipY;
      copy.wrapS = texture.wrapS;
      copy.wrapT = texture.wrapT;
      copy.colorSpace = texture.colorSpace;
      copy.magFilter = texture.magFilter;
      copy.minFilter = texture.minFilter;
      copy.generateMipmaps = texture.generateMipmaps;
      copy.name = texture.name;
      if (jpeg) copy.userData.mimeType = "image/jpeg";
      wrappers.set(wrapperKey, copy);
    }
    return copy;
  };
  const clones = new Map<THREE.Material, THREE.Material>();
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (material: THREE.Material) => {
      const slots = Object.entries(material).filter(
        ([, value]) => (value as THREE.Texture | null)?.isTexture,
      ) as [string, THREE.Texture][];
      if (!slots.some(([, texture]) => bake(texture, material) !== texture))
        return material;
      let clone = clones.get(material);
      if (!clone) {
        clone = material.clone();
        for (const [slot, texture] of slots)
          (clone as unknown as Record<string, THREE.Texture>)[slot] = bake(
            texture,
            material,
          );
        // Con metallezza a 0 il canale B della metalRough e' ignorato:
        // puntando metalnessMap alla stessa texture della roughness,
        // l'exporter riusa quel canvas invece di ricrearne uno per materiale.
        const standard = material as THREE.MeshStandardMaterial;
        if (
          !standard.metalnessMap &&
          standard.roughnessMap &&
          standard.metalness === 0
        )
          (clone as THREE.MeshStandardMaterial).metalnessMap = (
            clone as THREE.MeshStandardMaterial
          ).roughnessMap;
        clones.set(material, clone);
      }
      return clone;
    };
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map(swap)
      : swap(mesh.material);
  });
}

function Export({
  project,
  group,
  ready,
  resolve,
  reject,
  fitM,
  anchor,
}: {
  project: Project;
  group: React.RefObject<THREE.Group | null>;
  ready: boolean;
  resolve: (result: HouseExport) => void;
  reject: (error: Error) => void;
  /** Lato massimo in metri (plastico da tavolo). Assente: grandezza reale. */
  fitM?: number;
  /** Centro della stanza in pianta (x, z): l'export ruota intorno alla stanza, non al bbox. */
  anchor?: { x: number; z: number };
}) {
  const frames = useRef(0);
  const finished = useRef(false);
  useFrame(() => {
    const root = group.current;
    if (!ready || !root || finished.current || ++frames.current < 6) return;
    finished.current = true;
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty())
      return reject(Error("Nessuna geometria da condividere."));
    const size = box.getSize(new THREE.Vector3());
    const k = fitM ? Math.min(1, fitM / Math.max(size.x, size.z, 0.001)) : 1;
    // Il plastico della casa porta le stanze per la guida VR; la stanza 1:1 no.
    const rooms = fitM ? houseRoomTargets(project, box, k) : [];
    root.scale.setScalar(k);
    root.position.set(
      k * (anchor ? -anchor.x : -(box.min.x + box.max.x) / 2),
      -box.min.y * k,
      k * (anchor ? -anchor.z : -(box.min.z + box.max.z) / 2),
    );
    root.updateMatrixWorld(true);
    bakeExportTextures(root);
    const heightSpanM = size.y;
    // Solo GLB: su iOS la build vendorizzata di model-viewer converte il GLB
    // in USDZ a runtime per Quick Look (openIOSARQuickLook + USDZExporter
    // interno, verificato nel .min.js) — provato sul campo: «su iPhone va».
    new GLTFExporter().parse(
      root,
      (result) =>
        result instanceof ArrayBuffer
          ? resolve({ glb: result, rooms, heightSpanM })
          : reject(Error("Esportazione GLB non riuscita.")),
      (error) =>
        reject(
          Error(
            `Esportazione GLB non riuscita: ${error instanceof Error ? error.message : String(error)}`,
          ),
        ),
      { binary: true },
    );
  });
  return null;
}

function HouseScene({
  project,
  resolve,
  reject,
}: {
  project: Project;
  resolve: (result: HouseExport) => void;
  reject: (error: Error) => void;
}) {
  const group = useRef<THREE.Group>(null);
  const floors = floorOffsets(project);
  const [done, setDone] = useState(0);
  const onReady = useCallback(() => setDone((count) => count + 1), []);
  return (
    <Canvas
      frameloop="always"
      dpr={1}
      gl={{ antialias: false }}
      fallback={<span>WebGL non disponibile.</span>}
    >
      <Suspense fallback={null}>
        <group ref={group} name="Casa">
          {floors.map(({ floor, offsetM }) => (
            <group key={floor.id} name={floor.name} position={[0, offsetM, 0]}>
              <ArchitectureMeshes
                walls={project.walls.filter((w) => w.floorId === floor.id)}
                rooms={project.rooms.filter((r) => r.floorId === floor.id)}
                openings={project.openings.filter(
                  (o) => o.floorId === floor.id,
                )}
                project={project}
                defaultHeightM={project.projectSettings.defaultHeightM}
                selection={[]}
                onSelect={noSelection}
                onReady={onReady}
                doors
              />
              <DeviceMeshes
                project={project}
                activeFloorId={floor.id}
                selection={[]}
                onSelect={noSelection}
                showHydronicPipes
              />
              <DuctMeshes
                project={project}
                activeFloorId={floor.id}
                animated={false}
                simplified
              />
            </group>
          ))}
        </group>
        <Export
          project={project}
          group={group}
          ready={done >= floors.length}
          resolve={resolve}
          reject={reject}
          fitM={1}
        />
      </Suspense>
    </Canvas>
  );
}

/**
 * Aiuti di allineamento per la stanza 1:1, solo mesh esportabili (niente
 * Line/Text three): telaio sul perimetro, marker ai quattro estremi del bbox,
 * croce al centroide e targhetta col nome a terra. Colori sobri già in app:
 * blu brand `#365aa8` per contorno/centro, ambra `#d97706` per gli angoli.
 */
function RoomArHelpers({ room }: { room: Project["rooms"][number] }) {
  const polygon = room.polygon;
  const xs = polygon.map((point) => point.x);
  const zs = polygon.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const cx = room.centroid.x;
  const cz = room.centroid.y;
  const name = room.name || "Stanza";
  const plateW = Math.min(1.8, Math.max(0.7, name.length * 0.11));
  const edges = polygon.map((point, index) => {
    const next = polygon[(index + 1) % polygon.length];
    const dx = next.x - point.x;
    const dz = next.y - point.y;
    return {
      mid: [(point.x + next.x) / 2, (point.y + next.y) / 2] as const,
      len: Math.hypot(dx, dz),
      rotY: -Math.atan2(dz, dx),
    };
  });
  const plate = (() => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1024;
      canvas.height = 256;
      const context = canvas.getContext("2d");
      if (!context) return null;
      const fit = plateFont(name, (text, px) => {
        context.font = `600 ${px}px Inter, system-ui, sans-serif`;
        return context.measureText(text).width;
      });
      context.font = `600 ${fit.px}px Inter, system-ui, sans-serif`;
      context.textAlign = "center";
      context.textBaseline = "middle";
      // L'export GLB ruota/specchia la texture del piano a terra: contro-
      // ruota qui così il nome si legge giusto da sopra (verificato sul
      // GLB estratto e sul render dall'alto).
      context.translate(canvas.width, canvas.height);
      context.scale(-1, -1);
      context.lineWidth = 16;
      context.strokeStyle = "rgba(255,255,255,0.9)";
      context.strokeText(fit.label, 512, 128);
      context.fillStyle = "#183249";
      context.fillText(fit.label, 512, 128);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      return texture;
    } catch {
      return null; // nome illeggibile mai: senza targhetta l'export prosegue
    }
  })();
  return (
    <group name="Aiuti AR stanza">
      {edges.map((edge, index) => (
        <mesh
          key={index}
          position={[edge.mid[0], 0.016, edge.mid[1]]}
          rotation={[0, edge.rotY, 0]}
        >
          <boxGeometry args={[edge.len + 0.04, 0.01, 0.04]} />
          <meshStandardMaterial
            name="ar-aiuto-contorno"
            color="#365aa8"
            roughness={0.6}
          />
        </mesh>
      ))}
      {[
        [minX, minZ],
        [minX, maxZ],
        [maxX, minZ],
        [maxX, maxZ],
      ].map(([x, z], index) => (
        <mesh key={index} position={[x, 0.11, z]}>
          <octahedronGeometry args={[0.055]} />
          <meshStandardMaterial
            name="ar-aiuto-angolo"
            color="#d97706"
            roughness={0.5}
          />
        </mesh>
      ))}
      <mesh position={[cx, 0.016, cz]}>
        <boxGeometry args={[0.6, 0.01, 0.04]} />
        <meshStandardMaterial
          name="ar-aiuto-centro"
          color="#365aa8"
          roughness={0.6}
        />
      </mesh>
      <mesh position={[cx, 0.016, cz]}>
        <boxGeometry args={[0.04, 0.01, 0.6]} />
        <meshStandardMaterial
          name="ar-aiuto-centro"
          color="#365aa8"
          roughness={0.6}
        />
      </mesh>
      {plate && (
        <mesh position={[cx, 0.024, cz]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[plateW, plateW / 4]} />
          <meshStandardMaterial
            name="ar-aiuto-nome"
            map={plate}
            transparent
            roughness={0.9}
          />
        </mesh>
      )}
    </group>
  );
}

/** Un solo ambiente, alla sua misura vera: si appoggia al pavimento e si gira intorno. */
function RoomScene({
  project,
  room,
  resolve,
  reject,
  architectureOnly = false,
}: {
  project: Project;
  room: Project["rooms"][number];
  resolve: (result: HouseExport) => void;
  reject: (error: Error) => void;
  /** Solo architettura + aiuti: niente dispositivi né canali nel modello. */
  architectureOnly?: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  const floor = project.floors.find((item) => item.id === room.floorId);
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  if (!floor) return null;
  return (
    <Canvas
      frameloop="always"
      dpr={1}
      gl={{ antialias: false }}
      fallback={<span>WebGL non disponibile.</span>}
    >
      <Suspense fallback={null}>
        <group ref={group} name={room.name || "Stanza"}>
          <ArchitectureMeshes
            walls={project.walls.filter(
              (wall) =>
                wall.floorId === floor.id && room.wallIds.includes(wall.id),
            )}
            rooms={[room]}
            openings={project.openings.filter((o) => o.floorId === floor.id)}
            project={project}
            defaultHeightM={project.projectSettings.defaultHeightM}
            selection={[]}
            onSelect={noSelection}
            isolatedRoom={room}
            floorThicknessM={0.008}
            onReady={onReady}
            doors
          />
          <RoomArHelpers room={room} />
          {!architectureOnly && (
            <DeviceMeshes
              project={project}
              activeFloorId={floor.id}
              selection={[]}
              isolatedRoomId={room.id}
              onSelect={noSelection}
              showHydronicPipes
            />
          )}
          {!architectureOnly && (
            <DuctMeshes
              project={project}
              activeFloorId={floor.id}
              roomId={room.id}
              animated={false}
              simplified
            />
          )}
        </group>
        <Export
          project={project}
          group={group}
          ready={ready}
          resolve={resolve}
          reject={reject}
          anchor={{ x: room.centroid.x, z: room.centroid.y }}
        />
      </Suspense>
    </Canvas>
  );
}

/** Scena fuori schermo: esporta e smonta, senza lasciare residui nel DOM. */
async function offscreenGlb(
  scene: (
    resolve: (result: HouseExport) => void,
    reject: (error: Error) => void,
  ) => ReactNode,
  slowMessage: string,
) {
  const container = document.createElement("div");
  Object.assign(container.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: "800px",
    height: "600px",
    pointerEvents: "none",
  });
  container.dataset.staianoArExport = "true";
  document.body.appendChild(container);
  const root = createRoot(container);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<HouseExport>((resolve, reject) => {
      timeout = setTimeout(() => reject(Error(slowMessage)), 45000);
      root.render(
        <RenderBoundary onError={reject}>
          {scene(resolve, reject)}
        </RenderBoundary>,
      );
    });
  } finally {
    if (timeout) clearTimeout(timeout);
    try {
      root.unmount();
    } finally {
      container.remove();
    }
  }
}

async function houseGlb(project: Project) {
  return offscreenGlb(
    (resolve, reject) => (
      <HouseScene project={project} resolve={resolve} reject={reject} />
    ),
    "Preparazione AR troppo lenta. Riprova.",
  );
}

/** Body JSON delle risposte AR: sessione morta (401) va al login, altrimenti solleva il messaggio del server. */
async function arBody(response: Response) {
  if (response.status === 401) window.location.assign("/accedi");
  const body = (await response.json().catch(() => ({}))) as {
    message?: string;
  } & Record<string, unknown>;
  if (!response.ok) throw Error(body.message);
  return body;
}

/** Stanze complete nel body: niente troncamento da header (~12 KB). */
async function sendHouseRooms(token: string, rooms: HouseRoomTarget[]) {
  const roomsResponse = await fetch("/api/ar/house-rooms", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-AR-Token": token,
    },
    body: JSON.stringify({ rooms: rooms.slice(0, 200) }),
  });
  const roomsBody = await arBody(roomsResponse);
  return Array.isArray(roomsBody.rooms)
    ? (roomsBody.rooms as HouseRoomTarget[])
    : undefined;
}

const houseHeaders = (project: Project, house: HouseExport) => ({
  "Content-Type": "application/octet-stream",
  "X-AR-Label": encodeURIComponent(project.name),
  // Span verticale reale: la VR ricava la scala vera invece dei piani.
  "X-AR-Height-M": String(house.heightSpanM),
});

/** Esporta tutti i piani in GLB e crea il link AR da 30 minuti. */
export async function shareHouseAr(project: Project) {
  if (
    !project.floors.length ||
    (!project.walls.length && !project.rooms.length)
  )
    throw Error("Disegna almeno un muro o una stanza prima di condividere.");
  const house = await houseGlb(structuredClone(project));
  const response = await fetch("/api/ar/house", {
    method: "POST",
    headers: houseHeaders(project, house),
    body: house.glb,
  });
  const body = (await arBody(response)) as {
    urls: string[];
    expiresAt: number;
    createdAt?: number;
    vr?: string;
    token?: string;
    rooms?: HouseRoomTarget[];
  };
  // Se questa POST fallisce il link resta valido: manca solo la guida VR.
  if (body.token) {
    try {
      body.rooms =
        (await sendHouseRooms(body.token, house.rooms)) ?? body.rooms;
    } catch (error) {
      console.warn("Stanze guida non salvate:", error);
    }
  }
  return body;
}

/** Rigenera il plastico sul QR già aperto: stesso token, telefono ricarica
 *  da solo al poll quando la versione cresce. */
export async function updateHouseAr(project: Project, token: string) {
  if (
    !project.floors.length ||
    (!project.walls.length && !project.rooms.length)
  )
    throw Error("Disegna almeno un muro o una stanza prima di condividere.");
  const house = await houseGlb(structuredClone(project));
  const response = await fetch("/api/ar/house", {
    method: "POST",
    headers: { ...houseHeaders(project, house), "X-AR-Token": token },
    body: house.glb,
  });
  const body = await arBody(response);
  if (typeof body.version !== "number")
    throw Error("Modello non aggiornato: ricrea il link.");
  try {
    await sendHouseRooms(token, house.rooms);
  } catch (error) {
    console.warn("Stanze guida non salvate:", error);
  }
  return body as { version: number; label: string; generatedAt?: number };
}

/** GLB della stanza 1:1, già validato: lo usano creazione e cambio stanza. */
async function roomModel(
  project: Project,
  roomId: string,
  architectureOnly = false,
) {
  const room = project.rooms.find((item) => item.id === roomId);
  if (!room) throw Error("Seleziona una stanza da mostrare in AR.");
  if (!project.floors.some((floor) => floor.id === room.floorId))
    throw Error("Piano della stanza non trovato.");
  if (!room.wallIds.length)
    throw Error("La stanza non ha muri: disegnala prima di mostrarla in AR.");
  if (room.polygon.length < 3)
    throw Error("La stanza non ha un contorno chiuso: chiudila prima.");
  const copy = structuredClone(project);
  const copyRoom = copy.rooms.find((item) => item.id === roomId)!;
  const model = await offscreenGlb(
    (resolve, reject) => (
      <RoomScene
        project={copy}
        room={copyRoom}
        resolve={resolve}
        reject={reject}
        architectureOnly={architectureOnly}
      />
    ),
    "Preparazione AR troppo lenta. Riprova.",
  );
  return { glb: model.glb, label: room.name || "Stanza" };
}

/** Esporta una stanza a grandezza reale (1:1) e crea il suo link AR dedicato. */
export async function shareRoomAr(
  project: Project,
  roomId: string,
  architectureOnly = false,
) {
  const { glb, label } = await roomModel(project, roomId, architectureOnly);
  const response = await fetch("/api/ar/room", {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-AR-Label": encodeURIComponent(label),
    },
    body: glb,
  });
  const body = await arBody(response);
  return body as {
    urls: string[];
    expiresAt: number;
    createdAt?: number;
    token?: string;
    vr?: string;
  };
}

/** Cambia la stanza sul link già aperto: stesso token, stesso QR. */
export async function updateRoomAr(
  project: Project,
  roomId: string,
  token: string,
  architectureOnly = false,
) {
  const { glb, label } = await roomModel(project, roomId, architectureOnly);
  const response = await fetch("/api/ar/room", {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-AR-Label": encodeURIComponent(label),
      "X-AR-Token": token,
    },
    body: glb,
  });
  const body = await arBody(response);
  if (typeof body.version !== "number")
    throw Error("Stanza non aggiornata: ricrea il link.");
  return body as { version: number; label: string; generatedAt?: number };
}
