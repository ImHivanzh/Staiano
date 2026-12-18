import type { RouterPool } from "@/domain/ducted/negotiate";

/** Gruppo di worker Rust per le varianti dei tubi; `close` li ferma a calcolo finito. */
export function routerPool(size: number): RouterPool & { close(): void } {
  const workers = Array.from({ length: size }, () => new Worker("/workers/router.worker.js"));
  const pending = new Map<number, (out: Float64Array) => void>();
  let next = 0;
  for (const worker of workers)
    worker.onmessage = (event: MessageEvent<{ id: number; out: Float64Array }>) => {
      pending.get(event.data.id)?.(event.data.out);
      pending.delete(event.data.id);
    };
  return {
    size,
    run: (inputs) =>
      Promise.all(
        inputs.map(
          (data, k) =>
            new Promise<Float64Array>((done, fail) => {
              const id = next++;
              pending.set(id, done);
              workers[k % size].onerror = (error) => fail(new Error(error.message));
              workers[k % size].postMessage({ id, data }, { transfer: [data.buffer] });
            }),
        ),
      ),
    close: () => workers.forEach((worker) => worker.terminate()),
  };
}
