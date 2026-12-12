"use client";
import * as THREE from "three";
import type { Project } from "@/schemas/project";
import {
  hvacProductAtVersion,
  hvacDischargeConnection,
} from "@/domain/catalogs/hvac";
import type { DischargeConnection } from "@/domain/catalogs/hvac-schema";
import { Parts } from "./Parts";
import type { DetailPart } from "./device-detail";
import { Suspense } from "react";
import { ModelAssetBoundary } from "./ModelAssetBoundary";
import GreeDuctedBody from "./GreeDuctedBody";
import { fanCoilModelUrl } from "@/domain/catalogs/fan-coil-models";
import { fanCoilProductAtVersion } from "@/domain/catalogs/fan-coils";

const box = new THREE.BoxGeometry(1, 1, 1);
const metal = new THREE.MeshStandardMaterial({
  color: "#bac7ca",
  roughness: 0.35,
  metalness: 0.6,
});
const selectedMetal = new THREE.MeshStandardMaterial({
  color: "#73b5ce",
  roughness: 0.35,
  metalness: 0.5,
});
const recess = new THREE.MeshStandardMaterial({
  color: "#23373e",
  roughness: 0.75,
});
const ribs = new THREE.MeshStandardMaterial({
  color: "#91a4ab",
  roughness: 0.4,
  metalness: 0.7,
});

export function ductedOpening(
  widthMm: number,
  heightMm: number,
  connection: DischargeConnection | null,
): [number, number] {
  // A flange's mounting span is not its clear opening; an undocumented opening stays representative.
  return [
    Math.min(widthMm * 0.94, connection?.clearOpeningWidthMm ?? widthMm * 0.8) /
      1000,
    Math.min(
      heightMm * 0.94,
      connection?.clearOpeningHeightMm ?? heightMm * 0.6,
    ) / 1000,
  ];
}

export type DuctedMachineItem = Pick<
  Project["hvacSystems"][number]["indoorUnits"][number],
  "widthMm" | "heightMm" | "depthMm" | "productId" | "catalogVersion"
>;

/** Famiglie Aermec senza mobile: stesso set del ramo bare in fan-coil-models.ts. */
const BARE_FAMILIES = new Set(["FCZ P", "FCZ PO", "FCZ PR", "FCZ POR", "FCZ PPC"]);

/** GLB dettagliato Gree U-Match 900x260x655: referenza dei soli corpi generici/manuali. */
const GREE_REFERENCE_URL = "/models/gree/u-match-ducted-realistic.glb";
/** Rapporto massimo per asse tra macchina generica e referenza Gree 900x260x655. */
const MANUAL_MAX_RATIO = 1.5;

const PEAD_WIDTHS = new Set([900, 1100, 1400, 1600]);
const FBA_WIDTHS = new Set([700, 1000, 1400]);
/** Carter Gree U-Match di catalogo (WxHxD) -> GLB parametrico dedicato. */
const GREE_CASINGS: Record<string, string> = {
  "700x200x450": "/models/hvac/gree-u-match-realistic-700-450.glb",
  "1000x200x450": "/models/hvac/gree-u-match-realistic-1000-450.glb",
  "900x260x655": "/models/hvac/gree-u-match-realistic-900-655.glb",
  "1340x260x655": "/models/hvac/gree-u-match-realistic-1340-655.glb",
  "1400x300x700": "/models/hvac/gree-u-match-realistic-1400-700.glb",
};

/**
 * URL del GLB dedicato, o undefined (a valle resta lo schizzo procedurale).
 *
 * - Bare Aermec FCZ (P/PO/PR/POR/PPC): gli id stanno nel catalogo
 *   ventilconvettori; il GLB cambia con profondita (453/558) e lato attacchi.
 *   Il cabinet FCZ non e un bare (gate sulla famiglia). Se il gate fallisce
 *   (profondita stale/manuale) -> undefined, MAI il Gree di un'altra marca.
 * - Canalizzate di catalogo (hvac.json): gate ESATTO su marca+famiglia e
 *   quote (larghezza/altezza/profondita salvate sull'unita). Mitsubishi
 *   PEAD-M JA2 e Daikin FBA-A hanno un GLB per larghezza di carter; Gree
 *   U-Match uno per carter. Quote fuori mappa (taglie editate a mano,
 *   versioni con quote diverse) -> undefined (schizzo).
 * - Macchine manuali/generiche (productId manual-*, catalogVersion manual o
 *   id non piu in catalogo): GLB di riferimento Gree solo entro rapporto di
 *   scala 1,5 per asse rispetto a 900x260x655; oltre -> undefined (schizzo).
 */
export function ductedMachineModelUrl(item: DuctedMachineItem): string | undefined {
  if (item.productId.startsWith("aermec-fcz")) {
    const product = fanCoilProductAtVersion(item.productId, item.catalogVersion);
    if (!product || !BARE_FAMILIES.has(product.family)) return undefined;
    return (
      fanCoilModelUrl({
        manufacturer: product.manufacturer,
        family: product.family,
        widthMm: item.widthMm,
        heightMm: item.heightMm,
        depthMm: item.depthMm,
      }) ?? undefined
    );
  }
  const withinManualGate =
    item.widthMm / 900 >= 1 / MANUAL_MAX_RATIO &&
    item.widthMm / 900 <= MANUAL_MAX_RATIO &&
    item.heightMm / 260 >= 1 / MANUAL_MAX_RATIO &&
    item.heightMm / 260 <= MANUAL_MAX_RATIO &&
    item.depthMm / 655 >= 1 / MANUAL_MAX_RATIO &&
    item.depthMm / 655 <= MANUAL_MAX_RATIO;
  if (
    item.catalogVersion === "manual" ||
    item.productId.startsWith("manual-")
  ) {
    return withinManualGate ? GREE_REFERENCE_URL : undefined;
  }
  const product = hvacProductAtVersion(item.productId, item.catalogVersion);
  if (!product || product.kind !== "ducted") {
    return withinManualGate ? GREE_REFERENCE_URL : undefined;
  }
  if (
    product.manufacturer === "Mitsubishi Electric" &&
    product.family.startsWith("PEAD-M JA2")
  ) {
    return item.heightMm === 250 &&
      item.depthMm === 732 &&
      PEAD_WIDTHS.has(item.widthMm)
      ? `/models/hvac/mitsubishi-pead-realistic-${item.widthMm}.glb`
      : undefined;
  }
  if (product.manufacturer === "Daikin" && product.family.startsWith("FBA-A")) {
    return item.heightMm === 245 &&
      item.depthMm === 800 &&
      FBA_WIDTHS.has(item.widthMm)
      ? `/models/hvac/daikin-fba-realistic-${item.widthMm}.glb`
      : undefined;
  }
  if (product.manufacturer === "Gree" && product.family.startsWith("U-Match")) {
    return GREE_CASINGS[`${item.widthMm}x${item.heightMm}x${item.depthMm}`];
  }
  return undefined;
}

/** Reconstructed sheet-metal casing, discharge frame, rear filter and stiffening ribs. */
export function DuctedMachineBody({
  item,
  selected,
  connection: suppliedConnection,
}: {
  item: DuctedMachineItem;
  selected: boolean;
  connection?: DischargeConnection | null;
}) {
  const fallback = <DuctedMachineSketch item={item} selected={selected} connection={suppliedConnection} />;
  const url = ductedMachineModelUrl(item);
  // Fuori gate (quote editate, bare con profondita stale, manuali enormi):
  // schizzo procedurale, mai il GLB di un'altra marca riscalato.
  if (!url) return fallback;
  return <ModelAssetBoundary fallback={fallback}>
    <Suspense fallback={fallback}>
      <GreeDuctedBody width={item.widthMm / 1000} height={item.heightMm / 1000} depth={item.depthMm / 1000} selected={selected} url={url} />
    </Suspense>
  </ModelAssetBoundary>;
}

function DuctedMachineSketch({ item, selected, connection: suppliedConnection }: {
  item: Pick<Project["hvacSystems"][number]["indoorUnits"][number], "widthMm" | "heightMm" | "depthMm" | "productId" | "catalogVersion">;
  selected: boolean;
  connection?: DischargeConnection | null;
}) {
  const w = item.widthMm / 1000,
    h = item.heightMm / 1000,
    d = item.depthMm / 1000;
  const connection =
    suppliedConnection === undefined
      ? hvacDischargeConnection(
          hvacProductAtVersion(item.productId, item.catalogVersion),
        )
      : suppliedConnection;
  const [ow, oh] = ductedOpening(item.widthMm, item.heightMm, connection);
  const trim = Math.min(0.008, h * 0.03);
  const flange: DetailPart[] = [
    {
      position: [0, oh / 2, d / 2 + 0.001],
      scale: [ow + trim * 2, trim, 0.004],
    },
    {
      position: [0, -oh / 2, d / 2 + 0.001],
      scale: [ow + trim * 2, trim, 0.004],
    },
    { position: [-ow / 2, 0, d / 2 + 0.001], scale: [trim, oh, 0.004] },
    { position: [ow / 2, 0, d / 2 + 0.001], scale: [trim, oh, 0.004] },
  ];
  const details: DetailPart[] = [
    ...Array.from({ length: 6 }, (_, i): DetailPart => ({
      position: [0, h / 2 + 0.0005, ((i + 0.5) / 6 - 0.5) * d * 0.85],
      scale: [w * 0.9, 0.001, 0.006],
    })),
    ...Array.from({ length: 14 }, (_, i): DetailPart => ({
      position: [((i + 0.5) / 14 - 0.5) * w * 0.8, 0, -d / 2 - 0.001],
      scale: [0.004, h * 0.65, 0.001],
    })),
  ];
  return (
    <group dispose={null}>
      <mesh
        geometry={box}
        material={selected ? selectedMetal : metal}
        scale={[w, h, d]}
        castShadow
        receiveShadow
      />
      <mesh
        geometry={box}
        material={recess}
        position={[0, 0, d / 2 + 0.0005]}
        scale={[ow, oh, 0.001]}
      />
      <mesh
        geometry={box}
        material={recess}
        position={[0, 0, -d / 2 - 0.0005]}
        scale={[w * 0.82, h * 0.68, 0.001]}
      />
      <Parts parts={[...flange, ...details]} geometry={box} material={ribs} />
      <mesh
        geometry={box}
        material={ribs}
        position={[w / 2 + 0.0005, 0, -d * 0.12]}
        scale={[0.001, h * 0.72, d * 0.6]}
      />
    </group>
  );
}
