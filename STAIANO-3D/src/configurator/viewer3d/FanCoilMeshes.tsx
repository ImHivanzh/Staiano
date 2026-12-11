"use client";

import { Suspense, useEffect, useMemo } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Project, Selection } from "@/schemas/project";
import {
  fanCoilPanelDimensions,
  fanCoilDefaultPanelType,
  fanCoilProductAtVersion,
  isConcealedFanCoil,
  isDuctedFanCoil,
  fanCoilInstallationAccessories,
  fanCoilAccessoryKey,
  airLeafCeilingGrilleMm,
  type FanCoilProduct,
} from "@/domain/catalogs/fan-coils";
import {
  fanCoilVerticalSizeMm,
  type FanCoilPlacement,
} from "@/domain/fan-coils/placement";
import { airMachineDimensions } from "@/domain/fan-coils/air";
import { fanCoilModelUrl } from "@/domain/catalogs/fan-coil-models";
import { DuctedMachineBody } from "./DuctedMachineBody";
import { ModelAssetBoundary } from "./ModelAssetBoundary";
import GreeDuctedBody from "./GreeDuctedBody";

const box = new THREE.BoxGeometry(1, 1, 1);
const plane = new THREE.PlaneGeometry(1, 1);
const coating = new THREE.MeshStandardMaterial({
  color: "#f4f3ef",
  roughness: 0.3,
  metalness: 0,
});
const concealedShell = new THREE.MeshStandardMaterial({
  color: "#bec9cc",
  roughness: 0.4,
  metalness: 0.95,
});
const recessedPanel = new THREE.MeshStandardMaterial({
  color: "#f4f4f1",
  roughness: 0.34,
  metalness: 0,
});
const recess = new THREE.MeshStandardMaterial({
  color: "#25343b",
  roughness: 0.8,
  side: THREE.DoubleSide,
});
const topGrille = new THREE.MeshStandardMaterial({
  color: "#7d8083",
  roughness: 0.5,
  metalness: 0.1,
});
const foot = new THREE.CylinderGeometry(1, 1, 1, 24);
const outline = new THREE.LineBasicMaterial({
  color: "#00a9b8",
  transparent: true,
  opacity: 0.85,
});

export function createFanCoilGrilleBars({
  faceW,
  faceH,
  faceD,
  ceiling,
  finCount,
  returnHeight,
  returnY,
  grilleZ,
  material,
  longitudinal = false,
  concealedDucted = false,
  topBars = true,
}: {
  faceW: number;
  faceH: number;
  faceD: number;
  ceiling: boolean;
  finCount: number;
  returnHeight: number;
  returnY: number;
  grilleZ: number;
  material: THREE.Material;
  longitudinal?: boolean;
  concealedDucted?: boolean;
  topBars?: boolean;
}) {
  const result = new THREE.InstancedMesh(
    box,
    material,
    concealedDucted
      ? 0
      : finCount + (ceiling ? 3 : longitudinal ? 6 : topBars ? 18 : 0),
  );
  if (concealedDucted) return result;
  result.castShadow = true;
  const transform = new THREE.Object3D();
  let index = 0;
  const addBar = (
    position: [number, number, number],
    scale: [number, number, number],
  ) => {
    transform.position.set(...position);
    transform.scale.set(...scale);
    transform.rotation.set(0, 0, 0);
    transform.updateMatrix();
    result.setMatrixAt(index++, transform.matrix);
  };
  for (let i = 0; i < finCount; i++)
    addBar(
      [
        0,
        returnY - returnHeight / 2 + (returnHeight * (i + 0.5)) / finCount,
        grilleZ,
      ],
      [faceW * 0.86, Math.min(0.004, (returnHeight / finCount) * 0.3), 0.002],
    );
  if (ceiling)
    for (let i = 0; i < 3; i++)
      addBar(
        [0, faceH * (0.292 + i * 0.034), grilleZ],
        [faceW * 0.86, faceH * 0.012, 0.003],
      );
  else if (longitudinal)
    for (let i = 0; i < 6; i++)
      addBar(
        [0, faceH / 2 + 0.0003, faceD * (-0.26 + i * 0.104)],
        [faceW * 0.86, 0.002, faceD * 0.035],
      );
  else if (topBars)
    for (let i = 0; i < 18; i++)
      addBar(
        [faceW * (-0.41 + (0.82 * i) / 17), faceH / 2 + 0.0003, 0],
        [0.004, 0.002, faceD * 0.63],
      );
  result.instanceMatrix.needsUpdate = true;
  result.computeBoundingSphere();
  return result;
}

/**
 * Posa a soffitto senza pannello estetico: dal basso restano solo le due griglie
 * a profilo ricurvo montate nel cartongesso. Il corpo è dentro il controsoffitto
 * e non viene disegnato, così non spunta fuori dalla stanza.
 */
function CeilingGrilles({
  product,
  depthM,
  supply,
  intake,
  white,
}: {
  product: FanCoilProduct;
  depthM: number;
  supply: boolean;
  intake: boolean;
  white: boolean;
}) {
  const grille = airLeafCeilingGrilleMm(product);
  if (!grille) return null;
  const plateMaterial = white ? recessedPanel : topGrille;
  const plate = (
    key: string,
    widthMm: number,
    heightMm: number,
    side: -1 | 1,
  ) => {
    const height = heightMm / 1000;
    return (
      <group
        key={key}
        position={[
          0,
          side * (depthM / 2 + 0.06 + height / 2),
          depthM / 2 + 0.004,
        ]}
      >
        <mesh
          geometry={box}
          material={plateMaterial}
          scale={[widthMm / 1000, height, grille.depthMm / 1000]}
          castShadow
        />
        {[-1.5, -0.5, 0.5, 1.5].map((row) => (
          <mesh
            key={row}
            geometry={box}
            material={recess}
            position={[0, row * height * 0.19, grille.depthMm / 2000 + 0.001]}
            scale={[(widthMm / 1000) * 0.92, height * 0.06, 0.002]}
          />
        ))}
      </group>
    );
  };
  return (
    <>
      {supply &&
        plate("mandata", grille.supply.widthMm, grille.supply.heightMm, -1)}
      {intake &&
        plate("ripresa", grille.intake.widthMm, grille.intake.heightMm, 1)}
    </>
  );
}

/** Body and grilles are schematic; AirLeaf cover panels use official dimensions. */
function FanCoilBody({
  unit,
  selected,
}: {
  unit: FanCoilPlacement;
  selected: boolean;
}) {
  const w = unit.widthMm / 1000,
    h = unit.heightMm / 1000,
    d = unit.depthMm / 1000;
  const ceiling = unit.mounting === "ceiling";
  const product = fanCoilProductAtVersion(unit.productId, unit.catalogVersion);
  const concealed: boolean = Boolean(isConcealedFanCoil(product));
  const concealedDucted: boolean =
    concealed && Boolean(isDuctedFanCoil(product));
  const aermec = product?.manufacturer === "Aermec" && !concealed;
  const innova = product?.manufacturer === "Innova";
  // Foto Innova SL/SLS: fronte liscio con una sola feritoia bassa. Disegno Olimpia Bi2: fronte liscio.
  const slimInnova = innova && !concealed && !ceiling;
  const smoothFront =
    product?.manufacturer === "Olimpia Splendid" && !concealed && !ceiling;
  const slim = slimInnova || smoothFront;
  const shell = concealed ? concealedShell : coating;
  // Foto Aermec FCZ: due piedini cilindrici sotto il mobile, dentro l'ingombro salvato.
  const footM = aermec && !ceiling ? Math.min(0.07, h * 0.12) : 0;
  const panel = product
    ? fanCoilPanelDimensions(
        product,
        unit.panelType ?? fanCoilDefaultPanelType(product, unit.mounting),
      )
    : null;
  const hasPanel = panel !== null;
  // Un accessorio deselezionato in scheda sparisce anche dal disegno: senza
  // pannello estetico la posa a soffitto mostra solo le griglie nel cartongesso.
  const removedAccessories = unit.accessoriesOff ?? [];
  const accessories = product
    ? fanCoilInstallationAccessories(
        product,
        unit.mounting,
        unit.panelType ?? fanCoilDefaultPanelType(product, unit.mounting),
        unit.coverType,
        { telescopicDuct: unit.telescopicDuct, grilleColor: unit.grilleColor },
      )
    : [];
  const accessoryShown = (role: "panel" | "supply-grille" | "intake-grille") =>
    accessories.some(
      (item) =>
        item.role === role &&
        !removedAccessories.includes(fanCoilAccessoryKey(item)),
    );
  const panelShown = hasPanel && accessoryShown("panel");
  const faceW = (panel?.widthMm ?? unit.widthMm) / 1000;
  const faceH = (panel?.heightMm ?? unit.heightMm) / 1000;
  const faceD = (panel?.depthMm ?? unit.depthMm) / 1000;
  const body = useMemo(
    () =>
      new RoundedBoxGeometry(
        w,
        h - footM,
        d,
        3,
        concealed
          ? 0.003
          : Math.min(aermec ? 0.055 : innova ? 0.006 : 0.018, h / 8, d / 4),
      ),
    [w, h, d, concealed, aermec, innova, footM],
  );
  const edges = useMemo(() => {
    const geometry = new THREE.BoxGeometry(faceW, faceH, faceD);
    const result = new THREE.EdgesGeometry(geometry);
    geometry.dispose();
    return result;
  }, [faceW, faceH, faceD]);
  const cover = useMemo(() => {
    if (!panelShown) return null;
    return new RoundedBoxGeometry(faceW, faceH, faceD, 3, 0.004);
  }, [panelShown, faceW, faceH, faceD]);
  useEffect(
    () => () => {
      body.dispose();
      edges.dispose();
      cover?.dispose();
    },
    [body, edges, cover],
  );
  const grilleZ = d / 2 + 0.0003;
  const returnHeight =
    faceH *
    (ceiling
      ? 0.24
      : aermec
        ? 0.08
        : smoothFront
          ? 0.03
          : slimInnova
            ? h < 0.45
              ? 0.15
              : 0.075
            : 0.19);
  const returnY = aermec
    ? -faceH / 2 + footM + returnHeight / 2 + 0.01
    : -faceH *
      (ceiling
        ? 0.29
        : smoothFront
          ? 0.46
          : slimInnova
            ? h < 0.45
              ? 0.28
              : 0.41
            : 0.31);
  const finCount = Math.min(12, Math.max(4, Math.round(returnHeight / 0.017)));
  const bars = useMemo(
    () =>
      createFanCoilGrilleBars({
        faceW,
        faceH,
        faceD,
        ceiling,
        finCount,
        returnHeight,
        returnY,
        grilleZ,
        material: aermec ? topGrille : shell,
        longitudinal: aermec,
        concealedDucted,
        topBars: !slim,
      }),
    [
      ceiling,
      faceD,
      faceH,
      faceW,
      finCount,
      grilleZ,
      returnHeight,
      returnY,
      shell,
      aermec,
      concealedDucted,
      slim,
    ],
  );
  useEffect(
    () => () => {
      bars.dispose();
    },
    [bars],
  );
  // RSI e SLSI condividono cassaforma e pannello estetico della SLI (stesse quote di catalogo).
  const sliLike = ["AirLeaf SLI", "AirLeaf RSI", "AirLeaf SLSI"].includes(
    product?.family ?? "",
  );
  if (sliLike && panelShown) {
    const fallback = cover && (
      <mesh geometry={cover} material={recessedPanel} />
    );
    return (
      <>
        {/* A soffitto il corpo è dentro il controsoffitto: dal basso si vede solo
          il pannello a filo, non la scatola appoggiata sopra il cartongesso. */}
        {!ceiling && (
          <ModelAssetBoundary
            fallback={<mesh geometry={body} material={shell} />}
          >
            <Suspense fallback={<mesh geometry={body} material={shell} />}>
              <GreeDuctedBody
                url="/models/hvac/innova-sli-core-realistic.glb"
                width={w}
                height={h}
                depth={d}
                selected={selected}
              />
            </Suspense>
          </ModelAssetBoundary>
        )}
        <group position={[0, 0, d / 2 - faceD / 2]}>
          <ModelAssetBoundary fallback={fallback}>
            <Suspense fallback={fallback}>
              <GreeDuctedBody
                url="/models/hvac/innova-sli-panel-realistic.glb"
                width={faceW}
                height={faceH}
                depth={faceD}
                selected={selected}
              />
            </Suspense>
          </ModelAssetBoundary>
        </group>
        {selected && (
          <lineSegments geometry={edges} material={outline} renderOrder={3} />
        )}
      </>
    );
  }
  if (product?.family.startsWith("Filomuro")) {
    const fallback = <mesh geometry={body} material={shell} />;
    return (
      <ModelAssetBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <GreeDuctedBody
            url={
              product.family === "Filomuro Incasso"
                ? "/models/hvac/innova-filomuro-incasso-realistic.glb"
                : "/models/hvac/innova-filomuro-realistic.glb"
            }
            width={w}
            height={h}
            depth={d}
            selected={selected}
          />
        </Suspense>
      </ModelAssetBoundary>
    );
  }
  if (product?.family === "AirLeaf SL" || product?.family === "AirLeaf SLS") {
    const fallback = <mesh geometry={body} material={shell} />;
    const variant = product.family === "AirLeaf SL" ? "sl" : "sls";
    return (
      <ModelAssetBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <GreeDuctedBody
            url={`/models/hvac/innova-airleaf-${variant}-realistic.glb`}
            width={w}
            height={h}
            depth={d}
            selected={selected}
          />
        </Suspense>
      </ModelAssetBoundary>
    );
  }
  if (product?.family === "OSMO SL") {
    const fallback = <mesh geometry={body} material={shell} />;
    return (
      <ModelAssetBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <GreeDuctedBody
            url="/models/hvac/innova-osmo-sl-realistic.glb"
            width={w}
            height={h}
            depth={d}
            selected={selected}
          />
        </Suspense>
      </ModelAssetBoundary>
    );
  }
  if (sliLike && !panelShown && ceiling && product) {
    return (
      <CeilingGrilles
        product={product}
        depthM={d}
        supply={accessoryShown("supply-grille")}
        intake={accessoryShown("intake-grille")}
        white={unit.grilleColor === "white"}
      />
    );
  }
  if (sliLike && !panelShown) {
    const fallback = <mesh geometry={body} material={shell} />;
    return (
      <ModelAssetBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <GreeDuctedBody
            url="/models/hvac/innova-sli-core-realistic.glb"
            width={w}
            height={h}
            depth={d}
            selected={selected}
          />
        </Suspense>
      </ModelAssetBoundary>
    );
  }
  const olimpiaModel =
    !concealed && product?.manufacturer === "Olimpia Splendid"
      ? { "Bi2 Air": "olimpia-bi2-air", "Bi2 Smart S1": "olimpia-bi2-smart" }[
          product.family
        ]
      : undefined;
  if (olimpiaModel) {
    const fallback = <mesh geometry={body} material={shell} />;
    return (
      <ModelAssetBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <GreeDuctedBody
            url={`/models/hvac/${olimpiaModel}-realistic.glb`}
            width={w}
            height={h}
            depth={d}
            selected={selected}
          />
        </Suspense>
      </ModelAssetBoundary>
    );
  }
  // FÄRNA e famiglia Ducto: GLB da scripts/blender/innova-farna.py e innova-ducto.py.
  const dedicated = fanCoilModelUrl(product);
  if (dedicated) {
    const fallback = <mesh geometry={body} material={shell} />;
    return (
      <ModelAssetBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <GreeDuctedBody
            url={dedicated}
            width={w}
            height={h}
            depth={d}
            selected={selected}
          />
        </Suspense>
      </ModelAssetBoundary>
    );
  }
  return (
    <>
      <mesh
        geometry={body}
        material={shell}
        position={[0, footM / 2, 0]}
        castShadow
        receiveShadow
      />
      {footM > 0 &&
        [-1, 1].map((side) => (
          <mesh
            key={side}
            geometry={foot}
            material={topGrille}
            position={[side * w * 0.42, -h / 2 + footM / 2, 0]}
            scale={[0.04, footM, Math.min(0.06, d * 0.3)]}
          />
        ))}
      {cover && (
        <mesh
          geometry={cover}
          material={recessedPanel}
          position={[0, 0, d / 2 - faceD / 2]}
          castShadow
          receiveShadow
        />
      )}
      {!concealedDucted && (
        <>
          <mesh
            geometry={plane}
            material={recess}
            position={[0, returnY, grilleZ]}
            scale={[faceW * 0.86, returnHeight, 1]}
          />
          <primitive object={bars} />
          {ceiling ? (
            <>
              <mesh
                geometry={plane}
                material={recess}
                position={[0, faceH * 0.33, grilleZ]}
                scale={[faceW * 0.86, faceH * 0.11, 1]}
              />
            </>
          ) : (
            <>
              <mesh
                geometry={plane}
                material={recess}
                position={[0, faceH / 2 + 0.0003, 0]}
                rotation={[-Math.PI / 2, 0, 0]}
                scale={[faceW * 0.86, faceD * (slim ? 0.18 : 0.63), 1]}
              />
            </>
          )}
        </>
      )}
      {selected && (
        <lineSegments geometry={edges} material={outline} renderOrder={3} />
      )}
    </>
  );
}

function FanCoilDuctedBody({
  unit,
  selected,
}: {
  unit: FanCoilPlacement;
  selected: boolean;
}) {
  return (
    <group
      rotation={unit.mounting === "ceiling" ? [-Math.PI / 2, 0, 0] : [0, 0, 0]}
    >
      <DuctedMachineBody
        item={{ ...unit, ...airMachineDimensions(unit) }}
        selected={selected}
        connection={null}
      />
    </group>
  );
}

export function FanCoilMeshes({
  project,
  activeFloorId,
  selection,
  onSelect,
  isolatedRoomId,
  hideDuctedMachines = false,
}: {
  project: Project;
  activeFloorId: string;
  selection: Selection[];
  onSelect: (selection: Selection) => void;
  isolatedRoomId?: string;
  hideDuctedMachines?: boolean;
}) {
  const choose = (id: string) => (event: ThreeEvent<MouseEvent>) => {
    event.stopPropagation();
    onSelect({ kind: "device", id });
  };
  return (
    <group dispose={null}>
      {(project.fanCoils ?? [])
        .filter(
          (unit) =>
            unit.floorId === activeFloorId &&
            (!isolatedRoomId || unit.roomId === isolatedRoomId),
        )
        .filter((unit) =>
          [unit.widthMm, unit.heightMm, unit.depthMm, unit.elevationM].every(
            (value) => Number.isFinite(value) && value > 0,
          ),
        )
        .filter(
          (unit) =>
            !hideDuctedMachines ||
            !isDuctedFanCoil(
              fanCoilProductAtVersion(unit.productId, unit.catalogVersion),
            ),
        )
        .map((unit, unitIndex) => (
          <group
            key={unit.id}
            name={`Ventilconvettore_${unit.productId.replace(/[^a-zA-Z0-9àèéìòù]+/g, "_").replace(/^_+|_+$/g, "")}${(() => { const room = project.rooms.find((r) => r.id === unit.roomId); return room ? `_${room.name.replace(/[^a-zA-Z0-9àèéìòù]+/g, "_").replace(/^_+|_+$/g, "")}` : ""; })()}_${unitIndex + 1}`}
            userData={{ sketchupGroup: true }}
            position={[
              unit.position.x,
              unit.elevationM +
                (unit.mounting === "ceiling"
                  ? fanCoilVerticalSizeMm(unit) / 2000
                  : 0),
              unit.position.y,
            ]}
            rotation={
              unit.mounting === "ceiling"
                ? [Math.PI / 2, 0, unit.rotation]
                : [0, -unit.rotation, 0]
            }
            onClick={choose(unit.id)}
          >
            {["FCZ P", "FCZ PO", "FCZ PR", "FCZ POR", "FCZ PPC"].includes(
              fanCoilProductAtVersion(unit.productId, unit.catalogVersion)
                ?.family ?? "",
            ) ? (
              <FanCoilDuctedBody
                unit={unit}
                selected={selection.some(
                  (s) => s.kind === "device" && s.id === unit.id,
                )}
              />
            ) : (
              <FanCoilBody
                unit={unit}
                selected={selection.some(
                  (s) => s.kind === "device" && s.id === unit.id,
                )}
              />
            )}
          </group>
        ))}
    </group>
  );
}
