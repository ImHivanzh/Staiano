import { createElement } from "react";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { decodeProject } from "@/services/project/format";
import { pdfQaFixture } from "../../../scripts/verification/pdf-fixture";
import { PlenumProperties } from "./PlenumProperties";

it("apre la bocchetta agganciata al plenum e offre di eliminarlo", () => {
  const project = decodeProject(
    readFileSync("tmp/celentano-live.hvacproj", "utf8"),
  );
  const plenum = project.plenums.find((item) =>
    project.airTerminals.some((terminal) => terminal.id === item.attachmentId),
  )!;
  expect(plenum).toBeDefined();
  const html = renderToStaticMarkup(
    createElement(PlenumProperties, { project, id: plenum.id }),
  );
  expect(html).toContain("Apri la bocchetta");
  expect(html).toContain("Elimina plenum");
});

it("offre la bocchetta diretta anche quando è ancora sul flessibile", () => {
  const project = pdfQaFixture();
  const plenum = project.plenums.find(
    (item) => item.use === "supply" && item.systemId,
  )!;
  const system = project.hvacSystems.find(
    (item) => item.id === plenum.systemId,
  )!;
  plenum.attachmentId = system.indoorUnits[0].id;
  const terminal = project.airTerminals.find(
    (item) =>
      item.systemId === plenum.systemId &&
      item.use === "supply" &&
      item.roomId === plenum.roomId,
  )!;
  terminal.plenumId = plenum.id;
  const html = renderToStaticMarkup(
    createElement(PlenumProperties, { project, id: plenum.id }),
  );
  expect(html).toContain("Bocchetta diretta");
  expect(html).toContain(`value="${terminal.id}"`);
});
