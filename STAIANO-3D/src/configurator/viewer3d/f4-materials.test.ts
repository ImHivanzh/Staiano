import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  PATH_INTERIOR_INTENSITY,
  PHOTO_INTERIOR_INTENSITY,
} from "./InteriorLights";
import { RAL9016 } from "./use-surface-materials";

const read = (name: string) =>
  readFileSync(`src/configurator/viewer3d/${name}`, "utf8");

it("RAL 9016 traffico bianco è la tinta muri del render", () => {
  expect(RAL9016).toBe("#f1f0ea");
});

it("intensità interni: path dossier diversa dalla F4 interattiva", () => {
  expect(PHOTO_INTERIOR_INTENSITY).toBe(4);
  expect(PATH_INTERIOR_INTENSITY).toBe(10);
  expect(PATH_INTERIOR_INTENSITY).not.toBe(PHOTO_INTERIOR_INTENSITY);
});

it("parete realistic senza mappa di albedo ma con bump, sezione derivata", () => {
  const source = read("ArchitectureMeshes.tsx");
  expect(source).toContain("map={realistic ? undefined : textures.plaster}");
  expect(source).toContain("bumpMap={textures.plasterBump}");
  expect(source).toContain('color={realistic ? RAL9016');
  expect(source).toContain('realistic ? "#e2dfd5"');
  expect(source).toContain('realistic ? "#e2ded3"');
});

it("Ecoclima riusa la costante RAL9016 solo nei rami omonimi", () => {
  for (const name of [
    "EcoclimaGrille.tsx",
    "EcoclimaTerminalBody.tsx",
    "EcoclimaLinearBody.tsx",
  ]) {
    expect(read(name)).toContain(
      'import { RAL9016 } from "./use-surface-materials"',
    );
  }
  expect(read("EcoclimaGrille.tsx")).toContain('color === "RAL9016" ? RAL9016');
  expect(read("EcoclimaTerminalBody.tsx")).toContain(
    ': color === "RAL9016"\n          ? RAL9016',
  );
  expect(read("EcoclimaLinearBody.tsx")).toContain("white ? RAL9016");
  // Default Ecoclima non toccati dalla unificazione.
  expect(read("EcoclimaTerminalBody.tsx")).toContain(
    'natural ? "#b5bdbf" : "#f4f4f0"',
  );
  expect(read("EcoclimaLinearBody.tsx")).toContain(
    'color.toLowerCase() === "#ffffff"',
  );
});
