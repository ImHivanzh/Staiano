import "fake-indexeddb/auto";
import { afterEach, expect, it, vi } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { SharedProjectRepository, sharedRequest } from "./shared-repository";
import {
  acquireLease,
  requireLease,
  type SharedRecord,
} from "@/server/project-sharing";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it("una lettura dell'archivio condiviso scade invece di restare appesa", async () => {
  vi.useFakeTimers();
  const requests: { url: string; options?: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url: string, options?: RequestInit) =>
        new Promise<Response>(() => {
          requests.push({ url, options });
        }),
    ),
  );
  const pending = sharedRequest();
  const failure = expect(pending).rejects.toThrow(
    "Archivio condiviso non disponibile",
  );
  await vi.advanceTimersByTimeAsync(8_000);
  await failure;
  // La richiesta viene davvero annullata, non solo abbandonata.
  expect(requests[0]?.options?.signal?.aborted).toBe(true);
});
it("un salvataggio lento non viene annullato dal timeout delle letture", async () => {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => new Promise<Response>(() => {})),
  );
  let settled = false;
  void sharedRequest("", {
    action: "save",
    id: "p1",
    token: "t",
    revision: 1,
    project: {},
  }).finally(() => {
    settled = true;
  });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(settled).toBe(false);
});
it("distinguishes an unavailable shared list from an empty one and keeps local projects usable", async () => {
  const { project } = server();
  const repository = new SharedProjectRepository(
    `sharing-list-${crypto.randomUUID()}`,
  );
  const local = createProject("Local");
  await repository.save(local);
  await repository.get(project.id);
  expect((await repository.list()).map((item) => item.id)).toContain(
    project.id,
  );
  expect(repository.listError).toBeNull();
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  expect((await repository.list()).map((item) => item.id)).toEqual([local.id]);
  expect(repository.listError).toContain("Archivio condiviso non disponibile");
  expect((await repository.get(local.id))?.id).toBe(local.id);
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ projects: [], users: [] })),
  );
  expect((await repository.list()).map((item) => item.id)).toEqual([local.id]);
  expect(repository.listError).toBeNull();
});
it("listHeaders fonde locali (DB header) e condivisi (sommari) e offline tiene i locali", async () => {
  const { project } = server();
  const repository = new SharedProjectRepository(
    `sharing-header-${crypto.randomUUID()}`,
  );
  const local = createProject("Locale");
  await repository.save(local);
  const online = await repository.listHeaders();
  expect(online.map((h) => h.id)).toContain(project.id);
  expect(online.map((h) => h.id)).toContain(local.id);
  expect(repository.listError).toBeNull();
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  const offline = await repository.listHeaders();
  expect(offline.map((h) => h.id)).toEqual([local.id]);
  expect(offline[0]).toMatchObject({ name: "Locale", code: local.code });
  expect(repository.listError).toContain("Archivio condiviso non disponibile");
});
function server() {
  const project = createProject("Shared");
  const item: SharedRecord = {
    project,
    owner: "admin",
    members: ["mario"],
    revision: 1,
    previous: null,
    lease: null,
    audit: [],
  };
  const fetch = vi.fn(async (url: string, options?: RequestInit) => {
    const body = options?.body ? JSON.parse(String(options.body)) : null;
    try {
      if (!body && !url.includes("?id="))
        return Response.json({ projects: [item.project], users: [] });
      if (!body) return Response.json(item);
      if (body.action === "acquire") acquireLease(item, "admin", body.token);
      if (body.action === "save") {
        requireLease(item, "admin", body.token, body.revision);
        item.project = body.project;
        item.revision++;
      }
      if (body.action === "release" && item.lease?.token === body.token)
        item.lease = null;
      return Response.json(item);
    } catch (failure) {
      return Response.json(
        { message: (failure as Error).message },
        { status: 423 },
      );
    }
  });
  vi.stubGlobal("fetch", fetch);
  return { project, item, fetch };
}
it("apre i progetti condivisi elencati e li duplica senza acquisire il lease", async () => {
  const { project, item } = server();
  const repository = new SharedProjectRepository(
    `sharing-open-${crypto.randomUUID()}`,
  );
  expect((await repository.listHeaders()).map((header) => header.id)).toContain(
    project.id,
  );
  expect((await repository.getCopySource(project.id))?.id).toBe(project.id);
  expect(item.lease).toBeNull();
  expect((await repository.openStored(project.id))?.id).toBe(project.id);
  expect(item.lease?.token).toBe(repository.token);
});
it("apre il progetto locale senza ricalcolare i valori salvati", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  const repository = new SharedProjectRepository(
    `stored-local-${crypto.randomUUID()}`,
  );
  const base = createProject("Casa");
  const project = addRectangle(base, base.floors[0].id, {
    width: 5,
    length: 4,
    height: 2.7,
    name: "Camera",
  });
  project.rooms[0].designLoadW = 0;
  project.rooms[0].netAreaM2 = 0;
  await repository.save(project, { asIs: true });
  const opened = await repository.openStored(project.id);
  expect(opened?.rooms[0].designLoadW).toBe(0);
  expect(opened?.rooms[0].netAreaM2).toBe(0);
});
it("second tab is read only, cannot save, and can acquire after release", async () => {
  const { project, item } = server();
  const first = new SharedProjectRepository(
    `sharing-first-${crypto.randomUUID()}`,
  );
  const second = new SharedProjectRepository(
    `sharing-second-${crypto.randomUUID()}`,
  );
  await first.get(project.id);
  await second.get(project.id);
  expect(second.isReadOnly(project.id)).toBe(true);
  await expect(second.save({ ...project, name: "Illegal" })).rejects.toThrow();
  await first.save({ ...project, name: "Updated" });
  expect(item.revision).toBe(2);
  await first.action(project.id, "release");
  expect((await second.get(project.id))?.name).toBe("Updated");
  expect(second.isReadOnly(project.id)).toBe(false);
  await second.save({ ...item.project, name: "Second" });
  expect(item.revision).toBe(3);
});
it("shared projects fail closed offline without falling back to a local save", async () => {
  const { project } = server();
  const repository = new SharedProjectRepository(
    `sharing-offline-${crypto.randomUUID()}`,
  );
  await repository.get(project.id);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  await expect(repository.get(project.id)).rejects.toThrow("offline");
  await expect(repository.save(project)).rejects.toThrow("offline");
  expect(repository.isReadOnly(project.id)).toBe(true);
});
it("refreshing the audit never advances the expected revision of unsaved local edits", async () => {
  const { project, item } = server();
  const repository = new SharedProjectRepository(
    `sharing-revision-${crypto.randomUUID()}`,
  );
  await repository.get(project.id);
  item.revision = 2;
  await repository.refresh(project.id);
  expect(repository.details(project.id)?.revision).toBe(1);
  await expect(repository.save(project)).rejects.toThrow("Versione cambiata");
});
it("refresh con revisione cambiata adotta progetto e previous del server, ma non avanza la revisione attesa", async () => {
  const { project, item } = server();
  const repository = new SharedProjectRepository(
    `sharing-refresh-${crypto.randomUUID()}`,
  );
  await repository.get(project.id);
  // A parità di revisione: comportamento attuale (progetto locale tenuto).
  item.previous = { ...project, name: "Prima" };
  await repository.refresh(project.id);
  expect(repository.details(project.id)?.project.name).toBe("Shared");
  expect(repository.details(project.id)?.previous?.name).toBe("Prima");
  // Revisione avanzata sul server con nuovo progetto e nuovo previous.
  item.project = { ...item.project, name: "Salvato da un altro" };
  item.previous = { ...project, name: "Appena sostituito" };
  item.revision = 2;
  await repository.refresh(project.id);
  expect(repository.details(project.id)?.project.name).toBe(
    "Salvato da un altro",
  );
  expect(repository.details(project.id)?.previous?.name).toBe(
    "Appena sostituito",
  );
  // La revisione attesa resta quella locale: il save fallisce chiuso.
  expect(repository.details(project.id)?.revision).toBe(1);
  await expect(repository.save(project)).rejects.toThrow("Versione cambiata");
});

it("resume riprende la modifica dopo un errore temporaneo solo se la revisione non è cambiata", async () => {
  const { project, item } = server();
  const repository = new SharedProjectRepository(
    `sharing-resume-${crypto.randomUUID()}`,
  );
  await repository.get(project.id);
  const online = vi.mocked(fetch);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  await expect(repository.save(project)).rejects.toThrow("offline");
  expect(repository.isReadOnly(project.id)).toBe(true);
  vi.stubGlobal("fetch", online);
  expect(await repository.resume(project.id)).toBe(true);
  expect(repository.isReadOnly(project.id)).toBe(false);
  await repository.save({ ...project, name: "Dopo la ripresa" });
  expect(item.revision).toBe(2);
});
it("resume non riprende se un altro ha salvato nel frattempo", async () => {
  const { project, item } = server();
  const repository = new SharedProjectRepository(
    `sharing-resume-stale-${crypto.randomUUID()}`,
  );
  await repository.get(project.id);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  await expect(repository.save(project)).rejects.toThrow("offline");
  const online = server();
  online.item.revision = 5;
  expect(await repository.resume(project.id)).toBe(false);
  expect(repository.isReadOnly(project.id)).toBe(true);
  expect(item.revision).toBe(1);
});
