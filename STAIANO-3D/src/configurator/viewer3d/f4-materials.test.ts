import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  PATH_INTERIOR_INTENSITY,
  PHOTO_INTERIOR_INTENSITY,
} from "./InteriorLights";
import { RAL9016 } from "./use-surface-materials";
import { linearTerminalFinish } from "./ecoclima-linear-finish";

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
  expect(read("ecoclima-linear-finish.ts")).toContain("? RAL9016");
  // Default Ecoclima non toccati dalla unificazione.
  expect(read("EcoclimaTerminalBody.tsx")).toContain(
    'natural ? "#b5bdbf" : "#f4f4f0"',
  );
  expect(read("ecoclima-linear-finish.ts")).toContain(
    'color.toLowerCase() === "#ffffff"',
  );
});

it("EDLS a scomparsa: finitura comportamentale (profilo, gate Gypsum, deflettore)", () => {
  const at = (family: "edls" | "edfl", color: string, whiteModel = false) =>
    linearTerminalFinish({ family, color, whiteModel });
  // Default EDLS RAL9016 di piazzamento: profilo scuro a scomparsa, deflettore
  // non schiarito, flangia Gypsum in tinta intonaco.
  expect(at("edls", "RAL9016")).toMatchObject({
    profileColor: "#171819",
    edlsDark: true,
    deflectorWhite: false,
    gypsumPlaster: true,
  });
  // Colore esplicito esadecimale vince sul look a scomparsa.
  expect(at("edls", "#123456")).toMatchObject({
    profileColor: "#123456",
    edlsDark: false,
  });
  // RAL9005 esplicito: scuro per entrambe le famiglie.
  expect(at("edls", "RAL9005").profileColor).toBe("#171819");
  expect(at("edfl", "RAL9005").profileColor).toBe("#171819");
  // EDFL invariata: niente ricolorazione Gypsum, bianco da RAL9016.
  expect(at("edfl", "RAL9016")).toMatchObject({
    profileColor: RAL9016,
    edlsDark: false,
    deflectorWhite: true,
    gypsumPlaster: false,
  });
  // EDFL senza colore: metallo naturale.
  expect(at("edfl", "")).toMatchObject({
    profileColor: "#aeb7b9",
    natural: true,
    gypsumPlaster: false,
  });
  // EDLS senza colore: scura a scomparsa.
  expect(at("edls", "")).toMatchObject({
    profileColor: "#171819",
    edlsDark: true,
    natural: false,
  });
  // Scheda rev.03-2025: la finitura segue il profileCode della variante.
  // EDLSB* bianco RAL9016 (telaio e deflettori), EDLS* nero RAL9005.
  const atProfile = (color: string, profileCode: string) =>
    linearTerminalFinish({ family: "edls", color, whiteModel: false, profileCode });
  expect(atProfile("RAL9016", "EDLSB20-FA")).toMatchObject({
    profileColor: RAL9016,
    edlsDark: false,
    deflectorWhite: true,
    deflectorColor: RAL9016,
  });
  expect(atProfile("RAL9005", "EDLS20-FA")).toMatchObject({
    profileColor: "#171819",
    edlsDark: true,
    deflectorColor: "#171819",
  });
  // Esadecimale esplicito vince anche sul profilo bianco.
  expect(atProfile("#123456", "EDLSB20-FA").profileColor).toBe("#123456");
  // RAL9005 esplicito vince sul bianco da profileCode EDLSB.
  expect(atProfile("RAL9005", "EDLSB20-FA")).toMatchObject({
    profileColor: "#171819",
    edlsDark: true,
    deflectorWhite: false,
    deflectorColor: "#171819",
  });
});
