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

const noSelection = () => {};
type HouseExport = { glb: ArrayBuffer; rooms: HouseRoomTarget[] };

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

/** GLTFExporter disegna le texture su canvas: i DataTexture procedurali (flessibili, pietra, intonaco) vanno copiati su canvas, senza toccare quelle condivise col 3D. */
function bakeDataTextures(root: THREE.Object3D) {
  const baked = new Map<THREE.Texture, THREE.CanvasTexture>();
  const bake = (texture: THREE.Texture) => {
    const data = (texture.image as { data?: Uint8Array } | null)?.data;
    if (
      !(texture instanceof THREE.DataTexture) ||
      !(data instanceof Uint8Array)
    )
      return texture;
    let copy = baked.get(texture);
    if (!copy) {
      const { width, height } = texture.image;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas
        .getContext("2d")!
        .putImageData(
          new ImageData(new Uint8ClampedArray(data), width, height),
          0,
          0,
        );
      copy = new THREE.CanvasTexture(canvas);
      copy.wrapS = texture.wrapS;
      copy.wrapT = texture.wrapT;
      copy.colorSpace = texture.colorSpace;
      baked.set(texture, copy);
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
      if (!slots.some(([, texture]) => bake(texture) !== texture))
        return material;
      let clone = clones.get(material);
      if (!clone) {
        clone = material.clone();
        for (const [slot, texture] of slots)
          (clone as unknown as Record<string, THREE.Texture>)[slot] =
            bake(texture);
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
    bakeDataTextures(root);
    new GLTFExporter().parse(
      root,
      (result) =>
        result instanceof ArrayBuffer
          ? resolve({ glb: result, rooms })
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

/** Un solo ambiente, alla sua misura vera: si appoggia al pavimento e si gira intorno. */
function RoomScene({
  project,
  room,
  resolve,
  reject,
}: {
  project: Project;
  room: Project["rooms"][number];
  resolve: (result: HouseExport) => void;
  reject: (error: Error) => void;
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
          />
          <DeviceMeshes
            project={project}
            activeFloorId={floor.id}
            selection={[]}
            isolatedRoomId={room.id}
            onSelect={noSelection}
            showHydronicPipes
          />
          <DuctMeshes
            project={project}
            activeFloorId={floor.id}
            roomId={room.id}
            animated={false}
          />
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

/** Esporta tutti i piani in GLB e crea il link AR da 30 minuti. */
export async function shareHouseAr(project: Project) {
  if (
    !project.floors.length ||
    (!project.walls.length && !project.rooms.length)
  )
    throw Error("Disegna almeno un muro o una stanza prima di condividere.");
  const house = await houseGlb(structuredClone(project));
  // Le stanze viaggiano in un header: sotto il limite di 16 KB di Node.
  const rooms = house.rooms.slice(0, 200);
  let header = encodeURIComponent(JSON.stringify(rooms));
  // shortcut: oltre ~12 KB si perdono le stanze in coda, portare la lista nel body se serve.
  while (rooms.length && header.length > 12_000) {
    rooms.pop();
    header = encodeURIComponent(JSON.stringify(rooms));
  }
  const response = await fetch("/api/ar/house", {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-AR-Label": encodeURIComponent(project.name),
      "X-AR-Rooms": header,
    },
    body: house.glb,
  });
  const body = await arBody(response);
  return body as {
    urls: string[];
    expiresAt: number;
    vr?: string;
    token?: string;
    rooms?: HouseRoomTarget[];
  };
}

/** GLB della stanza 1:1, già validato: lo usano creazione e cambio stanza. */
async function roomModel(project: Project, roomId: string) {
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
      />
    ),
    "Preparazione AR troppo lenta. Riprova.",
  );
  return { glb: model.glb, label: room.name || "Stanza" };
}

/** Esporta una stanza a grandezza reale (1:1) e crea il suo link AR dedicato. */
export async function shareRoomAr(project: Project, roomId: string) {
  const { glb, label } = await roomModel(project, roomId);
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
    token?: string;
    vr?: string;
  };
}

/** Cambia la stanza sul link già aperto: stesso token, stesso QR. */
export async function updateRoomAr(
  project: Project,
  roomId: string,
  token: string,
) {
  const { glb, label } = await roomModel(project, roomId);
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
  return body as { version: number; label: string };
}
