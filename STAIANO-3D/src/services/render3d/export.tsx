"use client";
import { RoomCeiling3D } from "@/configurator/viewer3d/RoomCeiling3D";

import {
  Component,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { Project, Room } from "@/schemas/project";
import { projectPanoramaViews, type PanoramaSelection } from "./panorama-views";
import { ArchitectureMeshes } from "@/configurator/viewer3d/ArchitectureMeshes";
import { DeviceMeshes } from "@/configurator/viewer3d/DeviceMeshes";
import { DuctMeshes } from "@/configurator/viewer3d/DuctMeshes";
import { SceneLighting } from "@/configurator/viewer3d/SceneLighting";
import { PATH_INTERIOR_INTENSITY } from "@/configurator/viewer3d/InteriorLights";
import { SceneEffects } from "@/configurator/viewer3d/SceneEffects";
import { CameraRig } from "@/configurator/viewer3d/CameraRig";
import { CeilingReference } from "@/configurator/viewer3d/CeilingReference";
import { ComfortFlows } from "@/configurator/viewer3d/ComfortFlows";
import { EquipmentOutline } from "@/configurator/viewer3d/EquipmentOutline";
import { wallMachineTops } from "@/configurator/viewer3d/wall-equipment";
import { sceneFrame } from "@/configurator/viewer3d/scene-layout";
import type { GroundKind } from "@/configurator/viewer3d/site-geometry";
import type { SunSettings } from "@/configurator/viewer3d/sun";
import { projectOutdoorUnits } from "@/domain/hydronic/placement";
import { accumulateFrame, averageFrame, sampleOffsets } from "./accumulate";
import { encodeJpeg } from "./jpeg";
import { PathCapture } from "./path-capture";

export type ProjectPanorama = {
  title: string;
  floorId: string;
  roomId?: string;
  bytes: Uint8Array;
  mimeType: "image/jpeg";
  width: number;
  height: number;
};
export type PanoramaQuality = "fast" | "photo" | "path";
export type PanoramaOptions = PanoramaSelection & {
  floorFinish?: "oak" | "stone";
  /** Ambientazione del terreno: prato nella vista 3D, strada nei dossier. */
  ground?: GroundKind;
  /** Sole da ora, stagione e nord; null (default) = luce da studio. */
  sun?: SunSettings | null;
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
  /** "photo" accumula più campioni con jitter; "path" è il path tracer; "fast" la cattura singola. */
  quality?: PanoramaQuality;
  /** Fotogrammi da mediare; ignorato con quality "fast". */
  samples?: number;
  width?: number;
  height?: number;
};
export type { PanoramaSelection, PanoramaView } from "./panorama-views";

export const PHOTO_WIDTH = 2560;
export const PHOTO_HEIGHT = 1440;
export const PHOTO_SAMPLES = 64;
export const FAST_WIDTH = 1600;
export const FAST_HEIGHT = 900;
export const PATH_WIDTH = 2560;
export const PATH_HEIGHT = 1440;
export const PATH_SAMPLES = 64;

/** Oltre questa dimensione il costo di readPixels per campione non è più accettabile. */
const MAX_PIXELS = 4096 * 2304;
/** Tetto per i tre buffer in gioco (somma float, pixel letti, media). */
const MAX_ACCUMULATION_BYTES = 400 * 1024 * 1024;

type RenderSettings = {
  quality: PanoramaQuality;
  samples: number;
  width: number;
  height: number;
};

/** Le opzioni esplicite vincono, altrimenti il preset di qualità decide tutto. */
function renderSettings(options: PanoramaOptions): RenderSettings {
  const quality = options.quality ?? "photo";
  const preset =
    quality === "fast"
      ? { width: FAST_WIDTH, height: FAST_HEIGHT, samples: 1 }
      : quality === "path"
        ? { width: PATH_WIDTH, height: PATH_HEIGHT, samples: PATH_SAMPLES }
        : { width: PHOTO_WIDTH, height: PHOTO_HEIGHT, samples: PHOTO_SAMPLES };
  return {
    quality,
    width: Math.max(1, Math.floor(options.width ?? preset.width)),
    height: Math.max(1, Math.floor(options.height ?? preset.height)),
    samples: Math.max(1, Math.floor(options.samples ?? preset.samples)),
  };
}

/** Spigoli dell'ambiente a pavimento, soffitto e angoli, sopra ogni ostacolo. */
function RoomHighlight({ room, traced }: { room: Room; traced: boolean }) {
  const top = room.heightM;
  const edge = (
    key: string,
    position: [number, number, number],
    size: [number, number, number],
    angle = 0,
  ) => (
    <mesh key={key} position={position} rotation={[0, angle, 0]} renderOrder={10}>
      <boxGeometry args={size} />
      {/* Il path tracer non disegna sovrapposizioni: la striscia emette luce. */}
      {traced ? (
        <meshStandardMaterial
          color="#000000"
          emissive="#0090d0"
          emissiveIntensity={1.2}
        />
      ) : (
        <meshBasicMaterial
          color="#0090d0"
          toneMapped={false}
          transparent
          depthTest={false}
        />
      )}
    </mesh>
  );
  return room.polygon.flatMap((start, i) => {
    const end = room.polygon[(i + 1) % room.polygon.length];
    const dx = end.x - start.x,
      dz = end.y - start.y;
    const middle = (y: number) =>
      [(start.x + end.x) / 2, y, (start.y + end.y) / 2] as [
        number,
        number,
        number,
      ];
    const thick = 0.045;
    const along: [number, number, number] = [Math.hypot(dx, dz), thick, thick];
    const angle = -Math.atan2(dz, dx);
    return [
      edge(`f${i}`, middle(0.04), along, angle),
      edge(`c${i}`, middle(top), along, angle),
      edge(`v${i}`, [start.x, top / 2, start.y], [0.045, top, 0.045]),
    ];
  });
}

const noSelection = () => undefined;
const abortError = () =>
  new DOMException("Esportazione render annullata.", "AbortError");

/** Scarto massimo fra due matrici di camera per considerarla ferma. */
function matrixDelta(a: THREE.Matrix4, b: THREE.Matrix4): number {
  let delta = 0;
  for (let index = 0; index < 16; index++)
    delta = Math.max(delta, Math.abs(a.elements[index] - b.elements[index]));
  return delta;
}

type Accumulation = {
  width: number;
  height: number;
  sum: Float32Array;
  offsets: Float32Array;
  index: number;
  pixels: Uint8Array;
};

function beginAccumulation(
  width: number,
  height: number,
  samples: number,
): Accumulation {
  if (width < 1 || height < 1)
    throw new Error("Dimensione del canvas 3D non valida per il render.");
  if (width * height > MAX_PIXELS)
    throw new Error(
      `Risoluzione render troppo alta (${width}×${height}): il massimo è 4096×2304.`,
    );
  if (width * height * 16 > MAX_ACCUMULATION_BYTES)
    throw new Error(
      "Memoria insufficiente per accumulare i campioni del render 3D.",
    );
  return {
    width,
    height,
    sum: new Float32Array(width * height * 4),
    offsets: sampleOffsets(samples),
    index: 0,
    pixels: new Uint8Array(width * height * 4),
  };
}

export class RenderBoundary extends Component<
  { children: React.ReactNode; onError: (error: Error) => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Runs after the shared postprocessing pass, then captures the actual GPU buffer. */
function Capture({
  ready,
  quality,
  samples,
  onCapture,
  onSample,
  onError,
}: {
  ready: boolean;
  quality: PanoramaQuality;
  samples: number;
  onCapture: (bytes: Uint8Array, width: number, height: number) => void;
  onSample?: (done: number, total: number) => void;
  onError: (error: Error) => void;
}) {
  const frames = useRef(0);
  const started = useRef<number | null>(null);
  const completed = useRef(false);
  const stableFrames = useRef(0);
  const lastMatrix = useRef(new THREE.Matrix4());
  const accumulation = useRef<Accumulation | null>(null);
  const { gl } = useThree();
  useEffect(() => {
    const lost = () =>
      onError(
        new Error("Contesto WebGL perso durante la generazione del render."),
      );
    gl.domElement.addEventListener("webglcontextlost", lost);
    return () => gl.domElement.removeEventListener("webglcontextlost", lost);
  }, [gl, onError]);
  useFrame(({ gl, scene, camera }) => {
    if (completed.current || !ready) return;
    started.current ??= performance.now();
    frames.current++;
    if (frames.current < 6 || performance.now() - started.current < 120) return;
    let texturesReady = true;
    scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const material of materials)
        if (material instanceof THREE.MeshStandardMaterial)
          for (const texture of [
            material.map,
            material.normalMap,
            material.roughnessMap,
          ]) {
            const image = texture?.image;
            if (image instanceof HTMLImageElement && !image.complete)
              texturesReady = false;
          }
    });
    if (!texturesReady) return;
    if (quality === "fast") {
      completed.current = true;
      try {
        const data = gl.domElement.toDataURL("image/jpeg", 0.91);
        if (!data.startsWith("data:image/jpeg;base64,"))
          throw new Error(
            "Il dispositivo non riesce a esportare un render JPEG.",
          );
        const binary = atob(data.slice(data.indexOf(",") + 1));
        onCapture(
          Uint8Array.from(binary, (character) => character.charCodeAt(0)),
          gl.domElement.width,
          gl.domElement.height,
        );
      } catch (error) {
        onError(
          error instanceof Error
            ? error
            : new Error("Cattura render 3D non riuscita."),
        );
      }
      return;
    }
    // Lo smorzamento di OrbitControls muove la camera per qualche fotogramma
    // dopo l'inquadratura: un campione preso in movimento non si sovrappone.
    const delta = matrixDelta(camera.matrixWorld, lastMatrix.current);
    lastMatrix.current.copy(camera.matrixWorld);
    if (delta > 1e-6) {
      stableFrames.current = 0;
      return;
    }
    if (++stableFrames.current < 3) return;
    try {
      const width = gl.domElement.width;
      const height = gl.domElement.height;
      const pending = accumulation.current;
      if (!pending) {
        const next = beginAccumulation(width, height, samples);
        accumulation.current = next;
        // Il primo campione deve essere disegnato: qui i pixel appartengono
        // ancora all'inquadratura senza jitter.
        camera.setViewOffset(
          width,
          height,
          next.offsets[0],
          next.offsets[1],
          width,
          height,
        );
        return;
      }
      if (pending.width !== width || pending.height !== height)
        throw new Error(
          "La dimensione del canvas 3D è cambiata durante il render.",
        );
      const context = gl.getContext();
      context.readPixels(
        0,
        0,
        pending.width,
        pending.height,
        context.RGBA,
        context.UNSIGNED_BYTE,
        pending.pixels,
      );
      accumulateFrame(
        pending.sum,
        pending.pixels,
        pending.width,
        pending.height,
        true,
      );
      pending.index++;
      onSample?.(pending.index, samples);
      if (pending.index < samples) {
        const next = pending.index * 2;
        camera.setViewOffset(
          pending.width,
          pending.height,
          pending.offsets[next],
          pending.offsets[next + 1],
          pending.width,
          pending.height,
        );
        return;
      }
      completed.current = true;
      camera.clearViewOffset();
      accumulation.current = null;
      const rgba = averageFrame(pending.sum, samples);
      void encodeJpeg(rgba, pending.width, pending.height).then(
        (bytes) => onCapture(bytes, pending.width, pending.height),
        (error: unknown) =>
          onError(
            error instanceof Error
              ? error
              : new Error("Cattura render 3D non riuscita."),
          ),
      );
    } catch (error) {
      completed.current = true;
      camera.clearViewOffset();
      onError(
        error instanceof Error
          ? error
          : new Error("Cattura render 3D non riuscita."),
      );
    }
  }, 2);
  return null;
}

function PanoramaScene({
  project,
  floorId,
  room,
  floorFinish,
  ground,
  sun,
  quality,
  samples,
  onCapture,
  onSample,
  onError,
}: {
  project: Project;
  floorId: string;
  room?: Room;
  floorFinish?: "oak" | "stone";
  ground?: GroundKind;
  sun?: SunSettings | null;
  quality: PanoramaQuality;
  samples: number;
  onCapture: (bytes: Uint8Array, width: number, height: number) => void;
  onSample?: (done: number, total: number) => void;
  onError: (error: Error) => void;
}) {
  // La vista d'ambiente disegna tutto il piano e stringe l'inquadratura sulla
  // stanza: isolandola, i flessibili finivano mozzi nel vuoto e i plenum
  // restavano senza tubi.
  const rooms = project.rooms.filter((r) => r.floorId === floorId);
  const walls = project.walls.filter((w) => w.floorId === floorId);
  const fullFrame = sceneFrame(
    walls,
    rooms,
    project.projectSettings.defaultHeightM,
    projectOutdoorUnits(project).filter((unit) => unit.floorId === floorId),
  );
  const margin = 0.2;
  const frame = room
    ? {
        minX: Math.min(...room.polygon.map((point) => point.x)) - margin,
        maxX: Math.max(...room.polygon.map((point) => point.x)) + margin,
        minZ: Math.min(...room.polygon.map((point) => point.y)) - margin,
        maxZ: Math.max(...room.polygon.map((point) => point.y)) + margin,
        height: room.heightM,
      }
    : fullFrame;
  // Solo radiatori: il render mostra il calore, altrimenti l'aria trattata.
  const flowMode =
    project.radiators.length > 0 &&
    !project.airTerminals.length &&
    !project.hvacSystems.some((system) => system.indoorUnits.length)
      ? "heat"
      : "cool";
  const [cutWallIds, setCutWallIds] = useState(new Set<string>());
  const [materialsReady, setMaterialsReady] = useState(false);
  const onArchitectureReady = useCallback(() => setMaterialsReady(true), []);
  const pathMode = quality === "path";
  return (
    <Canvas
      dpr={1}
      shadows={{ type: THREE.PCFShadowMap }}
      gl={{
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
        toneMapping: THREE.ACESFilmicToneMapping,
        // Il path tracer somma i rimbalzi: stessa esposizione brucerebbe i bianchi.
        toneMappingExposure: quality === "path" ? 0.85 : 1.05,
      }}
      camera={{ fov: 38, near: 0.02, far: 10000 }}
      frameloop="always"
      fallback={<span>WebGL non disponibile per il render 3D.</span>}
    >
      <Suspense fallback={null}>
        <SceneLighting
          frame={fullFrame}
          rooms={rooms}
          shadowKey={`${[...cutWallIds].sort().join(",")}|${materialsReady ? "pronto" : "carica"}`}
          ground={ground}
          sun={sun}
          shadowMapSize={4096}
          dome={!pathMode}
          stage={room ? "studio" : "site"}
          interiorLights={pathMode}
          interiorLightIntensity={
            pathMode ? PATH_INTERIOR_INTENSITY : undefined
          }
        />
        <ArchitectureMeshes
          walls={walls}
          rooms={rooms}
          openings={project.openings}
          project={project}
          defaultHeightM={project.projectSettings.defaultHeightM}
          selection={[]}
          onSelect={noSelection}
          cutWallIds={cutWallIds}
          realistic
          cutKeepM={wallMachineTops(project, floorId)}
          floorFinish={floorFinish}
          onReady={onArchitectureReady}
        />
        <DeviceMeshes
          project={project}
          activeFloorId={floorId}
          selection={[]}
          onSelect={noSelection}
          ghostBeams
          realistic
        />
        {/* Canali e flessibili fanno parte del dettaglio d'ambiente. */}
        <DuctMeshes
          project={project}
          activeFloorId={floorId}
          editable={false}
          flowMode={flowMode}
          realistic
        />
        {/* Volume dell'ambiente, sempre in primo piano: dice quale si guarda. */}
        {room ? <RoomHighlight room={room} traced={pathMode} /> : null}
        {/* Il path tracer non gestisce gli shader dei flussi né i contorni:
            meglio niente sovrapposizioni finte che macchie nere. */}
        {pathMode ? null : (
          <>
            <ComfortFlows
              project={project}
              floorId={floorId}
              mode={flowMode}
              roomId={room?.id}
              includeDucted
            />
            <EquipmentOutline />
          </>
        )}
        {/* Soffitti e controsoffitti trasparenti taglierebbero la vista dall'alto. */}
        {pathMode
          ? null
          : rooms.map((r) => (
              <RoomCeiling3D
                key={r.id}
                project={project}
                room={r}
                transparent
              />
            ))}
        {pathMode
          ? null
          : rooms
              .filter((r) =>
                project.airTerminals.some(
                  (t) =>
                    t.roomId === r.id &&
                    t.mounting === "ceiling" &&
                    !t.legacyUnverified,
                ),
              )
              .map((r) => <CeilingReference key={r.id} room={r} />)}
        <CameraRig
            frame={frame}
            top={false}
            fitKey={`${floorId}|${room?.id ?? ""}`}
            fitScale={room ? 0.8 : 1}
            walls={walls}
            rooms={rooms}
            cutaway
            onCutWalls={setCutWallIds}
          />
        <SceneEffects
          enabled={!pathMode && walls.length < 150}
          interactive={false}
        />
        {pathMode ? (
          <PathCapture
            ready={materialsReady}
            samples={samples}
            onCapture={onCapture}
            onSample={onSample}
            onError={onError}
          />
        ) : (
          <Capture
            ready={materialsReady}
            quality={quality}
            samples={samples}
            onCapture={onCapture}
            onSample={onSample}
            onError={onError}
          />
        )}
      </Suspense>
    </Canvas>
  );
}

type RenderedView = { bytes: Uint8Array; width: number; height: number };

async function renderView(
  project: Project,
  floorId: string,
  room: Room | undefined,
  options: PanoramaOptions,
  settings: RenderSettings,
  onSample?: (done: number, total: number) => void,
): Promise<RenderedView> {
  options.signal?.throwIfAborted();
  const container = document.createElement("div");
  container.dataset.staianoRenderExport = "true";
  Object.assign(container.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: `${settings.width}px`,
    height: `${settings.height}px`,
    pointerEvents: "none",
    overflow: "hidden",
  });
  document.body.appendChild(container);
  const root = createRoot(container);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let abortListener: (() => void) | undefined;
  try {
    return await new Promise<RenderedView>((resolve, reject) => {
      let settled = false;
      const succeed = (bytes: Uint8Array, width: number, height: number) => {
        if (!settled) {
          settled = true;
          resolve({ bytes, width, height });
        }
      };
      const fail = (error: Error) => {
        if (!settled) {
          settled = true;
          reject(error);
        }
      };
      abortListener = () => fail(abortError());
      options.signal?.addEventListener("abort", abortListener, { once: true });
      if (options.signal?.aborted) {
        abortListener();
        return;
      }
      const budget =
        settings.quality === "fast"
          ? 30000
          : settings.quality === "path"
            ? 600000
            : Math.min(180000, Math.max(30000, settings.samples * 900));
      timeout = setTimeout(
        () =>
          fail(
            new Error(
              "Render 3D non disponibile o troppo lento. Verifica la vista 3D e riprova: il dossier richiede il render.",
            ),
          ),
        budget,
      );
      root.render(
        <RenderBoundary onError={fail}>
          <PanoramaScene
            project={project}
            floorId={floorId}
            room={room}
            floorFinish={options.floorFinish ?? project.floorFinish ?? "oak"}
            ground={options.ground}
            sun={options.sun}
            quality={settings.quality}
            samples={settings.samples}
            onCapture={succeed}
            onSample={onSample}
            onError={fail}
          />
        </RenderBoundary>,
      );
    });
  } finally {
    if (timeout) clearTimeout(timeout);
    if (abortListener)
      options.signal?.removeEventListener("abort", abortListener);
    // Never remove DOM owned by a live React root.
    root.unmount();
    if (container.parentNode === document.body)
      document.body.removeChild(container);
  }
}

/**
 * Floor views plus optional views for each room. Il chiamante fornisce lo
 * snapshot locale (un solo clone per percorso): qui non se ne fa un secondo.
 */
export async function renderProjectPanoramas(
  project: Project,
  options: PanoramaOptions = {},
): Promise<ProjectPanorama[]> {
  if (typeof document === "undefined")
    throw new Error("I render 3D richiedono un browser con WebGL.");
  options.signal?.throwIfAborted();
  const settings = renderSettings(options);
  const snapshot = project;
  const views = projectPanoramaViews(snapshot, options);
  const images: ProjectPanorama[] = [];
  for (const [index, view] of views.entries()) {
    options.signal?.throwIfAborted();
    const prefix = `Render ${index + 1}/${views.length}: ${view.title}`;
    options.onProgress?.(prefix);
    const onSample =
      options.onProgress && settings.samples > 1
        ? (done: number, total: number) => {
            if (done % 8 !== 0 && done < total) return;
            options.onProgress?.(`${prefix} — campione ${done}/${total}`);
          }
        : undefined;
    const viewOptions = { ...options, sun: view.room ? null : options.sun };
    let rendered: RenderedView;
    try {
      rendered = await renderView(
        snapshot,
        view.floorId,
        view.room,
        // Il sole serve alla panoramica; dentro un ambiente la luce da studio
        // resta uniforme e leggibile su apparecchi e quote.
        viewOptions,
        settings,
        onSample,
      );
    } catch (error) {
      // Path tracing non disponibile o troppo lento: meglio il raster che un
      // dossier senza immagine.
      if (settings.quality !== "path") throw error;
      options.onProgress?.(
        `${prefix} — path tracing non riuscito, uso il raster`,
      );
      const fallback = renderSettings({ ...options, quality: "photo" });
      rendered = await renderView(
        snapshot,
        view.floorId,
        view.room,
        viewOptions,
        fallback,
        undefined,
      );
    }
    images.push({
      title: view.title,
      floorId: view.floorId,
      ...(view.room ? { roomId: view.room.id } : {}),
      bytes: rendered.bytes,
      mimeType: "image/jpeg",
      width: rendered.width,
      height: rendered.height,
    });
  }
  return images;
}


