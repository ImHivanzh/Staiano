import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeProject } from "@/services/project/format";
import { useProjectStore } from "./project-store";

describe("commit del progetto grande", () => {
  it("resta sotto 25 ms", () => {
    const project = decodeProject(
      readFileSync("tests/fixtures/large.hvacproj", "utf8"),
    );
    useProjectStore.getState().load(project);
    const commit = useProjectStore.getState().commit;
    // Il comando di dominio sul fixture (200 muri, 50 stanze) costa decine di
    // millisecondi ed è fuori da questa guardia: qui si misura il percorso
    // dello store (clone, sincronizzazioni, validazione), che il drag ripete.
    for (let index = 0; index < 3; index++) commit((current) => current);
    const times: number[] = [];
    for (let index = 0; index < 10; index++) {
      const started = performance.now();
      commit((current) => current);
      times.push(performance.now() - started);
    }
    expect(useProjectStore.getState().error).toBeNull();
    // La mediana ignora il singolo picco dovuto a GC o carico della suite:
    // una regressione vera alza tutti i commit, non uno solo.
    const ordered = [...times].sort((a, b) => a - b);
    expect(ordered[Math.floor(ordered.length / 2)]).toBeLessThan(25);
  });
});
