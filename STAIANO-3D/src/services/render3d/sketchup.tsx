"use client";
import { RoomCeiling3D } from "@/configurator/viewer3d/RoomCeiling3D";
import { Suspense, useCallback, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { Project } from "@/schemas/project";
import {
  MAX_SKETCHUP_BYTES,
  type SketchupModel,
} from "@/services/export/sketchup-schema";
import { PayloadTooLargeError } from "@/utils/payload-size";
import { ArchitectureMeshes } from "@/configurator/viewer3d/ArchitectureMeshes";
import { DeviceMeshes } from "@/configurator/viewer3d/DeviceMeshes";
import { DuctMeshes } from "@/configurator/viewer3d/DuctMeshes";
import { sketchupMeshes } from "./sketchup-geometry";
import {
  createSketchupLoadTracker,
  sketchupCaptureReady,
  type SketchupLoadTracker,
} from "./sketchup-gate";
import { RenderBoundary } from "./export";
import { downloadFile } from "@/services/project/format";

const noSelection = () => {};
export type SketchupDownloadOpts = {
  onlySketchupId?: string;
  fileBase?: string;
};
type SketchupKeep = (
  mesh: THREE.Mesh,
  groupUserData: Record<string, unknown>,
) => boolean;
function Capture({
  group,
  ready,
  tracker,
  resolve,
  reject,
  keep,
}: {
  group: React.RefObject<THREE.Group | null>;
  ready: boolean;
  /** Tracker installato prima del render della scena (vedi modelGeometry). */
  tracker: SketchupLoadTracker;
  resolve: (meshes: SketchupModel["meshes"]) => void;
  reject: (error: Error) => void;
  keep?: SketchupKeep;
}) {
  const finished = useRef(false);
  useFrame(() => {
    if (!ready || !group.current || finished.current) return;
    tracker.frames++;
    if (!sketchupCaptureReady(tracker.snapshot(Date.now()))) return;
    finished.current = true;
    try {
      resolve(sketchupMeshes(group.current, undefined, keep));
    } catch (error) {
      reject(
        error instanceof Error
          ? error
          : Error("Geometrie SKP non esportabili."),
      );
    }
  });
  return null;
}
function ModelScene({
  project,
  floorId,
  tracker,
  resolve,
  reject,
  keep,
}: {
  project: Project;
  floorId: string;
  tracker: SketchupLoadTracker;
  resolve: (meshes: SketchupModel["meshes"]) => void;
  reject: (error: Error) => void;
  keep?: SketchupKeep;
}) {
  const group = useRef<THREE.Group>(null);
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  return (
    <Canvas
      frameloop="always"
      dpr={1}
      gl={{ antialias: false }}
      fallback={<span>WebGL non disponibile.</span>}
    >
      <Suspense fallback={null}>
        <group ref={group} name="Auris">
          <group name="Planimetria e muri">
            <ArchitectureMeshes
              walls={project.walls.filter((w) => w.floorId === floorId)}
              rooms={project.rooms.filter((r) => r.floorId === floorId)}
              openings={project.openings}
              project={project}
              defaultHeightM={project.projectSettings.defaultHeightM}
              floorFinish={project.floorFinish ?? "oak"}
              realistic
              selection={[]}
              onSelect={noSelection}
              onReady={onReady}
            />
            {project.rooms
              .filter((r) => r.floorId === floorId)
              .map((r) => (
                <RoomCeiling3D
                  key={r.id}
                  project={project}
                  room={r}
                  transparent={false}
                />
              ))}
          </group>
          <group name="Apparecchi">
            {/* Niente showHydronicPipes: i tubi acqua (mandata rossa/ritorno
                blu) non viaggiano in SKP; pompa di calore, radiatori,
                canali aria e unità split restano. */}
            <DeviceMeshes
              project={project}
              activeFloorId={floorId}
              realistic
              selection={[]}
              onSelect={noSelection}
            />
          </group>
          <group name="Canalizzazioni">
            <DuctMeshes
              project={project}
              activeFloorId={floorId}
              animated={false}
              realistic
              simplified
            />
          </group>
        </group>
        <Capture
          group={group}
          ready={ready}
          tracker={tracker}
          resolve={resolve}
          reject={reject}
          keep={keep}
        />
      </Suspense>
    </Canvas>
  );
}

async function modelGeometry(
  project: Project,
  floorId: string,
  keep?: SketchupKeep,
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
  container.dataset.staianoSkpExport = "true";
  document.body.appendChild(container);
  const root = createRoot(container);
  // Tracker agganciato PRIMA del render: i loader GLB partono in render
  // (Suspense dei boundary locali), prima di qualunque effect. Dentro la
  // sezione serializzata dal mutex di downloadSketchup.
  const tracker = createSketchupLoadTracker();
  tracker.install(THREE.DefaultLoadingManager);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<SketchupModel["meshes"]>((resolve, reject) => {
      timeout = setTimeout(
        () =>
          reject(
            Error(
              "Preparazione SKP troppo lenta. Verifica la vista 3D e riprova.",
            ),
          ),
        30000,
      );
      root.render(
        <RenderBoundary onError={reject}>
          <ModelScene
            project={project}
            floorId={floorId}
            tracker={tracker}
            resolve={resolve}
            reject={reject}
            keep={keep}
          />
        </RenderBoundary>,
      );
    });
  } finally {
    if (timeout) clearTimeout(timeout);
    // Cleanup a garanzie indipendenti: un errore in un passo non salta gli
    // altri né sostituisce un reject già avvenuto; l'uninstall avviene
    // comunque (niente wrapper morti sul manager globale).
    try {
      root.unmount();
    } catch {
      /* best-effort */
    }
    try {
      container.remove();
    } catch {
      /* best-effort */
    }
    tracker.uninstall(THREE.DefaultLoadingManager);
  }
}
async function pngBackground(
  background: NonNullable<SketchupModel["background"]>,
) {
  if (background.widthPx * background.heightPx > 40000000)
    throw Error(
      "Planimetria troppo grande per SKP. Riduci la risoluzione dello sfondo.",
    );
  if (background.dataUrl.startsWith("data:image/png;base64,"))
    return background;
  const image = new Image();
  image.src = background.dataUrl;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw Error("Conversione dello sfondo non disponibile.");
  context.drawImage(image, 0, 0);
  return {
    ...background,
    dataUrl: canvas.toDataURL("image/png"),
    widthPx: canvas.width,
    heightPx: canvas.height,
  };
}

async function downloadSketchupNow(
  project: Project,
  floorId: string,
  opts?: SketchupDownloadOpts,
) {
  const snapshot = structuredClone(project),
    floor = snapshot.floors.find((f) => f.id === floorId);
  if (!floor) throw Error("Piano non disponibile.");
  const status = await fetch("/api/export/sketchup", { cache: "no-store" });
  if (!status.ok || !(await status.json()).available)
    throw Error(
      "Esportazione SKP richiede SketchUp installato sul PC del server.",
    );
  const only = opts?.onlySketchupId;
  const meshes = await modelGeometry(
    snapshot,
    floorId,
    only ? (_mesh, ud) => ud.sketchupId === only : undefined,
  );
  if (only && !meshes.length)
    throw Error("Nessun modello esportabile per la selezione.");
  const background = only
    ? null
    : floor.background
      ? await pngBackground(floor.background)
      : null;
  const controller = new AbortController(),
    timeout = setTimeout(() => controller.abort(), 150000);
  try {
    // Blob.size misura i byte UTF-8 senza la copia di TextEncoder; il Blob
    // stesso va in fetch senza riserializzare la stringa.
    const body = new Blob(
      [
        JSON.stringify({
          name: only
            ? (opts?.fileBase ?? meshes[0].name)
            : `${snapshot.name} - ${floor.name}`,
          meshes,
          background,
        }),
      ],
      { type: "application/json" },
    );
    if (body.size > MAX_SKETCHUP_BYTES) {
      const MB = 1024 * 1024;
      throw new PayloadTooLargeError(
        `Il modello SKP è troppo grande: ${(body.size / MB).toFixed(1).replace(".", ",")} MB, il limite è ${Math.round(MAX_SKETCHUP_BYTES / MB)} MB. Elimina sfondi o immagini non necessari, oppure dividi il progetto.`,
      );
    }
    const response = await fetch("/api/export/sketchup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal: controller.signal,
    });
    if (!response.ok) {
      const error = await response.json();
      throw Error(error.message || "Esportazione SKP non riuscita.");
    }
    const name = (only
      ? (opts?.fileBase ?? meshes[0].name)
      : `${snapshot.name}-${floor.name}`
    )
      .replace(/[^a-zA-Z0-9àèéìòù _-]/g, "")
      .slice(0, 130);
    downloadFile(`${name || "Auris"}.skp`, await response.blob());
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Export serializzati: due catture sovrapposte condividerebbero il
 * DefaultLoadingManager globale (callback e quiete). Un download aspetta
 * la fine del precedente prima di agganciare callback e scena.
 */
let exportQueue: Promise<unknown> = Promise.resolve();
export function downloadSketchup(
  project: Project,
  floorId: string,
  opts?: SketchupDownloadOpts,
) {
  const run = exportQueue.then(
    () => downloadSketchupNow(project, floorId, opts),
    () => downloadSketchupNow(project, floorId, opts),
  );
  exportQueue = run.then(
    () => {},
    () => {},
  );
  return run;
}
