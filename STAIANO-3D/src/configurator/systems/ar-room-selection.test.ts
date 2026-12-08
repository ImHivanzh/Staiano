import { describe, expect, it } from "vitest";
import { arRoomSelection } from "./ar-room-selection";

describe("selezione stanza AR", () => {
  it("sceglie una stanza se viene aggiunta dopo l'apertura della vista", () => {
    expect(arRoomSelection("", [], false)).toBe("");
    expect(arRoomSelection("", [{ id: "camera" }], false)).toBe("camera");
  });
  it("sostituisce una stanza eliminata senza link attivo", () => {
    expect(arRoomSelection("camera", [{ id: "cucina" }], false)).toBe("cucina");
  });
  it("conserva la stanza già esportata con link attivo, anche se eliminata", () => {
    expect(arRoomSelection("camera", [{ id: "cucina" }], true)).toBe("camera");
  });
});
