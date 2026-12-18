// Stessa firma di segmentInsideFloor; i poligoni si caricano una sola volta.
import { solidWalls } from "@/domain/geometry/indoor-route";
import type { Point } from "@/schemas/project";
import { send, wasm } from "./wasm";

// shortcut: oltre 256 piani si ricarica tutto; per l'app servirà liberare i singoli.
const LIMIT = 256;
let handles = new WeakMap<Point[][], number>();
let loaded = 0;

function handle(polygons: Point[][]) {
  let id = handles.get(polygons);
  if (id !== undefined) return id;
  if (loaded === LIMIT) {
    wasm.floors_clear();
    handles = new WeakMap();
    loaded = 0;
  }
  const solid = solidWalls(polygons);
  const data = [polygons.length, solid.length];
  for (const polygon of [...polygons, ...solid]) {
    data.push(polygon.length);
    for (const p of polygon) data.push(p.x, p.y);
  }
  send(data);
  id = wasm.floor_add();
  handles.set(polygons, id);
  loaded++;
  return id;
}

export const segmentInsideFloor = (a: Point, b: Point, polygons: Point[][]) =>
  wasm.segment_inside_floor(handle(polygons), a.x, a.y, b.x, b.y) === 1;
