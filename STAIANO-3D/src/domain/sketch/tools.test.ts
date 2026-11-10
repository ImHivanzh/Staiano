import { describe, expect, it } from "vitest";
import { createProject } from "@/domain/project";
import type { Project } from "@/schemas/project";
import { pickFace, type P3 } from "./geometry";
import { projectSchema } from "@/schemas/project";
import { addRectangle } from "@/domain/project";
import {
  candidate,
  click,
  finishLine,
  hover,
  newSession,
  parseLength,
  parseTyped,
  repeatPushPull,
  roomFaceSolids,
  type Hit,
  type Session,
} from "./tools";

let n = 0;
const newId = () => `id${++n}`;
const base = (): Project => createProject("Prova", 35);
const floorOf = (p: Project) => p.floors[0].id;
const down = { x: 0, y: 0, z: -1 };

function at(project: Project, x: number, y: number, z = 0, s?: Session): Hit {
  const ray = { origin: { x, y, z: 20 }, dir: down };
  const pick = pickFace(project.solids ?? [], ray);
  const cursor: P3 = pick && !s?.pts.length ? pick.point : { x, y, z };
  return { ray, cursor, pick, lineId: null };
}
function run(project: Project, tool: Parameters<typeof newSession>[0], clicks: [number, number][]) {
  let s = newSession(tool),
    p = project;
  for (const [x, y] of clicks) {
    const out = click(p, floorOf(p), s, at(p, x, y, s.pts[0]?.z ?? 0, s), newId);
    s = out.session;
    p = out.project ?? p;
  }
  return { s, p };
}

describe("strumenti di modellazione", () => {
  it("rettangolo: due clic creano una faccia piana", () => {
    const { p } = run(base(), "rect", [[0, 0], [4, 3]]);
    expect(p.solids).toHaveLength(1);
    expect(p.solids![0].heightM).toBe(0);
  });

  it("linea chiusa sul primo punto crea una faccia, aperta lascia linee libere", () => {
    const closed = run(base(), "line", [[0, 0], [4, 0], [4, 3], [0, 3], [0, 0]]);
    expect(closed.p.solids).toHaveLength(1);
    expect(closed.p.sketchLines ?? []).toHaveLength(0);
    const open = run(base(), "line", [[0, 0], [4, 0], [4, 3]]);
    const done = finishLine(open.p, floorOf(open.p), open.s, newId);
    expect(done.project?.sketchLines).toHaveLength(2);
  });

  it("linee che si incrociano non chiudono la faccia", () => {
    const x = run(base(), "line", [[0, 0], [4, 4], [4, 0], [0, 4], [0, 0]]);
    expect(x.p.solids ?? []).toHaveLength(0);
  });

  it("tira/spingi: clic sulla faccia, movimento, clic; la casella delle misure dà la distanza esatta", () => {
    const { p } = run(base(), "rect", [[0, 0], [4, 3]]);
    let s = newSession("pushpull");
    s = click(p, floorOf(p), s, at(p, 1, 1), newId).session;
    expect(s.face?.kind).toBe("top");
    s = hover(s, { ...at(p, 1, 1), ray: { origin: { x: 1, y: 1, z: 2.5 }, dir: { x: 1, y: 0, z: 0 } } });
    s = { ...s, typed: "2,5" };
    const out = click(p, floorOf(p), s, { ...at(p, 1, 1), ray: { origin: { x: 1, y: 1, z: 2.5 }, dir: { x: 1, y: 0, z: 0 } } }, newId);
    expect(out.project!.solids![0].heightM).toBeCloseTo(2.5);
    expect(out.session.lastDistance).toBeCloseTo(2.5);
    const again = repeatPushPull(out.project!, out.session, at(out.project!, 6, 6));
    expect(again.project).toBeUndefined();
  });

  it("contorno e muovi: il nucleo interno si sposta in verticale col blocco asse", () => {
    const { p } = run(base(), "rect", [[0, 0], [4, 3]]);
    let s = newSession("offset");
    s = click(p, floorOf(p), s, at(p, 2, 1.5), newId).session;
    s = { ...s, typed: "0.5", value: -1 };
    const off = click(p, floorOf(p), s, at(p, 2, 1.5), newId);
    expect(off.project!.solids).toHaveLength(2);
    let m = newSession("move");
    m = click(off.project!, floorOf(p), m, at(off.project!, 2, 1.5), newId).session;
    expect(m.solidId).toBe(off.project!.solids![1].id);
    m = { ...m, lock: "z", typed: "1" , cursor: { x: 2, y: 1.5, z: 1 } };
    const moved = candidate(off.project!, floorOf(p), m, newId).project;
    expect(moved.solids![1].baseZ).toBeCloseTo(1);
  });

  it("gomma cancella il volume sotto il cursore", () => {
    const { p } = run(base(), "rect", [[0, 0], [4, 3]]);
    const out = click(p, floorOf(p), newSession("erase"), at(p, 1, 1), newId);
    expect(out.project!.solids).toHaveLength(0);
  });

  it("misure digitate", () => {
    expect(parseLength("2,5")).toBe(2.5);
    expect(parseLength("250cm")).toBe(2.5);
    expect(parseLength("2500 mm")).toBe(2.5);
    expect(parseTyped("3;2")).toEqual([3, 2]);
    expect(parseTyped("abc")).toBeNull();
  });
});

describe("tetto come in SketchUp", () => {
  const box = () => {
    const { p } = run(base(), "rect", [[0, 0], [6, 4]]);
    return { ...p, solids: [{ ...p.solids![0], heightM: 3 }] };
  };

  it("linea da spigolo a spigolo divide la faccia, Sposta ↑ sul colmo crea le due falde", () => {
    const p = box();
    const f = floorOf(p);
    let s = newSession("line");
    s = click(p, f, s, { ...at(p, 0, 2), cursor: { x: 0, y: 2, z: 3 } }, newId).session;
    const split = click(p, f, s, { ...at(p, 6, 2), cursor: { x: 6, y: 2, z: 3 } }, newId);
    expect(split.project!.solids).toHaveLength(2);
    expect(split.project!.sketchLines ?? []).toHaveLength(0);
    const edge: [P3, P3] = [
      { x: 0, y: 2, z: 3 },
      { x: 6, y: 2, z: 3 },
    ];
    let m = newSession("move");
    m = click(split.project!, f, m, { ...at(split.project!, 3, 2), cursor: { x: 3, y: 2, z: 3 }, edge }, newId).session;
    expect(m.targets).toHaveLength(2);
    m = { ...m, lock: "z", cursor: { x: 3, y: 2, z: 4.5 } };
    const roof = candidate(split.project!, f, m, newId).project;
    for (const solid of roof.solids!) {
      const tops = solid.profile.map((q) => q.top);
      expect(Math.max(...(tops as number[]))).toBeCloseTo(4.5);
      expect(Math.min(...(tops as number[]))).toBeCloseTo(3);
      expect(projectSchema.safeParse(roof).success).toBe(true);
    }
    // La falda si colpisce col raggio a metà pendenza.
    const hit = pickFace(roof.solids!, { origin: { x: 3, y: 1, z: 20 }, dir: down });
    expect(hit?.point.z).toBeCloseTo(3.75);
  });

  it("strumento Tetto: due falde e padiglione su un rettangolo, quota del colmo digitata", () => {
    const p = box();
    const f = floorOf(p);
    for (const [style, count] of [["gable", 2], ["hip", 4]] as const) {
      let s = { ...newSession("roof"), roofStyle: style };
      s = click(p, f, s, at(p, 2, 2), newId).session;
      expect(s.face?.z).toBeCloseTo(3);
      s = { ...s, typed: "1.2" };
      const out = click(p, f, s, at(p, 2, 2), newId);
      const added = out.project!.solids!.slice(1);
      expect(added).toHaveLength(count);
      expect(Math.max(...added.flatMap((x) => x.profile.map((q) => q.top!)))).toBeCloseTo(4.2);
      expect(added.every((x) => x.baseZ === 3)).toBe(true);
    }
  });

  it("Tira/Spingi sul soffitto di una stanza ne cambia l'altezza", () => {
    let p = base();
    p = addRectangle(p, p.floors[0].id, { width: 5, length: 4, height: 2.7, name: "Sala" });
    const f = floorOf(p);
    const room = p.rooms[0];
    const faces = roomFaceSolids(p, f);
    expect(faces).toHaveLength(1);
    const ray = { origin: { x: 2, y: 2, z: 20 }, dir: down };
    const pick = pickFace(faces, ray)!;
    let s = newSession("pushpull");
    s = click(p, f, s, { ray, cursor: pick.point, pick, lineId: null }, newId).session;
    s = { ...s, typed: "0.5", value: 1 };
    const out = click(p, f, s, { ray, cursor: pick.point, pick, lineId: null }, newId);
    expect(out.project!.rooms[0].heightM).toBeCloseTo(room.heightM + 0.5);
  });

  it("Tira/Spingi non abbassa il soffitto sotto il controsoffitto", () => {
    let p = base();
    p = addRectangle(p, p.floors[0].id, { width: 5, length: 4, height: 2.7, name: "Sala" });
    p.rooms[0].ceilingHeightM = 2.4;
    const f = floorOf(p);
    const [face] = roomFaceSolids(p, f);
    const ray = { origin: { x: 2, y: 2, z: 20 }, dir: down };
    const pick = pickFace([face], ray)!;
    const s = { ...newSession("pushpull"), face: pick.face, pts: [pick.point], value: -0.4 };
    const out = candidate(p, f, s, newId);
    expect(out.error).toMatch(/controsoffitto/);
    expect(out.project).toBe(p);
    const ok = candidate(p, f, { ...s, value: -0.2 }, newId);
    expect(ok.error).toBeUndefined();
    expect(projectSchema.safeParse(ok.project).success).toBe(true);
  });
});
