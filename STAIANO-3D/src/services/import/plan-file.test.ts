import { describe, expect, it, vi } from "vitest";
import { withTimeout } from "./with-timeout";

describe("withTimeout", () => {
  it("rifiuta con il messaggio indicato quando il lavoro non si risolve mai", async () => {
    await expect(
      withTimeout(new Promise<never>(() => {}), 10, "lettura scaduta"),
    ).rejects.toThrow("lettura scaduta");
  });

  it("restituisce il valore e non lascia timer appesi", async () => {
    vi.useFakeTimers();
    try {
      await expect(
        withTimeout(Promise.resolve("ok"), 1000, "scaduto"),
      ).resolves.toBe("ok");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("propaga l'errore originale del lavoro", async () => {
    const original = new Error("errore pdf");
    await expect(
      withTimeout(Promise.reject(original), 1000, "scaduto"),
    ).rejects.toBe(original);
  });
});
