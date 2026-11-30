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
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(_message: unknown) {}
  terminate() {
    this.terminated = true;
  }
}

it("riporta l'avanzamento e chiude il worker alla risposta", async () => {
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
  expect(FakeWorker.last!.terminated).toBe(true);
});

it("un worker che tace restituisce null senza rompere il chiamante", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("Worker", FakeWorker);
  const ducts = calculateRoutesOffThread(createProject("Percorsi"), ["a"]);
  await vi.advanceTimersByTimeAsync(120000);
  await expect(ducts).resolves.toBeNull();
  expect(FakeWorker.last!.terminated).toBe(true);
});
