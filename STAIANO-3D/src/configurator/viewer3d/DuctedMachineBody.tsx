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

type DuctedMachineItem = Pick<
  Project["hvacSystems"][number]["indoorUnits"][number],
  "widthMm" | "heightMm" | "depthMm" | "productId" | "catalogVersion"
>;

/** Famiglie Aermec senza mobile: stesso set del ramo bare in fan-coil-models.ts. */
const BARE_FAMILIES = new Set(["FCZ P", "FCZ PO", "FCZ PR", "FCZ POR", "FCZ PPC"]);

/**
 * GLB dedicato per le macchine Aermec FCZ bare (P/PO/PR/POR/PPC): il GLB cambia
 * con la taglia (453/558) e col lato attacchi. Gli id aermec-fcz stanno nel
 * catalogo ventilconvettori, non in hvac.json: con hvacProductAtVersion il
 * prodotto sarebbe null e il corpo cadrebbe sul default Gree, senza il bare.
 * Il cabinet FCZ (con mobile) non è un bare: gate esplicito sulla famiglia, così
 * l'URL cabinet non finisce mai nel corpo canalizzato. Per i canalizzati non
 * bare resta undefined (default Gree a valle).
 */
export function ductedMachineModelUrl(item: DuctedMachineItem): string | undefined {
  if (!item.productId.startsWith("aermec-fcz")) return undefined;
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
