import { expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { createProject } from "./project";
import {
  addComment,
  normalizeCommentAnchors,
  removeComment,
  setCommentResolved,
  setScenarioApproval,
} from "./comments";
import { parseProject } from "@/services/project/parse";
import { projectSchema } from "@/schemas/project";

const NOW = "2026-12-09T10:00:00.000Z";

function fixture(): Project {
  const base = createProject("Revisione");
  const room = {
    id: "room-1",
    floorId: base.floors[0].id,
    name: "Sala",
    polygon: [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 3 },
      { x: 0, y: 3 },
    ],
    wallIds: [] as string[],
    geometryStatus: "closed" as const,
    netAreaM2: 12,
    perimeterM: 14,
    centroid: { x: 2, y: 1.5 },
    heightM: 2.7,
    ceilingHeightM: null,
    volumeM3: 32.4,
    designLoadW: 1200,
    systemType: "none" as const,
    supplyPoints: 1,
    returnPoints: 1,
    usage: "",
  };
  return {
    ...base,
    rooms: [room],
    installations: [
      { id: "inst-1", name: "Radiatori", type: "radiator" as const, roomIds: ["room-1"] },
    ],
    scenarios: [{ id: "scen-a", label: "Scenario A" }],
  };
}

it("aggiunge commenti ancorati a progetto, stanza e impianto", () => {
  let project = fixture();
  project = addComment(
    project,
    { author: " Anna ", text: " Sul progetto ", anchorKind: "project" },
    NOW,
  );
  project = addComment(
    project,
    { author: "Bruno", text: "In sala", anchorKind: "room", anchorId: "room-1" },
    NOW,
  );
  project = addComment(
    project,
    {
      author: "Anna",
      text: "Sui radiatori",
      anchorKind: "installation",
      anchorId: "inst-1",
    },
    NOW,
  );
  expect(project.comments).toHaveLength(3);
  expect(project.comments[0]).toMatchObject({
    author: "Anna",
    text: "Sul progetto",
    createdAt: NOW,
    resolved: false,
    anchorKind: "project",
    anchorId: null,
  });
  expect(project.comments[1].anchorId).toBe("room-1");
  expect(project.comments[2].anchorId).toBe("inst-1");
  expect(projectSchema.safeParse(project).success).toBe(true);
});

it("rifiuta testo vuoto, troppo lungo e ancore inesistenti", () => {
  const project = fixture();
  expect(() =>
    addComment(project, { author: "Anna", text: "  ", anchorKind: "project" }),
  ).toThrow();
  expect(() =>
    addComment(project, {
      author: "Anna",
      text: "x".repeat(2001),
      anchorKind: "project",
    }),
  ).toThrow();
  expect(() =>
    addComment(project, {
      author: "Anna",
      text: "ok",
      anchorKind: "room",
      anchorId: "non-esiste",
    }),
  ).toThrow();
  expect(() =>
    addComment(project, {
      author: "Anna",
      text: "ok",
      anchorKind: "project",
      anchorId: "room-1",
    }),
  ).toThrow();
});

it("risolve, riapre ed elimina un commento", () => {
  let project = fixture();
  project = addComment(
    project,
    { author: "Anna", text: "Nota", anchorKind: "project" },
    NOW,
  );
  const id = project.comments[0].id;
  project = setCommentResolved(project, id, true);
  expect(project.comments[0].resolved).toBe(true);
  project = setCommentResolved(project, id, false);
  expect(project.comments[0].resolved).toBe(false);
  project = removeComment(project, id);
  expect(project.comments).toEqual([]);
  expect(() => setCommentResolved(project, id, true)).toThrow();
  expect(() => removeComment(project, id)).toThrow();
});

it("removeComment con attore: solo autore o admin eliminano", () => {
  let project = fixture();
  project = addComment(
    project,
    { author: "Anna", text: "Nota", anchorKind: "project" },
    NOW,
  );
  const id = project.comments[0].id;
  expect(() =>
    removeComment(project, id, { author: "Bruno", role: "viewer" }),
  ).toThrow();
  expect(project.comments).toHaveLength(1);
  expect(
    removeComment(project, id, { author: "Anna" }).comments,
  ).toEqual([]);
  expect(
    removeComment(project, id, { username: "Anna" }).comments,
  ).toEqual([]);
  expect(
    removeComment(project, id, { author: "Bruno", role: "admin" }).comments,
  ).toEqual([]);
  expect(
    removeComment(project, id, { author: "Bruno", isAdmin: true }).comments,
  ).toEqual([]);
  // Senza attore resta il comportamento storico (la UI filtra già il comando).
  expect(removeComment(project, id).comments).toEqual([]);
});

it("scrive l'approvazione dello scenario con autore, data e nota", () => {
  let project = fixture();
  project = setScenarioApproval(project, "scen-a", "approved", "Anna", "Ok", NOW);
  expect(project.scenarios[0].approval).toEqual({
    status: "approved",
    by: "Anna",
    at: NOW,
    note: "Ok",
  });
  project = setScenarioApproval(project, "scen-a", "draft", "Bruno", undefined, NOW);
  expect(project.scenarios[0].approval).toEqual({
    status: "draft",
    by: "Bruno",
    at: NOW,
  });
  expect(() =>
    setScenarioApproval(project, "non-esiste", "approved", "Anna"),
  ).toThrow();
});

it("un'ancora orfana non blocca il caricamento e normalize la riporta al progetto", () => {
  const project = {
    ...fixture(),
    comments: [
      {
        id: "c-orfano",
        author: "Anna",
        text: "Nota su stanza tolta",
        createdAt: NOW,
        resolved: false,
        anchorKind: "room" as const,
        anchorId: "room-rimossa",
      },
    ],
  };
  expect(projectSchema.safeParse(project).success).toBe(true);
  const normalized = normalizeCommentAnchors(project);
  expect(normalized.comments[0]).toMatchObject({
    anchorKind: "project",
    anchorId: null,
  });
});

it("parseProject normalizza le ancore orfane al caricamento", () => {
  const raw = JSON.parse(
    JSON.stringify({
      ...fixture(),
      comments: [
        {
          id: "c-orfano",
          author: "Anna",
          text: "Nota su stanza tolta",
          createdAt: NOW,
          resolved: false,
          anchorKind: "room",
          anchorId: "room-rimossa",
        },
        {
          id: "c-orfano-2",
          author: "Anna",
          text: "Nota su impianto tolto",
          createdAt: NOW,
          resolved: false,
          anchorKind: "installation",
          anchorId: "inst-rimosso",
        },
      ],
    }),
  ) as Record<string, unknown>;
  const parsed = parseProject(raw);
  expect(parsed.comments[0]).toMatchObject({
    anchorKind: "project",
    anchorId: null,
  });
  expect(parsed.comments[1]).toMatchObject({
    anchorKind: "project",
    anchorId: null,
  });
  // Idempotente: un secondo parse non cambia nulla.
  expect(parseProject(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
});

it("un progetto v13 senza comments carica con comments [] e scenari senza approval", () => {
  const raw = JSON.parse(JSON.stringify(fixture())) as Record<string, unknown>;
  delete raw.comments;
  delete (raw.scenarios as Record<string, unknown>[])[0]!.approval;
  const parsed = parseProject(raw);
  expect(parsed.comments).toEqual([]);
  expect(parsed.scenarios[0]).not.toHaveProperty("approval");
});
