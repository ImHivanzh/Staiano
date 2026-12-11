import { afterEach, expect, it, vi } from "vitest";
import { createProject } from "@/domain/project";
import { calculateRoutesOffThread } from "./calculated-routes";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = false;
  static last: FakeWorker | null = null;
  static created = 0;
  constructor() {
    FakeWorker.last = this;
    FakeWorker.created++;
  }
  postMessage(_message: unknown) {}
  terminate() {
    this.terminated = true;
  }
}

it("riporta l'avanzamento e riusa il worker persistente alla risposta", async () => {
  FakeWorker.created = 0;
  class Answering extends FakeWorker {
    override postMessage() {
      queueMicrotask(() => {
        this.onmessage?.({
          data: { kind: "percorsi", progress: { done: 1, total: 2 } },
        } as MessageEvent);
        this.onmessage?.({
          data: { kind: "percorsi", ducts: [] },
        } as MessageEvent);
      });
    }
  }
  vi.stubGlobal("Worker", Answering);
  const progress: string[] = [];
  await expect(
    calculateRoutesOffThread(createProject("Percorsi"), ["a"], (done, total) =>
      progress.push(`${done}/${total}`),
    ),
  ).resolves.toEqual([]);
  expect(progress).toEqual(["1/2"]);
  // Persistente: niente terminate a fine richiesta, una sola istanza.
  expect(FakeWorker.last!.terminated).toBe(false);
  await expect(
    calculateRoutesOffThread(createProject("Percorsi"), ["a"]),
  ).resolves.toEqual([]);
  expect(FakeWorker.created).toBe(1);
});

it("un worker che tace viene terminato allo scadere e il calcolo ripiega sincrono", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", FakeWorker);
  const ducts = calculateRoutesOffThread(createProject("Percorsi"), ["a"]);
  await vi.advanceTimersByTimeAsync(120000);
  // Timeout idle -> worker terminato, un solo ripiego sincrono sullo stesso
  // input (calculated-routes.ts): id inesistente -> nessun canale congelato.
  await expect(ducts).resolves.toEqual([]);
  expect(FakeWorker.last!.terminated).toBe(true);
});
