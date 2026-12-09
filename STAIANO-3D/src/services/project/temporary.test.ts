import { expect, it } from "vitest";
import { createProject } from "@/domain/project";
import { projectHeader, type ProjectHeader } from "./repository";
import { deleteTemporaryProjects } from "./temporary";

it("cancella i temporanei tranne quello aperto e non tocca gli altri", async () => {
  const keep = { ...createProject("Fisso") };
  const open = { ...createProject("Aperto"), temporary: true };
  const old = { ...createProject("Vecchio"), temporary: true };
  let store = [keep, open, old];
  const repository = {
    listHeaders: async (): Promise<ProjectHeader[]> =>
      store.map(projectHeader),
    delete: async (id: string) => {
      store = store.filter((p) => p.id !== id);
    },
  };
  await deleteTemporaryProjects(repository, open.id);
  expect(store.map((p) => p.name)).toEqual(["Fisso", "Aperto"]);
  await deleteTemporaryProjects(repository);
  expect(store.map((p) => p.name)).toEqual(["Fisso"]);
});

it("la copia di un temporaneo (Salva con nome, Duplica) è permanente", async () => {
  const { duplicateProject } = await import("@/domain/project");
  const open = { ...createProject("Aperto"), temporary: true };
  const copy = duplicateProject(open, "Conservato");
  expect(copy.temporary).toBeUndefined();
  let store = [open, copy];
  await deleteTemporaryProjects(
    {
      listHeaders: async (): Promise<ProjectHeader[]> =>
        store.map(projectHeader),
      delete: async (id: string) => {
        store = store.filter((p) => p.id !== id);
      },
    },
    copy.id,
  );
  expect(store.map((p) => p.name)).toEqual(["Conservato"]);
});
