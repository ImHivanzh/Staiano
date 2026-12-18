// Scena del piano costruita con le regole TypeScript esistenti, percorsi
// calcolati da `rust/src/negotiate.rs`, risultato applicato come waypoint manuali.
import { Vector3 } from "three";
import { flexibleDuctMinimumRadiusFactor, flexibleDuctOuterRadiusM, flexibleDuctSquashedRadiusM } from "@/domain/catalogs/flexible-ducts";
import { ductScenePaths, findDuctCollisions } from "@/domain/ducted/collisions";
import { ceilingSurfaces } from "@/domain/ducted/ceiling-surfaces";
import { flexibleDuctCurve } from "@/domain/ducted/flexible-curve";
import { wallCrossings } from "@/domain/ducted/fewest-holes";
import { ductEndpoints, ductFanRouting, ductFewestHoleChain, ductMachinePort, ductObstacles, plenumRouteRooms, type DuctEndpoints } from "@/domain/ducted/routes";
import { machinePlenum, placedPlenumGeometry } from "@/domain/ducted/placement";
import type { Duct, Plenum, Project } from "@/schemas/project";

export type NegotiateWasm = {
  memory: WebAssembly.Memory;
  reserve(len: number): number;
  negotiate_routes(): number;
  buffer_len(): number;
};

/** Altri moduli Rust in worker separati: ricevono ingressi completi e restituiscono le uscite. */
export type RouterPool = { size: number; run(inputs: Float64Array[]): Promise<Float64Array[]> };

type Router = { wasm: NegotiateWasm; pool?: RouterPool; keepPlenums?: boolean };

/** Un calcolo nel modulo locale; l'uscita è copiata (il buffer si riusa al calcolo dopo). */
export function runRouter(wasm: NegotiateWasm, data: ArrayLike<number>): Float64Array {
  // Prima `reserve`: se la memoria cresce, il buffer letto prima sarebbe staccato.
  const input = wasm.reserve(data.length);
  new Float64Array(wasm.memory.buffer, input, data.length).set(data);
  const at = wasm.negotiate_routes();
  return new Float64Array(wasm.memory.buffer, at, wasm.buffer_len()).slice();
}

/** Il modulo importa `low_cost` per l'altro router: qui non viene mai chiamato. */
export const negotiateImports = { env: { low_cost: () => 0 } };

const CELL = 0.07;
/** Motivi di `Fail` in `rust/src/negotiate.rs`. */
const FAILURES: Record<number, string> = {
  1: "il raccordo d'uscita dal plenum è dentro un ostacolo",
  2: "il raccordo d'arrivo alla bocchetta è dentro un ostacolo",
  3: "ricerca troppo lunga, nessuna strada trovata",
  4: "nessuna strada libera fra i due collari",
  5: "nessun percorso curvabile fra i due collari",
};
const ROUNDS = 25;

/** Canali che il router può rifare: mai quelli bloccati o tracciati dall'operatore. */
const movable = (duct: Duct) =>
  duct.kind === "flexible" && !!duct.terminalId && !duct.locked &&
  !(duct.routing === "manual" && duct.decisionOrigin !== "calculated");

type Result = { project: Project; warnings: string[]; unsolved: number; unsolvedIds: string[] };

const hits = (p: Project) => findDuctCollisions(p, ductScenePaths(p));
/** Prove di scambio stacchi: ognuna rifà solo i tubi interessati. */
const SWAPS = 40;

/**
 * `only`: i soli canali da calcolare; gli altri restano dove sono e fanno da ostacolo.
 * Le discese verticali (scavalcare e calare in un finto pilastro) risolvono casi
 * che il calcolo piatto non sa fare, ma altrove peggiorano: si provano solo se il
 * primo giro lascia problemi, e vince chi ha meno collisioni e tubi irrisolti.
 */
/** `keepPlenums`: il chiamante tiene solo i canali, quindi niente scambi d'ordine sui plenum. */
export async function negotiate(project: Project, wasm: NegotiateWasm, only?: Set<string>, pool?: RouterPool, keepPlenums = false, quick = false): Promise<{ project: Project; warnings: string[] }> {
  const router: Router = { wasm, pool, keepPlenums };
  // `quick`: solo il primo giro, senza scambi né conteggio urti (anteprima mentre si trascina).
  if (quick) return attempt(project, router, true, only);
  const solve = async (input: Project) => fewerHoles(await swapPorts(await attempt(input, router, true, only), router, only), router, only);
  const result = await solve(project);
  if (!(project.ducts ?? []).some((duct) => ductFanRouting(project, duct))) return result;
  // Ventaglio già pulito: il calcolo senza ventaglio non può fare meglio, si risparmia il doppio giro.
  if (!result.unsolved && !hits(result.project).size) return result;
  // Come il calcolo di prima: il ventaglio cede se così i tubi si urtano di più.
  const plain = await solve({ ...project, plenums: project.plenums.map((p) => ({ ...p, fanRouting: undefined })) });
  return hits(plain.project).size < hits(result.project).size || plain.unsolved < result.unsolved
    ? { ...plain, project: { ...plain.project, plenums: project.plenums } }
    : result;
}

/**
 * «Meno fori»: chi attraversa più muri del necessario si rifà dentro la catena di
 * stanze migliore, e il nuovo percorso vince solo se fora meno senza urtare di più.
 */
async function fewerHoles(result: Result, router: Router, only?: Set<string>): Promise<Result> {
  let best = result;
  const holes = (p: Project, duct: Duct) => {
    const ends = ductEndpoints(p, duct);
    const floor = p.plenums.find((item) => item.id === duct.plenumId)!.floorId;
    return ends ? wallCrossings(p, floor, [ends.start, ...duct.waypoints, ends.end]) : 0;
  };
  for (const { id } of result.project.ducts ?? []) {
    const duct = best.project.ducts!.find((d) => d.id === id)!;
    if (!movable(duct) || (only && !only.has(id))) continue;
    const chain = ductFewestHoleChain(best.project, duct);
    if (!chain) continue;
    const before = holes(best.project, duct);
    if (before <= chain.length - 1) continue;
    const next = await attempt(best.project, router, false, new Set([id]), new Map([[id, chain]]));
    const after = next.project.ducts!.find((d) => d.id === id)!;
    if (!next.unsolved && holes(next.project, after) < before && hits(next.project).size <= hits(best.project).size)
      best = { ...best, project: next.project };
  }
  return best;
}

/** Peso di un esito: un tubo senza strada vale più di qualunque collisione. */
const score = (result: Result, collisions: number) => result.unsolved * 1000 + collisions;

/**
 * Combinazioni di stacchi. Per ogni tubo irrisolto o in collisione si prova lo
 * stacco di ogni fratello sullo stesso plenum macchina: senza geometria propria
 * si scambiano gli stacchi macchina dei due tubi, con geometria si scambiano le
 * due bocchette nell'ordine degli stacchi e si rifanno tutti i suoi tubi. Uno
 * scambio resta solo se lascia meno irrisolti o, a parità, meno collisioni; si
 * riparte finché qualcosa migliora. Mai sui plenum con ordine scelto a mano.
 */
async function swapPorts(result: Result, router: Router, only?: Set<string>): Promise<Result> {
  let best = result;
  let collisions = hits(best.project);
  const tried = new Set<string>();
  const free = (duct: Duct) => movable(duct) && (!only || only.has(duct.id));
  const source = (project: Project, duct: Duct) => {
    const terminal = project.airTerminals.find((t) => t.id === duct.terminalId);
    return terminal ? machinePlenum(project, duct.systemId, terminal.use) : undefined;
  };
  for (let n = 0; n < SWAPS; ) {
    let improved = false;
    const problems = new Set([...best.unsolvedIds, ...collisions.keys()]);
    search: for (const id of problems) {
      const a = best.project.ducts!.find((d) => d.id === id);
      const plenum = a && free(a) ? source(best.project, a) : undefined;
      if (!a || !plenum || plenum.locked || plenum.portOrderManual) continue;
      // Chi urta prova solo con un altro tubo in difficoltà; chi è senza strada con tutti.
      const stuck = best.unsolvedIds.includes(a.id);
      // Raccordo della bocchetta dentro un ostacolo: cambiare lo stacco lato macchina non serve.
      if (stuck && best.warnings.some((w) => w.startsWith(`${a.id}:`) && w.includes(FAILURES[2]))) continue;
      for (const b of best.project.ducts!) {
        if (b.id === a.id || !free(b) || source(best.project, b)?.id !== plenum.id) continue;
        if (!stuck && !problems.has(b.id)) continue;
        const pair = [a.id, b.id].sort().join("|");
        if (tried.has(pair) || n >= SWAPS) continue;
        tried.add(pair);
        const swap = swapped(best.project, plenum, a, b, free, router.keepPlenums);
        if (!swap) continue;
        n++;
        const next = await attempt(swap.project, router, true, swap.ducts);
        const merged: Result = {
          project: next.project,
          warnings: [...best.warnings.filter((w) => !swap.ducts.has(w.split(":")[0])), ...next.warnings.filter((w) => w.includes(":"))],
          unsolvedIds: [...best.unsolvedIds.filter((x) => !swap.ducts.has(x)), ...next.unsolvedIds],
          unsolved: 0,
        };
        merged.unsolved = merged.unsolvedIds.length;
        const after = hits(merged.project);
        if (score(merged, after.size) >= score(best, collisions.size)) continue;
        best = merged;
        collisions = after;
        improved = true;
        break search;
      }
    }
    if (!improved) break;
  }
  return best;
}

/** Progetto con gli stacchi di `a` e `b` scambiati e i tubi da rifare; `null` se non si può. */
function swapped(project: Project, plenum: Plenum, a: Duct, b: Duct, free: (duct: Duct) => boolean, keepPlenums?: boolean): { project: Project; ducts: Set<string> } | null {
  const geometry = placedPlenumGeometry(project, plenum);
  if (geometry && keepPlenums) return null;
  if (!geometry) {
    const portA = ductMachinePort(project, a), portB = ductMachinePort(project, b);
    if (portA === null || portB === null || portA === portB) return null;
    return {
      project: { ...project, ducts: project.ducts!.map((d) => (d.id === a.id ? { ...d, machinePort: portB } : d.id === b.id ? { ...d, machinePort: portA } : d)) },
      ducts: new Set([a.id, b.id]),
    };
  }
  const order = [...new Set(geometry.ports.flatMap((port) => port.branch.terminalIds))];
  const i = order.indexOf(a.terminalId!), j = order.indexOf(b.terminalId!);
  if (i < 0 || j < 0 || i === j) return null;
  // Le bocche si spostano: tutti i tubi del plenum vanno rifatti, quindi devono essere liberi.
  const onPlenum = project.ducts!.filter((d) => d.kind === "flexible" && d.terminalId && d.plenumId === plenum.id);
  if (onPlenum.some((d) => !free(d))) return null;
  [order[i], order[j]] = [order[j], order[i]];
  return {
    project: { ...project, plenums: project.plenums.map((p) => (p.id === plenum.id ? { ...p, portOrder: order } : p)) },
    ducts: new Set(onPlenum.map((d) => d.id)),
  };
}




async function attempt(project: Project, router: Router, descend: boolean, only?: Set<string>, within?: Map<string, string[]>): Promise<Result> {
  const warnings: string[] = [];
  let unsolved = 0;
  const unsolvedIds: string[] = [];
  const updates = new Map<string, Duct["waypoints"]>();
  for (const floor of project.floors) {
    const kept = new Map<string, string>();
    await routeFloor(project, router, descend, floor.id, updates, warnings, kept, only, false, within);
    unsolved += kept.size;
    unsolvedIds.push(...kept.keys());
    // Senza strada pulita e senza un percorso salvato: tracciato provvisorio che
    // ignora gli ostacoli, così il disegno non lo ricalcola sul thread della
    // pagina. Le collisioni restano segnalate dai controlli.
    const bare = new Set((project.ducts ?? []).filter((d) => kept.has(d.id) && movable(d) && d.routing !== "manual").map((d) => d.id));
    if (bare.size) await routeFloor(project, router, descend, floor.id, updates, warnings, new Map(), bare, true);
  }
  return {
    project: {
      ...project,
      ducts: (project.ducts ?? []).map((duct) =>
        updates.has(duct.id)
          ? { ...duct, routing: "manual", decisionOrigin: "calculated", waypoints: updates.get(duct.id)! }
          : duct,
      ),
    },
    warnings,
    unsolved,
    unsolvedIds,
  };
}

/**
 * `kept`: canali che il router non sa risolvere. Restano com'erano e diventano
 * ostacoli, così gli altri si rifanno attorno a loro.
 */
async function routeFloor(project: Project, router: Router, descend: boolean, floorId: string, updates: Map<string, Duct["waypoints"]>, warnings: string[], kept: Map<string, string>, only?: Set<string>, bare?: boolean, within?: Map<string, string[]>) {
  const onFloor = (project.ducts ?? []).filter(
    (duct) => project.plenums.find((p) => p.id === duct.plenumId)?.floorId === floorId,
  );
  const jobs: { duct: Duct; ends: DuctEndpoints; leads: DuctEndpoints[] }[] = [];
  const fixed: { radius: number; points: Vector3[] }[] = [];
  for (const duct of onFloor) {
    if (duct.kind !== "flexible" || !duct.terminalId) continue;
    // Come il calcolo di prima: dritto dal collare sempre più lungo finché la
    // curva si piega; col ventaglio subito lungo, così i rami si aprono.
    const leads = movable(duct) && !kept.has(duct.id) && (!only || only.has(duct.id))
      ? (ductFanRouting(project, duct) ? [3, 4, 1.1] : [1.1, 2, 3, 4]).map((lead) => ductEndpoints(project, duct, lead)).filter((e): e is DuctEndpoints => !!e)
      : [];
    if (leads.length) jobs.push({ duct, ends: leads[0], leads });
    else if (!bare) {
      const curve = flexibleDuctCurve(ductEndpoints(project, duct)?.saved ?? [], duct.diameterMm ?? 160, duct.flexibleProductId);
      if (curve)
        fixed.push({
          radius: flexibleDuctOuterRadiusM(duct.diameterMm ?? 160, duct.flexibleProductId),
          points: curve.curve.getSpacedPoints(Math.max(8, Math.ceil(curve.curve.getLength() / 0.04))),
        });
    }
  }
  if (!jobs.length) return;

  const boxes = bare ? [] : ductObstacles(project, floorId).boxes;
  const surfaces = bare ? [] : ceilingSurfaces(project, floorId);
  const codes = new Map<string, number>();
  const code = (id: string) => codes.get(id) ?? codes.set(id, codes.size).get(id)!;

  // Riquadro di ricerca: gli estremi dei tubi e le stanze del piano.
  const points = [
    ...jobs.flatMap(({ ends }) => [ends.start, ends.end]),
    ...project.rooms.filter((r) => r.floorId === floorId).flatMap((r) => r.polygon.map((p) => ({ ...p, elevationM: undefined }))),
  ];
  // Anche il controsoffitto più alto: un flessibile può scavalcare e ridiscendere.
  const heights = [
    ...jobs.flatMap(({ ends }) => [ends.start.elevationM, ends.end.elevationM]),
    ...(descend ? project.rooms.filter((r) => r.floorId === floorId).map((r) => r.heightM - 0.8) : []),
  ];
  const min = [Math.min(...points.map((p) => p.x)) - 0.3, Math.min(...points.map((p) => p.y)) - 0.3, Math.min(...heights) - 0.5];
  const max = [Math.max(...points.map((p) => p.x)) + 0.3, Math.max(...points.map((p) => p.y)) + 0.3, Math.max(...heights) + 0.8];
  const n = min.map((v, i) => Math.ceil((max[i] - v) / CELL));

  const data: number[] = [CELL, ...min, ...n, bare ? 1 : ROUNDS, descend ? 1 : 0];
  // Da three.js [x, quota, y] a [x, y, quota].
  const xyz = (v: Vector3) => data.push(v.x, v.z, v.y);
  data.push(boxes.length);
  for (const body of boxes) {
    xyz(body.center);
    body.axes.forEach(xyz);
    data.push(...body.half, code(body.deviceId));
    // I flessibili di un vano cavo lo attraversano solo al collare: stessa esenzione.
    for (const id of body.recessedIds ?? []) code(id);
  }
  data.push(surfaces.reduce((sum, s) => sum + s.triangles.length, 0));
  for (const surface of surfaces)
    for (const { triangle } of surface.triangles) {
      [triangle.a, triangle.b, triangle.c].forEach(xyz);
      data.push(code(surface.deviceId), surface.deviceId.startsWith("ceiling:") ? 1 : 0);
    }
  data.push(jobs.length);
  for (const { duct, ends, leads } of jobs) {
    const diameter = duct.diameterMm ?? 160;
    const own = (ids: string[]) => [
      ...ids,
      ...boxes.filter((b) => b.recessedIds?.some((id) => ids.includes(id))).map((b) => b.deviceId),
    ];
    data.push(
      flexibleDuctOuterRadiusM(diameter, duct.flexibleProductId),
      flexibleDuctSquashedRadiusM(diameter, duct.flexibleProductId),
      flexibleDuctMinimumRadiusFactor(duct.flexibleProductId, diameter),
      diameter,
    );
    for (const p of [ends.start, ends.end]) data.push(p.x, p.y, p.elevationM);
    data.push(leads.length);
    for (const lead of leads) for (const p of [lead.from, lead.to]) data.push(p.x, p.y, p.elevationM);
    for (const ids of [own(ends.startIds), own(ends.endIds), ends.endIds]) data.push(ids.length, ...ids.map(code));
    const plenum = project.plenums.find((p) => p.id === duct.plenumId);
    const fan = ductFanRouting(project, duct);
    const chosen = within?.get(duct.id) ?? plenumRouteRooms(plenum);
    const rooms = chosen.length
      ? project.rooms.filter((r) => [...chosen, plenum?.roomId, project.airTerminals.find((t) => t.id === duct.terminalId)?.roomId].includes(r.id) && r.geometryStatus === "closed")
      : [];
    data.push(fan ? 1 : 0, rooms.length ? 1 : 0);
    if (rooms.length)
      for (let y = 0; y < n[1]; y++)
        for (let x = 0; x < n[0]; x++) {
          const p = { x: min[0] + (x + 0.5) * CELL, y: min[1] + (y + 0.5) * CELL };
          // Mezzo muro di margine: il varco fra due stanze scelte resta aperto.
          // Col ventaglio il tubo non taglia nemmeno l'angolo delle altre stanze.
          const other = fan && project.rooms.some((r) => r.floorId === floorId && r.geometryStatus === "closed" && !rooms.includes(r) && insideOrNear(p, r.polygon, 0));
          data.push(!other && rooms.some((r) => insideOrNear(p, r.polygon, 0.35)) ? 1 : 0);
        }
  }
  data.push(fixed.length);
  for (const trace of fixed) {
    data.push(trace.radius, trace.points.length);
    trace.points.forEach(xyz);
  }

  const out = await routed(router, data, jobs.length, bare);
  let i = 2;
  let failed = 0;
  for (const { duct } of jobs) {
    const count = out[i++];
    if (count > 0) i += count * 3;
    else {
      failed++;
      kept.set(duct.id, FAILURES[-count] ?? FAILURES[4]);
      i += out[i] * 3 + 1;
    }
  }
  if (failed && !bare) return routeFloor(project, router, descend, floorId, updates, warnings, kept, only, bare, within);
  for (const [id, reason] of kept) warnings.push(`${id}: ${reason}.`);
  i = 2;
  if (out[1] && !bare) warnings.push(`Restano ${out[1]} conflitti dopo ${out[0]} giri.`);
  for (const { duct } of jobs) {
    const count = out[i++];
    if (count <= 0) {
      i += out[i] * 3 + 1;
      continue;
    }
    const waypoints = [];
    for (let k = 0; k < count; k++, i += 3) waypoints.push({ x: out[i], y: out[i + 1], elevationM: out[i + 2] });
    updates.set(duct.id, waypoints);
  }
}

/**
 * Con più worker: ognuno prova le varianti di un gruppo di tubi (modo 1 di
 * `negotiate.rs`), poi il modulo locale negozia partendo da quelle (modo 2).
 */
async function routed(router: Router, data: number[], jobs: number, bare?: boolean): Promise<Float64Array> {
  const pool = router.pool;
  // Pochi tubi: la scena da rifare in ogni worker costa più della ricerca.
  if (!pool || pool.size < 2 || jobs < 6 || bare) return runRouter(router.wasm, data);
  // Almeno 4 tubi per worker: ognuno ricostruisce la scena del piano.
  const count = Math.min(pool.size, Math.floor(jobs / 4));
  if (count < 2) return runRouter(router.wasm, data);
  const groups = Array.from({ length: count }, (_, g) => Array.from({ length: jobs }, (_, i) => i).filter((i) => i % count === g));
  let parts: Float64Array[];
  try {
    parts = await pool.run(groups.map((g) => Float64Array.from([...data, 1, g.length, ...g])));
  } catch {
    // Un worker caduto (memoria del browser, caricamento): stesso calcolo sul modulo locale.
    router.pool = undefined;
    return runRouter(router.wasm, data);
  }
  const preset: number[][] = Array.from({ length: jobs }, () => [0]);
  for (const out of parts)
    for (let i = 1, n = 0; n < out[0]; n++) {
      const job = out[i++];
      const status = out[i];
      const length = status > 0 ? 5 + out[i + 4] * 3 : 2 + out[i + 1] * 3;
      preset[job] = [...out.subarray(i, i + length)];
      i += length;
    }
  return runRouter(router.wasm, [...data, 2, ...preset.flat()]);
}

function insideOrNear(p: { x: number; y: number }, polygon: { x: number; y: number }[], reach: number) {
  let inside = false;
  let near = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y) <= reach) near = true;
  }
  return inside || near;
}
