import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";
import { createProject } from "@/domain/project";
import { useProjectStore } from "@/stores/project-store";
import * as session from "./session";

it("keeps named-user local archives separate and preserves the original admin repository", async () => {
  const admin = createProject("Progetto admin precedente");
  session.configureProjectSession("admin");
  await session.repository.save(admin);
  await session.repository.setActiveId(admin.id);
  session.configureProjectSession("samuele");
  expect(await session.repository.get(admin.id)).toBeNull();
  const samuele = createProject("Progetto Samuele");
  await session.repository.save(samuele);
  session.configureProjectSession("gionathan");
  expect(await session.repository.get(samuele.id)).toBeNull();
  session.configureProjectSession("samuele");
  expect((await session.repository.get(samuele.id))?.name).toBe(samuele.name);
  session.configureProjectSession("admin");
  expect(await session.repository.lastActiveId()).toBe(admin.id);
  expect((await session.repository.get(admin.id))?.name).toBe(admin.name);
});

it("il logout salva le modifiche e conserva gli archivi locali", async () => {
  const admin = createProject("Progetto admin");
  session.configureProjectSession("admin");
  await session.repository.save(admin);
  const samuele = createProject("Progetto Samuele");
  session.configureProjectSession("samuele");
  await session.repository.save(samuele);
  useProjectStore.getState().load(samuele);
  useProjectStore
    .getState()
    .commit((project) => ({ ...project, name: "Modificato" }));
  await session.prepareLogout();
  session.configureProjectSession("samuele");
  expect((await session.repository.getStored(samuele.id))?.name).toBe(
    "Modificato",
  );
  session.configureProjectSession("admin");
  expect((await session.repository.getStored(admin.id))?.name).toBe(admin.name);
});

it("non completa il logout se il salvataggio fallisce", async () => {
  session.configureProjectSession(`failure-${crypto.randomUUID()}`);
  const project = createProject("Bozza");
  await session.repository.save(project);
  useProjectStore.getState().load(project);
  useProjectStore
    .getState()
    .commit((current) => ({ ...current, name: "Non salvato" }));
  const save = vi
    .spyOn(session.repository, "save")
    .mockRejectedValueOnce(new Error("Disco pieno"));
  await expect(session.prepareLogout()).rejects.toThrow("Disco pieno");
  expect(useProjectStore.getState().dirty).toBe(true);
  expect((await session.repository.getStored(project.id))?.name).toBe("Bozza");
  save.mockRestore();
  await session.prepareLogout();
});
