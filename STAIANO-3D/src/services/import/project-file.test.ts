import { afterEach, expect, it, vi } from "vitest";
import { createProject } from "@/domain/project";
import { importProjectFile } from "./project-file";

afterEach(() => {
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
