import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  guidedTerminalPoint,
} from "../../../tests/guided-fixture";
import { ensureInstallations } from "../installations";
import { applyManualDuctedSystem } from "../ducted/apply";
import {
  placeDuctedDraft,
  saveTerminalOnPlan,
} from "../ducted/graphic-installation";
import { projectSchema, type Project } from "@/schemas/project";
import { copyTerminalConfiguration } from "./copy-configuration";

function fixture() {
  const project = ensureInstallations(guidedProjectFixture());
  const system = project.hvacSystems[0];
  return applyManualDuctedSystem(
    project,
    system.roomIds,
    system.genericMachine!,
    system.id,
    system.installationId,
  );
}

function terminal(
  project: Project,
  family: { familyCode: string; variantId: string; operatingPointIndex: number },
  point: { x: number; y: number },
  color: string,
  lengthMm = 500,
) {
  return saveTerminalOnPlan(
    project,
    {
      roomId: project.rooms[0].id,
      systemId: project.hvacSystems[0].id,
      installationId: project.hvacSystems[0].installationId,
      familyCode: family.familyCode,
      variantId: family.variantId,
      operatingPointIndex: family.operatingPointIndex,
      use: "supply",
      mounting: "ceiling",
      lengthMm,
      color,
    },
    point,
  );
}

it("copia modello, taglia e finitura su un'altra bocchetta conservandone la posizione", () => {
  let project = fixture();
  project = terminal(
    project,
    {
      familyCode: "EBIA",
      variantId: "ecoclima-ebia-500x200",
      operatingPointIndex: 0,
    },
    { x: 4, y: 2 },
    "RAL9016",
  );
  const source = project.airTerminals.at(-1)!;
  const sourcePosition = { ...source.position };
  project = terminal(project, guidedTerminalPoint(), { x: 5, y: 2 }, "RAL9005", 1000);
  const target = project.airTerminals.at(-1)!;
  const targetPosition = { ...target.position };
  expect(target.color).toBe("RAL9005");

  const copied = copyTerminalConfiguration(project, source.id, target.id);
  const result = copied.airTerminals.find((item) => item.id === target.id)!;
  expect(result.family).toBe("EBIA");
  expect(result.productId).toBe("ecoclima-ebia-500x200");
  expect(result.color).toBe("RAL9016");
  expect(result.position).toEqual(targetPosition);
  expect(result.systemId).toBe(target.systemId);
  expect(
    copied.airTerminals.find((item) => item.id === source.id)!.position,
  ).toEqual(sourcePosition);
  expect(projectSchema.safeParse(copied).success).toBe(true);
});

it("configura un punto bocchetta ancora da configurare con la configurazione copiata", () => {
  let project = fixture();
  project = terminal(
    project,
    {
      familyCode: "EBIA",
      variantId: "ecoclima-ebia-500x200",
      operatingPointIndex: 0,
    },
    { x: 4, y: 2 },
    "RAL9016",
  );
  const source = project.airTerminals.at(-1)!;
  project = placeDuctedDraft(
    project,
    project.hvacSystems[0].installationId!,
    project.rooms[0].id,
    { x: 3, y: 2 },
    "terminal",
  );
  const draft = project.ductedDrafts!.at(-1)!;

  const copied = copyTerminalConfiguration(project, source.id, draft.id);
  const result = copied.airTerminals.at(-1)!;
  expect(result.family).toBe("EBIA");
  expect(result.productId).toBe("ecoclima-ebia-500x200");
  expect(copied.ductedDrafts).toHaveLength(0);
  expect(projectSchema.safeParse(copied).success).toBe(true);
});

it("rifiuta destinazioni di tipo diverso o lo stesso punto", () => {
  let project = fixture();
  project = terminal(
    project,
    {
      familyCode: "EBIA",
      variantId: "ecoclima-ebia-500x200",
      operatingPointIndex: 0,
    },
    { x: 4, y: 2 },
    "RAL9016",
  );
  const source = project.airTerminals.at(-1)!;
  expect(() => copyTerminalConfiguration(project, source.id, source.id)).toThrow(
    /altra bocchetta/,
  );
});
