import { expect, it } from "vitest";
import { standardFanCoilFamilies } from "./FanCoilPanel";

it("Aermec a 2 tubi: le famiglie di serie sono i gruppi senza mobile, PR/POR/PPC inclusi", () => {
  expect(
    standardFanCoilFamilies("Aermec", "2", ["FCZ", "FCZ P", "FCZ PR", "Altra"]),
  ).toEqual(["FCZ P", "FCZ PO", "FCZ PR", "FCZ POR", "FCZ PPC"]);
});

it("nessuna restrizione fuori da Aermec a 2 tubi", () => {
  const families = ["FCZ", "FCZ P"];
  expect(standardFanCoilFamilies("Aermec", "4", families)).toBe(families);
  expect(standardFanCoilFamilies("Innova", "2", families)).toBe(families);
  expect(standardFanCoilFamilies("Aermec", "", families)).toBe(families);
});
