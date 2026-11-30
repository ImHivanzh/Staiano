import { expect, it } from "vitest";
import { dossierFixture } from "@/services/pdf/fixture";
import { buildDossier } from "@/services/pdf/dossier";
import {
  easyfattArticleKey,
  type EasyfattMappings,
} from "@/domain/catalogs/easyfatt-mapping";
import { exportIssues } from "./checks";

it("tratta una stanza da richiudere come errore prima di esportare", () => {
  const project = dossierFixture();
  const room = project.rooms[0];
  const issues = exportIssues({
    ...project,
    rooms: project.rooms.map((item) =>
      item.id === room.id ? { ...item, geometryStatus: "unresolved" } : item,
    ),
  });
  expect(
    issues.some(
      (issue) =>
        issue.severity === "error" && issue.message.includes(room.name),
    ),
  ).toBe(true);
});

it("nel preventivo segnala prezzi mancanti e codici non associati", () => {
  const project = dossierFixture();
  const issues = exportIssues(project, { scope: "quote", mappings: {} });
  expect(
    issues.some(
      (issue) =>
        issue.severity === "error" && /prezzo mancante/.test(issue.message),
    ),
  ).toBe(true);
  expect(
    issues.some((issue) => /codice articolo Easyfatt/.test(issue.message)),
  ).toBe(true);
});

it("con tutti i codici associati non resta nessun avviso di codice", () => {
  const project = dossierFixture();
  const dossier = buildDossier(project);
  const mappings: EasyfattMappings = {};
  for (const row of [...dossier.materials, ...dossier.accessories])
    mappings[easyfattArticleKey(row)] = {
      code: `TEST-${Object.keys(mappings).length + 1}`,
      multiplier: 1,
      quantity: "pieces",
    };
  const issues = exportIssues(project, { scope: "quote", mappings });
  expect(
    issues.some((issue) => /codice articolo Easyfatt/.test(issue.message)),
  ).toBe(false);
});

it("segnala una quotazione duplicata prima di esportare", () => {
  const project = dossierFixture();
  const issues = exportIssues(
    {
      ...project,
      quoteLines: [
        { key: "riga", unitPriceCents: 100 },
        { key: "riga", unitPriceCents: 200 },
      ],
    },
    { scope: "quote" },
  );
  expect(
    issues.some((issue) => /Quotazione duplicata/.test(issue.message)),
  ).toBe(true);
});

it("i controlli tecnici non includono le righe commerciali", () => {
  const project = dossierFixture();
  const issues = exportIssues(project, { scope: "technical", mappings: {} });
  expect(
    issues.some((issue) =>
      /codice articolo Easyfatt|prezzo mancante/.test(issue.message),
    ),
  ).toBe(false);
});
