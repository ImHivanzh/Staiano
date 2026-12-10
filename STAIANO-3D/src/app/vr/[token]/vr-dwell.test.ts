import { describe, expect, it } from "vitest";
import {
  MENU_DWELL_MS,
  TELEPORT_DWELL_MS,
  createDwellState,
  stepDwell,
} from "./vr-dwell";

describe("dwell da sguardo", () => {
  it("il progresso cresce da 0 a 1 sulla soglia", () => {
    const s0 = createDwellState();
    const a = stepDwell(s0, "teleport:1:2:0", 1000, TELEPORT_DWELL_MS);
    expect(a.progress).toBe(0);
    expect(a.triggered).toBe(false);

    const b = stepDwell(a.state, "teleport:1:2:0", 1600, TELEPORT_DWELL_MS);
    expect(b.progress).toBeCloseTo(0.5);
    expect(b.triggered).toBe(false);

    const c = stepDwell(b.state, "teleport:1:2:0", 2200, TELEPORT_DWELL_MS);
    expect(c.progress).toBe(1);
    expect(c.triggered).toBe(true);
  });

  it("scatta una sola volta per permanenza, anche restando fermi dopo", () => {
    const a = stepDwell(createDwellState(), "menu:recenter", 0, MENU_DWELL_MS);
    const hit = stepDwell(
      a.state,
      "menu:recenter",
      MENU_DWELL_MS,
      MENU_DWELL_MS,
    );
    expect(hit.triggered).toBe(true);
    expect(hit.state.needsRearm).toBe(true);

    const after = stepDwell(
      hit.state,
      "menu:recenter",
      MENU_DWELL_MS + 5000,
      MENU_DWELL_MS,
    );
    expect(after.triggered).toBe(false);
    // Agganciato: nessun progresso finché lo sguardo non si solleva (null).
    expect(after.progress).toBe(0);
  });

  it("dopo lo scatto, un bersaglio diverso senza null non fa ripartire il timing", () => {
    const a = stepDwell(
      createDwellState(),
      "teleport:0:0:0",
      0,
      TELEPORT_DWELL_MS,
    );
    const hit = stepDwell(
      a.state,
      "teleport:0:0:0",
      TELEPORT_DWELL_MS,
      TELEPORT_DWELL_MS,
    );
    expect(hit.triggered).toBe(true);

    // Lo sguardo scorre sul pavimento: niente catena di teletrasporti.
    const moved = stepDwell(
      hit.state,
      "teleport:3:0:0",
      TELEPORT_DWELL_MS + 100,
      TELEPORT_DWELL_MS,
    );
    expect(moved.triggered).toBe(false);
    expect(moved.progress).toBe(0);

    const later = stepDwell(
      moved.state,
      "teleport:3:0:0",
      TELEPORT_DWELL_MS + 100 + TELEPORT_DWELL_MS * 3,
      TELEPORT_DWELL_MS,
    );
    expect(later.triggered).toBe(false);
    expect(later.progress).toBe(0);
  });

  it("dopo lo scatto serve il null per riarmare, poi il nuovo bersaglio scatta", () => {
    const a = stepDwell(
      createDwellState(),
      "teleport:0:0:0",
      0,
      TELEPORT_DWELL_MS,
    );
    const hit = stepDwell(
      a.state,
      "teleport:0:0:0",
      TELEPORT_DWELL_MS,
      TELEPORT_DWELL_MS,
    );
    expect(hit.triggered).toBe(true);

    const same = stepDwell(
      hit.state,
      "teleport:0:0:0",
      5000,
      TELEPORT_DWELL_MS,
    );
    expect(same.triggered).toBe(false);

    const lifted = stepDwell(same.state, null, 5100, TELEPORT_DWELL_MS);
    expect(lifted.state).toEqual(createDwellState());

    const again = stepDwell(
      lifted.state,
      "teleport:9:9:0",
      5200,
      TELEPORT_DWELL_MS,
    );
    expect(again.progress).toBe(0);
    expect(again.triggered).toBe(false);
    const early = stepDwell(
      again.state,
      "teleport:9:9:0",
      5200 + 600,
      TELEPORT_DWELL_MS,
    );
    expect(early.triggered).toBe(false);
    expect(early.progress).toBeCloseTo(0.5);
    const refired = stepDwell(
      again.state,
      "teleport:9:9:0",
      5200 + TELEPORT_DWELL_MS,
      TELEPORT_DWELL_MS,
    );
    expect(refired.triggered).toBe(true);
    expect(refired.state.needsRearm).toBe(true);
  });

  it("la soglia istantanea scatta una volta e poi resta agganciata", () => {
    const hit = stepDwell(createDwellState(), "menu:grid", 100, 0);
    expect(hit.triggered).toBe(true);
    const after = stepDwell(hit.state, "menu:exit", 200, 0);
    expect(after.triggered).toBe(false);
    expect(after.progress).toBe(0);
  });

  it("l'assenza di bersaglio azzera progresso e permanenza", () => {
    const a = stepDwell(createDwellState(), "menu:grid", 0, MENU_DWELL_MS);
    const mid = stepDwell(a.state, "menu:grid", 750, MENU_DWELL_MS);
    expect(mid.progress).toBeCloseTo(0.5);

    const cleared = stepDwell(mid.state, null, 800, MENU_DWELL_MS);
    expect(cleared.progress).toBe(0);
    expect(cleared.triggered).toBe(false);
    expect(cleared.state).toEqual(createDwellState());

    // Dopo l'azzeramento serve di nuovo l'intera permanenza.
    const again = stepDwell(cleared.state, "menu:grid", 900, MENU_DWELL_MS);
    const need = stepDwell(again.state, "menu:grid", 900 + 750, MENU_DWELL_MS);
    expect(need.triggered).toBe(false);
    expect(need.progress).toBeCloseTo(0.5);
  });

  it("il cambio bersaglio ricomincia da capo senza ereditare il tempo", () => {
    const a = stepDwell(
      createDwellState(),
      "teleport:0:0:0",
      0,
      TELEPORT_DWELL_MS,
    );
    const near = stepDwell(a.state, "teleport:0:0:0", 1100, TELEPORT_DWELL_MS);
    expect(near.progress).toBeCloseTo(1100 / TELEPORT_DWELL_MS);
    expect(near.triggered).toBe(false);

    const moved = stepDwell(
      near.state,
      "teleport:3:0:0",
      1150,
      TELEPORT_DWELL_MS,
    );
    expect(moved.progress).toBe(0);
    expect(moved.triggered).toBe(false);

    const done = stepDwell(
      moved.state,
      "teleport:3:0:0",
      1150 + TELEPORT_DWELL_MS,
      TELEPORT_DWELL_MS,
    );
    expect(done.triggered).toBe(true);
  });

  it("soglie diverse per tipo: teletrasporto 1200 ms, menù 1500 ms", () => {
    expect(TELEPORT_DWELL_MS).toBe(1200);
    expect(MENU_DWELL_MS).toBe(1500);

    const t0 = stepDwell(
      createDwellState(),
      "teleport:1:1:0",
      0,
      TELEPORT_DWELL_MS,
    );
    const tHit = stepDwell(
      t0.state,
      "teleport:1:1:0",
      TELEPORT_DWELL_MS,
      TELEPORT_DWELL_MS,
    );
    expect(tHit.triggered).toBe(true);

    // Alla stessa soglia più breve un bersaglio menù non è ancora scattato.
    const m0 = stepDwell(createDwellState(), "menu:exit", 0, MENU_DWELL_MS);
    const mEarly = stepDwell(
      m0.state,
      "menu:exit",
      TELEPORT_DWELL_MS,
      MENU_DWELL_MS,
    );
    expect(mEarly.triggered).toBe(false);
    expect(mEarly.progress).toBeCloseTo(TELEPORT_DWELL_MS / MENU_DWELL_MS);
    const mHit = stepDwell(m0.state, "menu:exit", MENU_DWELL_MS, MENU_DWELL_MS);
    expect(mHit.triggered).toBe(true);
  });

  it("non cambia lo stato in ingresso (funzione pura)", () => {
    const before = createDwellState();
    stepDwell(before, "menu:grid", 100, MENU_DWELL_MS);
    expect(before).toEqual(createDwellState());
  });

  it("un salto di orologio all'indietro non produce progresso né scatto", () => {
    const a = stepDwell(createDwellState(), "menu:grid", 5000, MENU_DWELL_MS);
    const back = stepDwell(a.state, "menu:grid", 4000, MENU_DWELL_MS);
    expect(back.progress).toBe(0);
    expect(back.triggered).toBe(false);
  });
});
