"use client";

import { useEffect, useMemo, memo, lazy, useRef, Suspense } from "react";
import type { ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Project, Selection } from "@/schemas/project";
import { radiatorProductAtVersion } from "@/domain/catalogs/radiators";
import { airTerminalFamilyAtVersion } from "@/domain/catalogs/air-terminals";
import EcoclimaLinearBody from "./EcoclimaLinearBody";
import { EcoclimaGrille, grilleOpens } from "./EcoclimaGrille";
import EcoclimaTerminalBody from "./EcoclimaTerminalBody";
import { ecoclimaDiffuserModel, ecoclimaDiffuserUrl, ecoclimaFrontOffsetMm, ecoclimaGrilleIsNatural, ecoclimaGrilleUrl, ecoclimaNaturalModels, terminalGlbDimensionsMatch } from "./ecoclima-diffuser-models";
import {
  splitCenterElevationM,
  roomCeilingHeightM,
} from "@/domain/air-conditioning/elevation";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { linearTerminalSlots, radiatorDetail, slotOnlyBacking, slotOnlyCeilingWalls, type DetailPart } from "./device-detail";
import { EdlsWhiteCavity, edlsWhiteCavityFinish } from "./EdlsWhiteCavity";
import { isSlotOnlyTerminal } from "./wall-penetrations";
import {
  airTerminalFaceWidthMm,
  airTerminalRenderDepthMm,
  terminalBodyDepthMm,
  terminalFaceDimensions,
} from "@/domain/air-terminals/geometry";
import { resolveRadiatorFinish } from "@/domain/catalogs/radiator-finishes";
import { RadiatorHardware } from "./RadiatorHardware";
import { Parts } from "./Parts";
import { ModelAssetBoundary } from "./ModelAssetBoundary";
import { radiatorSectionFor } from "@/domain/catalogs/radiator-sections";
import { globalSectionFor } from "@/domain/catalogs/global-sections";
import { tandemSectionFor } from "@/domain/catalogs/tandem-sections";
import { zehnderSectionFor, novaSectionFor, yuccaSectionFor, metropolitanSectionFor } from "@/domain/catalogs/zehnder-sections";
const ArdesiaBody = lazy(() => import("./ArdesiaBody"));
const GlobalBody = lazy(() => import("./GlobalBody"));
const TandemBody = lazy(() => import("./TandemBody"));
const ZehnderBody = lazy(() => import("./ZehnderBody"));
const NovaBody = lazy(() => import("./NovaBody"));
const YuccaBody = lazy(() => import("./YuccaBody"));
const MetropolitanBody = lazy(() => import("./MetropolitanBody"));
import { SystemMeshes } from "./SystemMeshes";
import { FanCoilMeshes } from "./FanCoilMeshes";
import { HydronicMeshes } from "./HydronicMeshes";
import { AirOutdoorMeshes } from "./AirOutdoorMeshes";
import { WallControlMeshes } from "./WallControlMeshes";
import { splitIndoorAtVersion } from "@/domain/catalogs/splits";
import { vrvIndoorAtVersion } from "@/domain/catalogs/vrv";
import { cassetteModelUrl, splitWallModelUrl } from "@/domain/catalogs/split-models";
const SplitWallBody = lazy(() => import("./SplitWallBody"));
import { cassetteDetail, roundCassetteGrille } from "./cassette-detail";
import { terminalFaceDetail } from "./terminal-detail";
import { Html, Line, MeshReflectorMaterial } from "@react-three/drei";
import { pendingConnections } from "@/domain/ducted/plan-connections";
import { directCeilingElevationM } from "@/domain/ducted/attached-plenums";
import { placedPlenumGeometry } from "@/domain/ducted/placement";
import type { WallControlAction } from "@/domain/wall-controls/apply";
import { XRAY_TAG } from "./xray";
import { NO_PATH_SHADOW } from "@/services/render3d/path-scene";

const box = new THREE.BoxGeometry(1, 1, 1);
const rounded = new RoundedBoxGeometry(1, 1, 1, 2, 0.12);
const cylinder = new THREE.CylinderGeometry(1, 1, 1, 12);
const cassetteCylinder = new THREE.CylinderGeometry(1, 1, 1, 64);
const sphere = new THREE.SphereGeometry(1, 12, 8);
const plane = new THREE.PlaneGeometry(1, 1);
const circle = new THREE.CircleGeometry(1, 48);
const ring = new THREE.RingGeometry(0.76, 1, 48);
const enamel = new THREE.MeshStandardMaterial({
  color: "#f5f4ef",
  roughness: 0.26,
  metalness: 0,
});
const plastic = new THREE.MeshStandardMaterial({
  color: "#f5f5f1",
  roughness: 0.32,
  metalness: 0,
});
// Foto ufficiali: Gree Airy in alluminio spazzolato, LG Mirror nero lucido.
const splitFinish: Record<string, THREE.MeshStandardMaterial> = {
  Airy: new THREE.MeshStandardMaterial({
    color: "#b9bcbf",
    roughness: 0.38,
    metalness: 0.55,
  }),
  Mirror: new THREE.MeshStandardMaterial({
    color: "#1c1e20",
    roughness: 0.16,
    metalness: 0.3,
  }),
};
const aluminium = new THREE.MeshStandardMaterial({
  color: "#e8e9e7",
  roughness: 0.35,
  metalness: 0.44,
  side: THREE.DoubleSide,
});
const whiteFace = new THREE.MeshStandardMaterial({
  color: "#f4f3ee",
  roughness: 0.4,
  metalness: 0,
  side: THREE.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: -2,
  polygonOffsetUnits: -2,
});
const recess = new THREE.MeshStandardMaterial({
  color: "#242c31",
  roughness: 0.82,
  side: THREE.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -1,
});
const deepRecess = new THREE.MeshStandardMaterial({
  color: "#242c31",
  roughness: 0.82,
  side: THREE.DoubleSide,
});
// Feritoia a scomparsa: nero PBR opaco, visibile anche nel path tracer F4.
const slotRecess = new THREE.MeshStandardMaterial({
  color: "#14161a",
  roughness: 0.9,
  metalness: 0,
});
// Come la cavità bianca a soffitto: stessa finitura (tinta inclusa), altrimenti
// la gola bianca si appiattisce in una striscia chiara senza ombra portata.
// vertexColors spenti: il ramo a parete usa box senza attributo color.
const whiteSlotRecess = edlsWhiteCavityFinish.clone();
whiteSlotRecess.vertexColors = false;
const accent = new THREE.MeshStandardMaterial({
  color: "#627578",
  roughness: 0.38,
  metalness: 0.15,
});
const outlineMaterial = new THREE.LineBasicMaterial({
  color: "#00a9b8",
  transparent: true,
  opacity: 0.85,
});

function SelectionOutline({
  dimensions,
}: {
  dimensions: [number, number, number];
}) {
  // Callers pass a fresh array literal: key the memo on the numbers, not the array.
  const [width, height, depth] = dimensions;
  const edges = useMemo(() => {
    const geometry = new THREE.BoxGeometry(width, height, depth);
    const outline = new THREE.EdgesGeometry(geometry);
    geometry.dispose();
    return outline;
  }, [width, height, depth]);
  useEffect(() => () => edges.dispose(), [edges]);
  return (
    <lineSegments geometry={edges} material={outlineMaterial} renderOrder={3} />
  );
}

const RadiatorMesh = memo(function RadiatorMesh({
  item,
  selected,
}: {
  item: Project["radiators"][number];
  selected: boolean;
}) {
  const bodyFinish = resolveRadiatorFinish(
    item.manufacturer,
    item.family,
    "body",
    item.finishes?.bodyColorId,
  );
  const bodyMaterial = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: bodyFinish?.colorHex ?? enamel.color,
        roughness: bodyFinish?.kind === "metal" ? 0.22 : 0.3,
        metalness: bodyFinish?.kind === "metal" ? 0.95 : 0,
      }),
    [bodyFinish],
  );
  useEffect(() => () => bodyMaterial.dispose(), [bodyMaterial]);
  const variant = useMemo(
    () => radiatorProductAtVersion(item.productId, item.catalogVersion),
    [item.productId, item.catalogVersion],
  );
  const detail = useMemo(() => radiatorDetail(item, variant), [item, variant]);
  const section = radiatorSectionFor(item, variant);
  const globalSection = globalSectionFor(item, variant);
  const tandemSection = tandemSectionFor(item, variant);
  const zehnderSection = zehnderSectionFor(item, variant);
  const novaSection = novaSectionFor(item, variant);
  const yuccaSection = yuccaSectionFor(item, variant);
  const metropolitanSection = metropolitanSectionFor(item, variant);
  const sketchBody = (
    <>
      <Parts parts={detail.tubes} geometry={cylinder} material={bodyMaterial} />
      <Parts parts={detail.caps} geometry={sphere} material={bodyMaterial} />
      <Parts
        parts={detail.headers}
        geometry={cylinder}
        material={bodyMaterial}
      />
      <Parts
        parts={detail.sections}
        geometry={detail.mirrors.length ? box : rounded}
        material={bodyMaterial}
      />
      <Parts parts={detail.bars} geometry={box} material={bodyMaterial} />
      {detail.mirrors.map((part, index) => (
        <mesh
          key={index}
          geometry={plane}
          position={part.position}
          scale={part.scale}
        >
          <MeshReflectorMaterial
            resolution={256}
            mirror={1}
            roughness={0.05}
            color="#dce3e6"
          />
        </mesh>
      ))}
      <Parts parts={detail.fins} geometry={box} material={bodyMaterial} />
    </>
  );
  return (
    <>
      {section ? (
        <ModelAssetBoundary key={section.localUrl} fallback={sketchBody}>
          <Suspense fallback={sketchBody}>
            <ArdesiaBody
              section={section}
              heightMm={item.heightMm}
              elements={item.elements}
              material={bodyMaterial}
            />
          </Suspense>
        </ModelAssetBoundary>
      ) : globalSection ? (
        <ModelAssetBoundary key={globalSection.url} fallback={sketchBody}>
          <Suspense fallback={sketchBody}>
            <GlobalBody
              section={globalSection}
              heightMm={item.heightMm}
              elements={item.elements}
              material={bodyMaterial}
            />
          </Suspense>
        </ModelAssetBoundary>
      ) : tandemSection ? (
        <ModelAssetBoundary key={tandemSection.url} fallback={sketchBody}>
          <Suspense fallback={sketchBody}>
            <TandemBody section={tandemSection} material={bodyMaterial} />
          </Suspense>
        </ModelAssetBoundary>
      ) : zehnderSection ? (
        <ModelAssetBoundary key={zehnderSection.url} fallback={sketchBody}>
          <Suspense fallback={sketchBody}>
            <ZehnderBody
              section={zehnderSection}
              heightMm={item.heightMm}
              elements={item.elements}
              material={bodyMaterial}
            />
          </Suspense>
        </ModelAssetBoundary>
      ) : novaSection ? (
        <ModelAssetBoundary key={novaSection.url} fallback={sketchBody}>
          <Suspense fallback={sketchBody}>
            <NovaBody
              section={novaSection}
              heightMm={item.heightMm}
              widthMm={item.widthMm}
              depthMm={item.depthMm}
              material={bodyMaterial}
            />
          </Suspense>
        </ModelAssetBoundary>
      ) : yuccaSection ? (
        <ModelAssetBoundary key={yuccaSection.url} fallback={sketchBody}>
          <Suspense fallback={sketchBody}>
            <YuccaBody
              section={yuccaSection}
              depthMm={item.depthMm}
              material={bodyMaterial}
            />
          </Suspense>
        </ModelAssetBoundary>
      ) : metropolitanSection ? (
        <ModelAssetBoundary key={metropolitanSection.url} fallback={sketchBody}>
          <Suspense fallback={sketchBody}>
            <MetropolitanBody
              section={metropolitanSection}
              depthMm={item.depthMm}
              material={bodyMaterial}
            />
          </Suspense>
        </ModelAssetBoundary>
      ) : (
        sketchBody
      )}
      {/* Tappi di testata saldati e verniciati col corpo per le sezionali GLB. */}
      <Parts
        parts={detail.plugs}
        geometry={cylinder}
        material={section || globalSection || zehnderSection || novaSection || yuccaSection || metropolitanSection ? bodyMaterial : aluminium}
      />
      <RadiatorHardware item={item} />
      {selected && (
        <SelectionOutline
          dimensions={[
            item.widthMm / 1000,
            item.heightMm / 1000,
            item.depthMm / 1000,
          ]}
        />
      )}
    </>
  );
});

function BrandMark({
  name,
  width,
  position,
}: {
  name: string;
  width: number;
  position: [number, number, number];
}) {
  const texture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 96;
    const context = canvas.getContext("2d");
    if (context) {
      context.fillStyle = "#53656b";
      context.font = "600 54px Arial, sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(name.toUpperCase(), 256, 48, 480);
    }
    const result = new THREE.CanvasTexture(canvas);
    result.colorSpace = THREE.SRGBColorSpace;
    return result;
  }, [name]);
  useEffect(() => () => texture.dispose(), [texture]);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    [texture],
  );
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh
      geometry={plane}
      material={material}
      position={position}
      scale={[width, (width * 96) / 512, 1]}
      userData={{ skipExport: true }}
    ></mesh>
  );
}

const SplitMesh = memo(function SplitMesh({
  item,
  manufacturer,
  selected,
}: {
  item: Project["hvacSystems"][number]["indoorUnits"][number];
  manufacturer: string;
  selected: boolean;
}) {
  const w = item.widthMm / 1000,
    h = item.heightMm / 1000,
    d = item.depthMm / 1000;
  const product =
    splitIndoorAtVersion(item.productId, item.catalogVersion) ??
    vrvIndoorAtVersion(item.productId, item.catalogVersion);
  const family = product?.family;
  const wallModel = splitWallModelUrl(family, item.widthMm, item.heightMm, item.depthMm);
  const cassetteModel = cassetteModelUrl(family);
  const ceiling =
    (product && "mounting" in product && product.mounting === "ceiling") ||
    item.mounting === "ceiling";
  const roundCassette =
    ceiling && product && "shape" in product && product.shape === "round";
  const cassette = useMemo(
    () => cassetteDetail(item.widthMm, item.heightMm, item.depthMm),
    [item.widthMm, item.heightMm, item.depthMm],
  );
  const bodyMaterial = splitFinish[family ?? ""] ?? plastic;
  const emura = family === "Emura";
  const mirrored = family === "Mirror";
  const dualVane = family === "MSZ-LN";
  const flat =
    family === "Stylish" || family === "MSZ-EF" || dualVane || mirrored;
  // Missing OEM mesh: documentary family cues within the saved metric envelope.
  const body = useMemo(
    () =>
      new RoundedBoxGeometry(
        w,
        h,
        emura ? d * 0.84 : d,
        4,
        Math.min(flat ? 0.008 : emura ? 0.045 : 0.025, h / 7, d / 6),
      ),
    [w, h, d, emura, flat],
  );
  const curvedFront = useMemo(() => {
    if (!emura) return null;
    const geometry = new THREE.PlaneGeometry(w * 0.94, h * 0.55, 32, 8);
    const positions = geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i++)
      positions.setZ(
        i,
        d * 0.08 * Math.max(0, 1 - ((positions.getX(i) * 2) / w) ** 2),
      );
    geometry.computeVertexNormals();
    return geometry;
  }, [w, h, d, emura]);
  useEffect(() => () => curvedFront?.dispose(), [curvedFront]);
  useEffect(() => () => body.dispose(), [body]);
  const fins = useMemo<DetailPart[]>(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        position: [(-0.42 + (i * 0.84) / 17) * w, -h * 0.32, d / 2 + 0.0015],
        scale: [0.003, h * 0.16, 0.002],
      })),
    [w, h, d],
  );
  const topFins = useMemo<DetailPart[]>(
    () =>
      Array.from({ length: 25 }, (_, i) => ({
        position: [(-0.43 + (i * 0.86) / 24) * w, h / 2 + 0.0005, -d * 0.08],
        scale: [0.005, 0.001, d * 0.55],
      })),
    [w, h, d],
  );
  const roundGrille = useMemo(
    () => roundCassetteGrille(item.widthMm, item.heightMm, item.depthMm),
    [item.widthMm, item.heightMm, item.depthMm],
  );
  const cassetteFallback = roundCassette ? (
    <>
          <mesh
            geometry={cassetteCylinder}
            material={plastic}
            scale={[w / 2, h, d / 2]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={cassetteCylinder}
            material={deepRecess}
            position={[0, -h / 2 - 0.0003, 0]}
            scale={[w * 0.45, 0.0005, d * 0.45]}
          />
          <mesh
            geometry={ring}
            material={plastic}
            position={[0, -h / 2 - 0.0007, 0]}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[w / 2, d / 2, 1]}
          />
          <mesh
            geometry={cassetteCylinder}
            material={plastic}
            position={[0, -h / 2 - 0.0008, 0]}
            scale={[w * 0.27, 0.0005, d * 0.27]}
          />
          <Parts parts={roundGrille} geometry={box} material={deepRecess} />
    </>
  ) : (
    <>
          <Parts parts={[cassette.body]} geometry={box} material={aluminium} />
          <Parts parts={cassette.frame} geometry={rounded} material={plastic} />
          <Parts
            parts={[cassette.intake, ...cassette.outlets]}
            geometry={box}
            material={deepRecess}
          />
          <Parts
            parts={[...cassette.grille, ...cassette.vanes]}
            geometry={box}
            material={plastic}
          />
    </>
  );
  return (
    <>
      {cassetteModel ? (
        <>
          <ModelAssetBoundary fallback={cassetteFallback} assetUrl={cassetteModel}>
            <Suspense fallback={cassetteFallback}>
              <SplitWallBody url={cassetteModel} width={w} height={h} depth={d} />
            </Suspense>
          </ModelAssetBoundary>
          {selected && <SelectionOutline dimensions={[w, h, d]} />}
        </>
      ) : ceiling ? (
        <>
          {cassetteFallback}
          {selected && <SelectionOutline dimensions={[w, h, d]} />}
        </>
      ) : wallModel ? (
        <>
          <ModelAssetBoundary fallback={<mesh geometry={body} material={bodyMaterial} />} assetUrl={wallModel}>
            <Suspense fallback={<mesh geometry={body} material={bodyMaterial} />}>
              <SplitWallBody url={wallModel} width={w} height={h} depth={d} />
            </Suspense>
          </ModelAssetBoundary>
          <BrandMark name={manufacturer} width={Math.min(.10, w * .12)} position={[0, h * .03, d / 2 + .0003]} />
          {selected && <SelectionOutline dimensions={[w, h, d]} />}
        </>
      ) : (
        <>
          <mesh
            geometry={body}
            material={bodyMaterial}
            position={[0, 0, emura ? -d * 0.08 : 0]}
            castShadow
            receiveShadow
          />
          {mirrored && (
            <mesh
              geometry={plane}
              position={[0, h * 0.07, d / 2 + 0.0005]}
              scale={[w * 0.96, h * 0.7, 1]}
            >
              <MeshReflectorMaterial
                resolution={128}
                mirror={0.9}
                roughness={0.08}
                color="#777f86"
              />
            </mesh>
          )}
          {dualVane && (
            <mesh
              geometry={box}
              material={plastic}
              position={[0, -h * 0.35, d / 2 + 0.002]}
              scale={[0.007, h * 0.18, 0.004]}
            />
          )}
          {curvedFront && (
            <mesh
              geometry={curvedFront}
              material={plastic}
              position={[0, h * 0.14, d * 0.38]}
              castShadow
              receiveShadow
            />
          )}
          <mesh
            geometry={rounded}
            material={deepRecess}
            position={[0, -h * 0.31, d / 2 + 0.0002]}
            scale={[w * 0.89, h * 0.18, 0.001]}
          />
          <Parts parts={fins} geometry={box} material={aluminium} />
          <Parts parts={topFins} geometry={box} material={recess} />
          <mesh
            geometry={rounded}
            material={bodyMaterial}
            position={[0, -h * 0.405, d / 2 + 0.0015]}
            scale={[w * 0.88, h * 0.035, d * 0.025]}
            rotation={[-0.18, 0, 0]}
          />
          <mesh
            geometry={plane}
            material={accent}
            position={[w * 0.35, -h * 0.11, d / 2 + 0.0003]}
            scale={[w * 0.025, h * 0.018, 1]}
          />
          <BrandMark
            name={
              family === "Emura"
                ? "DAIKIN EMURA"
                : family === "Stylish"
                  ? "DAIKIN STYLISH"
                  : manufacturer
            }
            width={Math.min(0.12, w * 0.2)}
            position={[0, h * 0.06, d / 2 + 0.0004]}
          />
          {selected && <SelectionOutline dimensions={[w, h, d]} />}
        </>
      )}
    </>
  );
});

function terminalRenderDepthMm(t: Project["airTerminals"][number]) {
  // Stessa misura della posa (`syncAttachedPlenums`): corpo e plenum a filo.
  return airTerminalRenderDepthMm(t);
}

const TerminalMesh = memo(function TerminalMesh({
  item,
  selected,
  grilleOpen = false,
  slotOnlyTerminal = false,
}: {
  item: Project["airTerminals"][number];
  selected: boolean;
  grilleOpen?: boolean;
  slotOnlyTerminal?: boolean;
}) {
  const w = airTerminalFaceWidthMm(item) / 1000,
    h = item.heightMm / 1000;
  const family = airTerminalFamilyAtVersion(item.family, item.catalogVersion);
  const variant = family?.variants.find((v) => v.id === item.productId);
  const d =
    (terminalRenderDepthMm(item) ||
      terminalBodyDepthMm(family, variant) ||
      0) / 1000;
  const faceMaterial = useMemo(() => {
    const material = whiteFace.clone();
    if (/^#[0-9a-f]{6}$/i.test(item.color)) material.color.set(item.color);
    if (/opac|matt/i.test(item.finish)) material.roughness = 0.8;
    if (/lucid|gloss/i.test(item.finish)) material.roughness = 0.18;
    return material;
  }, [item.color, item.finish]);
  useEffect(() => () => faceMaterial.dispose(), [faceMaterial]);
  const plateMaterial = useMemo(() => {
    const material = faceMaterial.clone();
    material.polygonOffset = false;
    return material;
  }, [faceMaterial]);
  useEffect(() => () => plateMaterial.dispose(), [plateMaterial]);
  const z = d / 2 + 0.001;
  const detail = useMemo(
    () => terminalFaceDetail(family, variant, w, h, z, item.shape === "circle"),
    [w, h, z, family, variant, item.shape],
  );
  // A scomparsa (solo lineari a feritoie): incassati a parete o a filo
  // controsoffitto si vede soltanto il nero scavato (parete: 15 mm dietro il
  // filo; soffitto: ~10 mm dal piano e backing allargato, v. slotOnlyBacking).
  // Primo ramo del dispatch: intercetta anche i GLB lineari
  // (EDLS/EDFL/EDFLB-FL) quando la condizione è vera.
  if (slotOnlyTerminal && variant?.slotCount && d > 0) {
    const ceiling = item.mounting === "ceiling";
    const whiteEdls = item.family === "EDLS" && (item.color === "RAL9016" || /^#fff(?:fff)?$/i.test(item.color) || (!item.color && /^EDLSB/i.test(item.commercialOptions?.profileCode ?? "")));
    const material = whiteEdls ? whiteSlotRecess : slotRecess;
    const recess = whiteEdls && ceiling ? Math.max(0.001, Math.min(0.02, d - 0.003)) : 0.007;
    return (
      <>
        {linearTerminalSlots(variant, w, h, 0).map((slot, i) => {
          if (whiteEdls && ceiling) return <EdlsWhiteCavity key={i} slot={slot} depth={d} recess={recess} />;
          const backing = slotOnlyBacking(slot, d, ceiling, recess);
          return (
            <group key={i}>
              <mesh geometry={box} material={material} position={backing.position} scale={backing.scale} receiveShadow />
              {ceiling && item.family === "EDLS" && slotOnlyCeilingWalls(slot, d, recess).map((wall, index) => (
                <mesh key={index} geometry={box} material={material} position={wall.position} scale={wall.scale} castShadow receiveShadow />
              ))}
            </group>
          );
        })}
        {selected && <SelectionOutline dimensions={[w, h, d]} />}
      </>
    );
  }
  const grille = item.family === "EBL" ? "ebl" : item.family === "EGF" ? "egf" : ["EGF-PUSH", "EGFR-PUSH"].includes(item.family) ? "egf-push" : null;
  const ecoclimaLinear = item.family === "EDLS" ? "edls" : /^EDFLB?(NA)?-\d+$/.test(item.family) ? "edfl" : null;
  // Gate quote custom (lineari EDLS/EDFL + griglie EBL/EGF/PUSH): se la faccia o la
  // profondità editate divergono dalla variante di catalogo oltre 1 mm, niente GLB
  // stirato: si cade sullo schizzo parametrico terminal-detail sotto.
  const variantFace = family && variant ? terminalFaceDimensions(family, variant) : null;
  const glbDimsMatch = !!variantFace && terminalGlbDimensionsMatch({
    linear: !!ecoclimaLinear,
    faceWidthMm: w * 1000,
    heightMm: h * 1000,
    depthMm: item.depthMm,
    variantFaceWidthMm: variantFace.widthMm,
    variantFaceHeightMm: variantFace.heightMm,
    variantDepthMm: terminalBodyDepthMm(family, variant),
  });
  const grilleUrl = grille ? ecoclimaGrilleUrl(item.family, item.productId) : null;
  if (grille && grilleUrl && glbDimsMatch) {
    const fallback = <mesh geometry={box} material={aluminium} scale={[w, h, d || 0.001]} />;
    return <>
      <ModelAssetBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <group position={[0, 0, d / 2 - .024]}>
            <EcoclimaGrille url={grilleUrl} family={item.family} width={w} height={h} open={grilleOpen && grilleOpens(item)} color={item.color} />
          </group>
        </Suspense>
      </ModelAssetBoundary>
      {selected && <SelectionOutline dimensions={[w, h, d || 0.001]} />}
    </>;
  }
  const diffuser = ecoclimaDiffuserModel(item.family);
  // Per-variant GLB (or archetype) only if the placed face is proportional to the model (gate 1.15):
  // beyond that, fall through to the parametric sketch instead of a stretched GLB.
  const modelUrl = (diffuser ? ecoclimaDiffuserUrl(item.family, item.productId, w * 1000, h * 1000) : null) ?? ecoclimaGrilleUrl(item.family, item.productId);
  // !grille: con quote custom il ramo griglia sopra è saltato e non deve montare lo
  // stesso GLB per-variante stirato da qui: cade sullo schizzo parametrico.
  if (modelUrl && !grille) {
    const fallback = <mesh geometry={box} material={aluminium} scale={[w, h, d || 0.001]} />;
    return <>
      <ModelAssetBoundary fallback={fallback}>
        <Suspense fallback={fallback}>
          <group position={[0, 0, d / 2]}>
            <EcoclimaTerminalBody url={modelUrl} width={w} height={h} depth={d || null} color={item.color} natural={diffuser ? ecoclimaNaturalModels.includes(diffuser) : ecoclimaGrilleIsNatural(item.family)} open={grilleOpen && grilleOpens(item)} openable={grilleOpens(item)} frontOffsetMm={ecoclimaFrontOffsetMm(item.family, variant?.originalDimensionsMm)} />
          </group>
        </Suspense>
      </ModelAssetBoundary>
      {selected && <SelectionOutline dimensions={[w, h, d || 0.05]} />}
    </>;
  }
  if (ecoclimaLinear && glbDimsMatch && variant?.slotCount && variant.slotCount <= 6) {
    return <>
      <ModelAssetBoundary fallback={<mesh geometry={box} material={aluminium} scale={[w, h, d || 0.001]} />}>
        <Suspense fallback={<mesh geometry={box} material={aluminium} scale={[w, h, d || 0.001]} />}>
          <group position={[0, 0, d ? 0 : -0.026]}>
            <EcoclimaLinearBody family={ecoclimaLinear} count={variant.slotCount} width={w} height={h} depth={d || 0.052} color={item.color} whiteModel={item.family.startsWith("EDFLB")} supply={item.use === "supply"} slotWidthMm={variant.slotWidthMm} profileCode={item.commercialOptions?.profileCode} />
          </group>
        </Suspense>
      </ModelAssetBoundary>
      {selected && <SelectionOutline dimensions={[w, h, d || 0.052]} />}
    </>;
  }
  return (
    <>
      {d > 0 &&
        (item.shape === "circle" ? (
          <mesh
            geometry={cylinder}
            material={aluminium}
            rotation={[Math.PI / 2, 0, 0]}
            scale={[w / 2, d, h / 2]}
            castShadow
            receiveShadow
          />
        ) : (
          <mesh
            geometry={box}
            material={aluminium}
            scale={[w, h, d]}
            castShadow
            receiveShadow
          />
        ))}
      {item.shape === "circle" && !detail.plate && (
        <mesh
          geometry={circle}
          material={recess}
          position={[0, 0, z]}
          scale={[w / 2, h / 2, 1]}
        />
      )}
      {detail.plate && (
        <mesh
          geometry={item.shape === "circle" ? circle : plane}
          material={plateMaterial}
          position={[0, 0, z - 0.0005]}
          scale={item.shape === "circle" ? [w / 2, h / 2, 1] : [w, h, 1]}
        />
      )}
      <Parts parts={detail.dark} geometry={plane} material={detail.pattern === "slots" ? slotRecess : recess} />
      <Parts parts={detail.holes} geometry={circle} material={recess} />
      <Parts parts={detail.rings} geometry={ring} material={faceMaterial} />
      <Parts parts={detail.discs} geometry={circle} material={faceMaterial} />
      <Parts parts={detail.white} geometry={plane} material={faceMaterial} />
      {selected && <SelectionOutline dimensions={[w, h, d || 0.001]} />}
    </>
  );
});

export type DeviceMeshesProps = {
  project: Project;
  activeFloorId: string;
  selection: Selection[];
  isolatedRoomId?: string;
  onSelect: (selection: Selection, activate?: boolean) => void;
  showHydronicPipes?: boolean;
  /** Linee frigorifere di split e VRV, indipendenti dai tubi acqua. */
  showRefrigerantPipes?: boolean;
  /** Impianto acceso: ventole esterne in rotazione e acqua in circolo nei tubi. */
  systemRunning?: boolean;
  hideDuctedMachines?: boolean;
  openGrilleIds?: ReadonlySet<string>;
  /** Clic sulla griglia PUSH: apre o chiude l'anta. */
  onGrilleToggle?: (id: string) => void;
  /** Render: le travi diventano vetro, così non coprono apparecchi e bocchette. */
  ghostBeams?: boolean;
  /** Render F4/dossier: materiali fotografici su plenum e canali. */
  realistic?: boolean;
  /** F4 interattivo (non Vista Cliente): il click sulle griglie PUSH le
   *  aziona senza selezionare, come le ante. Distinto da realistic, che
   *  vale anche negli export non interattivi. */
  photoMode?: boolean;
  /** Solo la fase render di F4 (tracer montato): il doppio click non apre. */
  photoRender?: boolean;
  /** Scudo gesto F4-render, come doorPressRef delle ante in Viewer3D. */
  grillePressRef?: { current: { id: string; at: number } | null };
  /** Click grafico sul display del comando (3D/F4): aggiorna lo stato salvato. */
  onWallControlAction?: (id: string, action: WallControlAction) => void;
  /** Scudo gesto F4-render per il comando a parete, come le griglie. */
  wallControlPressRef?: { current: { id: string; at: number } | null };
};

/** Local axes are width X, height Y, depth Z. Project plan Y maps to world Z. */
export function DeviceMeshes({
  project,
  activeFloorId,
  selection,
  isolatedRoomId,
  onSelect,
  showHydronicPipes = false,
  showRefrigerantPipes = showHydronicPipes,
  systemRunning = false,
  hideDuctedMachines = false,
  openGrilleIds,
  onGrilleToggle,
  ghostBeams = false,
  realistic = false,
  photoMode = false,
  photoRender = false,
  grillePressRef,
  onWallControlAction,
  wallControlPressRef,
}: DeviceMeshesProps) {
  const visible = (item: { floorId: string; roomId: string }) =>
    item.floorId === activeFloorId &&
    (!isolatedRoomId || item.roomId === isolatedRoomId);
  const selectedIds = useMemo(
    () =>
      new Set(
        realistic
          ? []
          : selection
              .filter((s) => s.kind === "device")
              .map((s) => s.id),
      ),
    [selection, realistic],
  );
  const selected = (id: string) => selectedIds.has(id);
  const roomsById = useMemo(
    () => new Map(project.rooms.map((room) => [room.id, room])),
    [project.rooms],
  );
  const connections = useMemo(() => pendingConnections(project), [project]);
  const pressAt = useRef<{ id: string; x: number; y: number } | null>(null);
  const choose =
    (id: string, activate = false) =>
    (event: ThreeEvent<MouseEvent>) => {
      event.stopPropagation();
      onSelect({ kind: "device", id }, activate);
    };
  // Nomi gruppo SketchUp univoci nell'ordine di render (stanza se disponibile).
  const token = (value: string) =>
    value.replace(/[^a-zA-Z0-9àèéìòù]+/g, "_").replace(/^_+|_+$/g, "") || "X";
  const roomToken = (roomId: string) => {
    const room = roomsById.get(roomId);
    return room ? `_${token(room.name)}` : "";
  };
  const radiatorNames = new Map<string, string>();
  project.radiators.filter(visible).forEach((item, i) =>
    radiatorNames.set(
      item.id,
      `Radiatore_${token(item.family)}${roomToken(item.roomId)}_${i + 1}`,
    ),
  );
  const splitNames = new Map<string, string>();
  let splitSerial = 0;
  for (const system of project.hvacSystems.filter(
    (s) => s.type === "split" || s.type === "vrv",
  ))
    for (const item of system.indoorUnits.filter(visible)) {
      if (!roomsById.get(item.roomId)) continue;
      splitNames.set(
        item.id,
        `Unita_interna_${token(item.productId)}${roomToken(item.roomId)}_${++splitSerial}`,
      );
    }
  const terminalNames = new Map<string, string>();
  project.airTerminals
    .filter(visible)
    .filter((item) => !needsTerminalReconfiguration(item))
    .forEach((item, i) =>
      terminalNames.set(
        item.id,
        `Bocchetta_${token(item.family)}${roomToken(item.roomId)}_${i + 1}`,
      ),
    );
  // Diretta sul plenum macchina: sempre faccia sotto, anche a parete.
  const directTerminalIds = new Set(
    project.plenums.flatMap((plenum) =>
      plenum.directTerminalId ? [plenum.directTerminalId] : [],
    ),
  );
  // Fondo del plenum sopra il controsoffitto: la griglia diretta scende al
  // piano del soffitto anche prima del primo sync che congela la quota
  // (stessa clamp di syncAttachedPlenums). Bloccati e dirette senza layout
  // (guscio wireframe senza foro né collo) restano alla quota salvata: la
  // griglia non deve fluttuare scollegata dal corpo.
  const directRenderElevationM = new Map<string, number>();
  const directPlenumByTerminal = new Map(
    project.plenums.flatMap((plenum) =>
      plenum.directTerminalId ? [[plenum.directTerminalId, plenum] as const] : [],
    ),
  );
  for (const item of project.airTerminals) {
    if (!directTerminalIds.has(item.id) || item.elevationM == null) continue;
    const plenum = directPlenumByTerminal.get(item.id);
    if (
      !plenum ||
      plenum.locked ||
      item.locked ||
      plenum.status === "proposed"
    )
      continue;
    if (!placedPlenumGeometry(project, plenum)) continue;
    const ceilingM = directCeilingElevationM(project, item);
    if (ceilingM !== null)
      directRenderElevationM.set(item.id, Math.min(item.elevationM, ceilingM));
  }
  return (
    <group
      dispose={null}
      userData={{ [XRAY_TAG]: "system", [NO_PATH_SHADOW]: true }}
    >
      <SystemMeshes
        project={project}
        activeFloorId={activeFloorId}
        selection={selection}
        isolatedRoomId={isolatedRoomId}
        onSelect={onSelect}
        hideDuctedMachines={hideDuctedMachines}
        ghostBeams={ghostBeams}
        realistic={realistic}
      />
      <FanCoilMeshes
        project={project}
        activeFloorId={activeFloorId}
        selection={selection}
        isolatedRoomId={isolatedRoomId}
        onSelect={onSelect}
        hideDuctedMachines={hideDuctedMachines}
      />
      {!isolatedRoomId && (
        <HydronicMeshes
          project={project}
          floorId={activeFloorId}
          showPipes={showHydronicPipes}
          running={systemRunning}
          selection={selection}
          onSelect={onSelect}
        />
      )}
      <AirOutdoorMeshes
        project={project}
        floorId={activeFloorId}
        showPipes={showRefrigerantPipes && !isolatedRoomId}
        running={systemRunning}
        selection={selection}
        onSelect={onSelect}
      />
      <WallControlMeshes
        project={project}
        activeFloorId={activeFloorId}
        isolatedRoomId={isolatedRoomId}
        selectedIds={selectedIds}
        onSelect={onSelect}
        photoMode={photoMode}
        onAction={onWallControlAction}
        pressRef={wallControlPressRef}
      />
      {project.radiators.filter(visible).map((item) => (
        <group
          key={item.id}
          name={radiatorNames.get(item.id)}
          userData={{ sketchupGroup: true, sketchupId: item.id, componentColorDisabled: selected(item.id) }}
          position={[
            item.position.x,
            0.1 + item.heightMm / 2000,
            item.position.y,
          ]}
          rotation={[0, -item.rotation, 0]}
          onClick={choose(item.id)}
          onDoubleClick={choose(item.id, true)}
        >
          <RadiatorMesh item={item} selected={selected(item.id)} />
        </group>
      ))}
      {project.hvacSystems
        .filter((s) => s.type === "split" || s.type === "vrv")
        .flatMap((system) =>
          system.indoorUnits.filter(visible).map((item) => {
            const room = roomsById.get(item.roomId);
            return room ? (
              <group
                key={item.id}
                name={splitNames.get(item.id)}
                userData={{ sketchupGroup: true, sketchupId: item.id, componentColorDisabled: selected(item.id) }}
                position={[
                  item.position.x,
                  splitCenterElevationM(room, item, project),
                  item.position.y,
                ]}
                rotation={[0, -item.rotation, 0]}
                onClick={choose(item.id)}
                onDoubleClick={choose(item.id, true)}
              >
                <SplitMesh
                  item={item}
                  manufacturer={system.manufacturer}
                  selected={selected(item.id)}
                />
              </group>
            ) : null;
          }),
        )}
      {connections
        .filter(
          (line) =>
            line.floorId === activeFloorId &&
            line.points.length > 1 &&
            !isolatedRoomId,
        )
        .map((line) => (
          <Line
            key={line.id}
            points={line.points.map(
              (p) => [p.x, 2.4, p.y] as [number, number, number],
            )}
            color="#b45309"
            lineWidth={2}
            dashed
            dashSize={0.12}
            gapSize={0.08}
          />
        ))}
      {[
        ...(project.ductedDrafts?.filter(visible) ?? []),
        ...(project.equipmentDrafts?.filter(visible) ?? []).map((item) => ({
          ...item,
          kind: item.type,
        })),
        ...(project.heatPumpDrafts ?? [])
          .filter((item) => item.floorId === activeFloorId && !isolatedRoomId)
          .map((item) => ({ ...item, roomId: "", kind: "heatPump" as const })),
      ].map((item) => (
        <group
          key={item.id}
          userData={{ sketchupId: item.id }}
          position={[
            item.position.x,
            item.kind === "heatPump"
              ? 0.5
              : (() => {
                  const room = roomsById.get(item.roomId);
                  return (
                    (room
                      ? roomCeilingHeightM(room)
                      : project.projectSettings.defaultHeightM) - 0.2
                  );
                })(),
            item.position.y,
          ]}
          onClick={choose(item.id)}
          onDoubleClick={choose(item.id, true)}
        >
          <mesh>
            <boxGeometry
              args={[
                item.kind !== "terminal" ? 0.8 : 0.5,
                item.kind === "heatPump" ? 1 : 0.12,
                0.24,
              ]}
            />
            <meshStandardMaterial color="#b45309" wireframe />
          </mesh>
          <Html
            center
            style={{
              pointerEvents: "none",
              whiteSpace: "nowrap",
              background: "#fdf3e3",
              color: "#b45309",
              padding: "2px 6px",
              fontSize: 12,
            }}
          >
            Da configurare
          </Html>
        </group>
      ))}
      {project.airTerminals
        .filter(visible)
        .filter((item) => !needsTerminalReconfiguration(item))
        .map((item) => (
          <group
            key={item.id}
            name={terminalNames.get(item.id)}
            userData={{ sketchupGroup: true, sketchupId: item.id, componentColorDisabled: selected(item.id) }}
            position={[
              item.position.x,
              (directRenderElevationM.get(item.id) ?? item.elevationM!) +
                (item.mounting === "ceiling" || directTerminalIds.has(item.id)
                  ? // 1,5 mm sotto il controsoffitto: a filo piano la faccia della
                    // bocchetta e il soffitto combattono nello z-buffer.
                    terminalRenderDepthMm(item) / 2000 - 0.0015
                  : 0),
              item.position.y,
            ]}
            rotation={
              item.mounting === "ceiling" || directTerminalIds.has(item.id)
                ? [Math.PI / 2, 0, item.rotation]
                : [0, -item.rotation, item.wallVertical ? Math.PI / 2 : 0]
            }
            onPointerDown={(event) => {
              pressAt.current = {
                id: item.id,
                x: event.nativeEvent.clientX,
                y: event.nativeEvent.clientY,
              };
              // Solo in render il press su QUALSIASI terminale scrive lo
              // scudo per leave() (anche EGA non apribili): in anteprima
              // leave() non è registrato e lo scudo andrebbe stale.
              if (photoRender && grillePressRef)
                grillePressRef.current = { id: item.id, at: Date.now() };
            }}
            onClick={(event) => {
              // F4: come le ante, il click aziona la griglia senza
              // selezionare il terminale né aprire pannelli.
              if (photoMode && grilleOpens(item)) {
                event.stopPropagation();
                const press = pressAt.current;
                pressAt.current = null;
                if (grillePressRef?.current?.id === item.id)
                  grillePressRef.current = null;
                // Secondo clic del doppio: niente configurazione in F4,
                // ma non deve richiudere l'anta appena aperta.
                if (event.nativeEvent.detail === 2) return;
                if (
                  press &&
                  press.id === item.id &&
                  Math.hypot(
                    event.nativeEvent.clientX - press.x,
                    event.nativeEvent.clientY - press.y,
                  ) > 4
                )
                  return;
                onGrilleToggle?.(item.id);
                return;
              }
              // F4 su terminale non apribile: il click non seleziona né esce
              // dal render (il doppio click in anteprima resta libero: ha
              // handler proprio e qui il secondo click è solo assorbito).
              if (photoMode) {
                event.stopPropagation();
                pressAt.current = null;
                if (grillePressRef?.current?.id === item.id)
                  grillePressRef.current = null;
                return;
              }
              choose(item.id)(event);
              if (!grilleOpens(item)) return;
              // Secondo clic del doppio: apre la configurazione, non richiude l'anta.
              if (event.nativeEvent.detail === 2) return;
              const press = pressAt.current;
              pressAt.current = null;
              // Trascinare per orbitare non deve azionare l'anta.
              if (
                press &&
                press.id === item.id &&
                Math.hypot(
                  event.nativeEvent.clientX - press.x,
                  event.nativeEvent.clientY - press.y,
                ) > 4
              )
                return;
              onGrilleToggle?.(item.id);
            }}
            onDoubleClick={(event) => {
              // F4 render: il doppio clic non apre la configurazione (né
              // seleziona). In anteprima apre, come prima, tranne sulle
              // griglie apribili dove il secondo click non richiude l'anta.
              if (photoRender || (photoMode && grilleOpens(item))) {
                event.stopPropagation();
                pressAt.current = null;
                if (grillePressRef?.current?.id === item.id)
                  grillePressRef.current = null;
                return;
              }
              const press = pressAt.current;
              pressAt.current = null;
              if (
                press &&
                press.id === item.id &&
                Math.hypot(
                  event.nativeEvent.clientX - press.x,
                  event.nativeEvent.clientY - press.y,
                ) > 4
              )
                return;
              choose(item.id, true)(event);
            }}
          >
            <TerminalMesh item={directTerminalIds.has(item.id) ? { ...item, mounting: "ceiling" as const } : item} selected={selected(item.id)} grilleOpen={openGrilleIds?.has(item.id)} slotOnlyTerminal={isSlotOnlyTerminal(project, item)} />
          </group>
        ))}
    </group>
  );
}
