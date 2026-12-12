import { expect, it } from "vitest";
import {
  dossierScenarioChoiceEffectiveValue,
  dossierScenarioChoiceId,
} from "./dossier-scenario-choice";

const scenarios = [{ id: "a" }, { id: "b" }, { id: "c" }];

it("scelta finale stale: finale passato da A a B → scenario:B, mai value fuori options", () => {
  // Senza fix «finale:a» restava selezionata (opzione assente: la select
  // mostra vuoto e il PDF andrebbe su A mentre il finale è B).
  expect(
    dossierScenarioChoiceEffectiveValue("finale:a", scenarios, "b", "c"),
  ).toBe("scenario:b");
  expect(
    dossierScenarioChoiceEffectiveValue("finale:b", scenarios, "b", "c"),
  ).toBe("finale:b");
  // Finale azzerato: l'opzione finale: non esiste più → auto.
  expect(
    dossierScenarioChoiceEffectiveValue("finale:a", scenarios, null, "c"),
  ).toBe("auto");
});

it("scelta attivo stale: attivo passato da A a C → scenario:C", () => {
  expect(
    dossierScenarioChoiceEffectiveValue("attivo:a", scenarios, "b", "c"),
  ).toBe("scenario:c");
  expect(
    dossierScenarioChoiceEffectiveValue("attivo:c", scenarios, "b", "c"),
  ).toBe("attivo:c");
  expect(
    dossierScenarioChoiceEffectiveValue("attivo:a", scenarios, "b", null),
  ).toBe("auto");
});

it("scenario esplicito, plain legacy, auto e id eliminato", () => {
  expect(
    dossierScenarioChoiceEffectiveValue("scenario:a", scenarios, "b", "c"),
  ).toBe("scenario:a");
  expect(dossierScenarioChoiceEffectiveValue("a", scenarios, "b", "c")).toBe(
    "scenario:a",
  );
  expect(
    dossierScenarioChoiceEffectiveValue("auto", scenarios, "b", "c"),
  ).toBe("auto");
  expect(
    dossierScenarioChoiceEffectiveValue("scenario:x", scenarios, "b", "c"),
  ).toBe("auto");
  // Ruolo corrente ma scenario eliminato: ricade sul ruolo corrente.
  expect(
    dossierScenarioChoiceEffectiveValue("finale:x", scenarios, "b", "c"),
  ).toBe("scenario:b");
  expect(dossierScenarioChoiceId("finale:b")).toBe("b");
  expect(dossierScenarioChoiceId("auto")).toBeNull();
});
