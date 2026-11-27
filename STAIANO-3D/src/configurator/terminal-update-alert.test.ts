import { expect, it } from "vitest";
import { terminalUpdateAlert } from "./terminal-update-alert";

it("nessun avviso quando la portata installata copre la macchina", () => {
  expect(terminalUpdateAlert(0)).toBeUndefined();
});

it("pochi decimi di m³/h sono rumore di somma, non un problema", () => {
  // Le portate installate si sommano in virgola mobile: 523,9999999999999 m³/h.
  expect(terminalUpdateAlert(0.4)).toBeUndefined();
});

it("segnala la portata che manca, arrotondata", () => {
  expect(terminalUpdateAlert(159.00000000000003)).toBe(
    "Mancano 159 m³/h: aggiorna le bocchette",
  );
});
