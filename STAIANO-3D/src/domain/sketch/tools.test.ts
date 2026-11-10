import { describe, expect, it } from "vitest";
import { createProject } from "@/domain/project";
import type { Project } from "@/schemas/project";
import { pickFace, type P3 } from "./geometry";
import {
  candidate,
  click,
  finishLine,
  hover,
  newSession,
  parseLength,
  parseTyped,
  repeatPushPull,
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
