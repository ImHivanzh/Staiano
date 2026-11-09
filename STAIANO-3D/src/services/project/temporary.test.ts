import { expect, it } from "vitest";
import { createProject } from "@/domain/project";
import { deleteTemporaryProjects } from "./temporary";

it("cancella i temporanei tranne quello aperto e non tocca gli altri", async () => {
  const keep = { ...createProject("Fisso") };
  const open = { ...createProject("Aperto"), temporary: true };
  const old = { ...createProject("Vecchio"), temporary: true };
  let store = [keep, open, old];
  const repository = {
    list: async () => store,
    delete: async (id: string) => {
      store = store.filter((p) => p.id !== id);
    },
  };
  await deleteTemporaryProjects(repository, open.id);
  expect(store.map((p) => p.name)).toEqual(["Fisso", "Aperto"]);
  await deleteTemporaryProjects(repository);
  expect(store.map((p) => p.name)).toEqual(["Fisso"]);
});
