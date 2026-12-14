import { afterEach, expect, it, vi } from "vitest";
import { createProject } from "@/domain/project";
import { importProjectFile } from "./project-file";
import {
  addGuidedTerminal,
  guidedProjectFixture,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "@/domain/ducted/graphic-installation";
import { placeSupplyPlenum } from "@/domain/ducted/placement";
import { addTerminalPlenum } from "@/domain/ducted/attached-plenums";

/** Duct che il congelamento deve rifiutare, per il caso «resta da calcolare». */
const unfreezable = vi.hoisted(() => ({ ductId: null as string | null }));
vi.mock("@/domain/ducted/freeze-routes", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/domain/ducted/freeze-routes")>();
  return {
    ...actual,
    frozenDuct: (
      project: Parameters<typeof actual.frozenDuct>[0],
      duct: Parameters<typeof actual.frozenDuct>[1],
    ) => {
      if (duct.id === unfreezable.ductId)
        throw new Error("Canale infreezabile (prova).");
      return actual.frozenDuct(project, duct);
    },
  };
});

afterEach(() => {
  unfreezable.ductId = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  static last: FakeWorker | null = null;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(_message: unknown, _list?: Transferable[]) {}
  terminate() {
    this.terminated = true;
  }
}

it("trasferisce il buffer del progetto al worker senza clonarlo come stringa", async () => {
  const project = { ...createProject("Importato"), ducts: [] };
  let sentBuffer: ArrayBuffer | undefined;
  let transfer: Transferable[] = [];
  class TestWorker extends FakeWorker {
    override postMessage(
      message: { buffer: ArrayBuffer },
      list: Transferable[],
    ) {
      sentBuffer = message.buffer;
      transfer = list;
      queueMicrotask(() => {
        this.onmessage?.({ data: { phase: "bocchette" } } as MessageEvent);
        this.onmessage?.({ data: { project } } as MessageEvent);
      });
    }
  }
  vi.stubGlobal("Worker", TestWorker);

  const phases: string[] = [];
  const imported = await importProjectFile(
    new File(["{}"], "progetto.hvacproj"),
    (phase) => phases.push(phase),
  );
  // Il worker apre e basta: percorsi e collisioni restano quelli del file.
  expect(imported).toEqual(project);
  expect(phases).toEqual(["bocchette"]);
  expect(sentBuffer).toBeInstanceOf(ArrayBuffer);
  expect(transfer).toEqual([sentBuffer]);
  expect(FakeWorker.last!.terminated).toBe(true);
});

it("le fasi azzerano il silenzio, non la durata totale", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", FakeWorker);
  const project = createProject("Avanzato");
  const imported = importProjectFile(new File(["{}"], "progetto.hvacproj"));
  await vi.advanceTimersByTimeAsync(0);
  const worker = FakeWorker.last!;
  await vi.advanceTimersByTimeAsync(100000);
  worker.onmessage?.({ data: { phase: "lettura" } } as MessageEvent);
  await vi.advanceTimersByTimeAsync(100000);
  worker.onmessage?.({ data: { project } } as MessageEvent);
  await expect(imported).resolves.toEqual(project);
  expect(worker.terminated).toBe(true);
});

it("senza Worker il file di schema corrente segue la stessa sequenza del worker: plenum stale riallineato e percorso calculated riaperto", async () => {
  vi.stubGlobal("Worker", undefined);
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  const duct = (p.ducts ?? []).find((item) => item.plenumId === plenum.id)!;
  const staleWaypoints = [{ x: 1, y: 1, elevationM: 2.5 }];
  const stale = {
    ...p,
    plenums: p.plenums.map((item) =>
      item.id === plenum.id
        ? {
            ...item,
            position: { x: item.position.x, y: item.position.y + 0.037 },
          }
        : item,
    ),
    ducts: (p.ducts ?? []).map((item) =>
      item.id === duct.id
        ? {
            ...item,
            routing: "manual" as const,
            decisionOrigin: "calculated" as const,
            waypoints: staleWaypoints,
          }
        : item,
    ),
  };
  const file = new File([JSON.stringify(stale)], "progetto.hvacproj", {
    type: "application/json",
  });
  const imported = await importProjectFile(file);
  const healedPlenum = imported.plenums.find((item) => item.id === plenum.id)!;
  expect(healedPlenum.position.x).toBeCloseTo(terminal.position.x, 6);
  expect(healedPlenum.position.y).toBeCloseTo(terminal.position.y, 6);
  const reopened = (imported.ducts ?? []).find((item) => item.id === duct.id)!;
  // Riapero dall'heal e ricalcolato in place: non è più il percorso salvato.
  expect(reopened.waypoints).not.toEqual(staleWaypoints);
});

it("senza Worker un duct infreezabile non abortisce l'import: resta da calcolare", async () => {
  vi.stubGlobal("Worker", undefined);
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 1000);
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  const duct = (p.ducts ?? []).find(
    (item) =>
      item.kind === "flexible" && item.routing !== "manual" && !item.locked,
  )!;
  expect(duct).toBeDefined();
  unfreezable.ductId = duct.id;
  const file = new File([JSON.stringify(p)], "progetto.hvacproj", {
    type: "application/json",
  });
  const imported = await importProjectFile(file);
  const kept = (imported.ducts ?? []).find((item) => item.id === duct.id)!;
  expect(kept).toBeDefined();
  // Non congelato: resta automatico, come nel worker (try/catch per duct).
  expect(kept.routing).toBe(duct.routing);
  expect(kept.waypoints).toEqual(duct.waypoints);
});

it("un worker che tace per due minuti fa fallire l'importazione", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", FakeWorker);
  const imported = importProjectFile(new File(["{}"], "progetto.hvacproj"));
  const rejected = expect(imported).rejects.toThrow(
    "Importazione interrotta: il lettore non risponde da due minuti.",
  );
  await vi.advanceTimersByTimeAsync(0);
  await vi.advanceTimersByTimeAsync(120000);
  await rejected;
  expect(FakeWorker.last!.terminated).toBe(true);
});
