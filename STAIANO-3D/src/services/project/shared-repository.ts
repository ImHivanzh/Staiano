import { CURRENT_SCHEMA_VERSION, type Project } from "@/schemas/project";
import {
  IndexedDbProjectRepository,
  ProjectConflictError,
  projectHeader,
  type ProjectHeader,
} from "./repository";
import { MAX_PROJECT_BYTES, prepareProject } from "./format";
import { assertPayloadSize, PayloadTooLargeError } from "@/utils/payload-size";
export type SharedDetails = {
  project: Project;
  previous?: Project | null;
  revision: number;
  owner: string;
  members: string[];
  audit: { at: string; username: string; action: string; revision: number }[];
  editingBy?: string | null;
};
/** Riepilogo lista (`GET /api/projects` senza `full=1`): niente progetto intero. */
export type SharedProjectSummary = {
  id: string;
  name: string;
  code: string;
  updatedAt: string;
  revision: number;
  owner: string;
  roomCount: number;
  floorCount: number;
  editingBy: string | null;
};
function isSummary(item: unknown): item is SharedProjectSummary {
  return (
    !!item &&
    typeof item === "object" &&
    !("schemaVersion" in (item as Record<string, unknown>))
  );
}
/**
 * Fonde una risposta metadata-only (acquire/renew/release) o completa sui
 * dettagli già noti: il progetto locale non si perde se il server non lo
 * rimanda. Le risposte complete storiche restano accettate.
 */
function mergeSharedDetails(
  existing: SharedDetails | undefined,
  updated: SharedDetails,
): SharedDetails {
  if (!updated?.project) {
    return {
      ...existing,
      revision: updated?.revision ?? existing?.revision,
      owner: updated?.owner ?? existing?.owner,
      members: updated?.members ?? existing?.members,
      audit: updated?.audit ?? existing?.audit,
      editingBy: updated?.editingBy ?? existing?.editingBy,
    } as SharedDetails;
  }
  return {
    ...existing,
    ...updated,
    previous:
      updated.previous !== undefined ? updated.previous : existing?.previous,
  } as SharedDetails;
}
// Le letture dall'archivio condiviso non devono congelare l'app se il servizio
// locale non risponde: scadono e il chiamante ripiega sui progetti locali.
const SHARED_READ_TIMEOUT_MS = 8_000;
// Anche acquisire/rilasciare la modifica è una richiesta breve: se resta appesa
// bloccherebbe l'apertura di un progetto condiviso. I salvataggi no: hanno un
// corpo grande e non vanno annullati a metà.
const SHARED_CONTROL_ACTIONS = new Set(["acquire", "release", "renew"]);
async function fetchSharedRead(url: string, init: RequestInit = {}) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Archivio condiviso non disponibile."));
    }, SHARED_READ_TIMEOUT_MS);
  });
  const work = (async () => {
    const response = await fetch(url, {
      cache: "no-store",
      ...init,
      signal: controller.signal,
    });
    return { response, result: await response.json().catch(() => null) };
  })();
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}
export async function sharedRequest(path = "", body?: object) {
  const url = `/api/projects${path}`;
  const post: RequestInit = body
    ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: assertPayloadSize(
          JSON.stringify(body),
          MAX_PROJECT_BYTES,
          "Il progetto",
        ),
      }
    : {};
  const action = (body as { action?: string } | undefined)?.action;
  const timed =
    !body || (action !== undefined && SHARED_CONTROL_ACTIONS.has(action));
  const read = timed ? await fetchSharedRead(url, post) : null;
  const response =
    read?.response ?? (await fetch(url, { cache: "no-store", ...post }));
  // Una risposta non JSON (errore del proxy, pagina HTML) non deve mostrare un errore di sintassi.
  const result = read ? read.result : await response.json().catch(() => null);
  if (!response.ok || !result) {
    const error =
      response.status === 409 || response.status === 423
        ? new ProjectConflictError()
        : new Error();
    error.message = result?.message ?? "Archivio condiviso non disponibile.";
    throw error;
  }
  if (result.project) result.project = await prepareProject(result.project);
  if (result.previous) result.previous = await prepareProject(result.previous);
  // I riepiloghi lista non sono progetti: niente prepareProject su di essi.
  if (Array.isArray(result.projects))
    result.projects = await Promise.all(
      result.projects.map((item: unknown) =>
        isSummary(item) ? item : prepareProject(item),
      ),
    );
  return result;
}
export class SharedProjectRepository extends IndexedDbProjectRepository {
  listError: string | null = null;
  readonly token = crypto.randomUUID();
  private shared = new Map<string, SharedDetails>();
  private sharedIds = new Set<string>();
  private summariesLoaded = false;
  private readonly probedLocal = new Set<string>();
  private readonlyIds = new Set<string>();
  isShared(id: string) {
    return this.shared.has(id);
  }
  isReadOnly(id: string) {
    return this.readonlyIds.has(id);
  }
  details(id: string) {
    return this.shared.get(id);
  }
  private notify() {
    if (typeof window !== "undefined")
      window.dispatchEvent(new Event("shared-project-access"));
  }
  async refresh(id: string) {
    const details: SharedDetails = await sharedRequest(
      `?id=${encodeURIComponent(id)}`,
    );
    const existing = this.shared.get(id);
    // Revisione cambiata sul server: si adotta anche il progetto (previous è
    // il suo predecessore, tenerlo col progetto locale sarebbe incoerente),
    // ma la revisione attesa resta quella locale — un save con modifiche
    // locali non salvate fallisce chiuso invece di sovrascrivere la versione
    // nuova. A parità di revisione il comportamento resta quello attuale.
    const revisionChanged =
      existing !== undefined && details.revision !== existing.revision;
    this.shared.set(
      id,
      existing
        ? {
            ...existing,
            owner: details.owner,
            members: details.members,
            audit: details.audit,
            ...(revisionChanged && details.project
              ? { project: details.project }
              : {}),
            previous: details.previous,
            editingBy: details.editingBy,
          }
        : details,
    );
    return details;
  }
  async openShared(details: SharedDetails) {
    const id = details.project.id;
    this.shared.set(id, details);
    try {
      // Acquire metadata-only: il dettaglio scaricato da refresh resta valido.
      const acquired = await sharedRequest("", {
        action: "acquire",
        id,
        token: this.token,
      });
      this.shared.set(id, mergeSharedDetails(details, acquired));
      this.readonlyIds.delete(id);
    } catch (error) {
      this.readonlyIds.add(id);
      this.notify();
      if (!(error instanceof ProjectConflictError)) throw error;
    }
    this.notify();
    return this.shared.get(id)!.project;
  }
  async publish(project: Project) {
    const details = await sharedRequest("", {
      action: "publish",
      id: project.id,
      project,
      token: this.token,
    });
    this.shared.set(project.id, details);
    this.readonlyIds.delete(project.id);
    await super.delete(project.id);
    await super.setActiveId(project.id);
    this.notify();
    return details;
  }
  async action(id: string, action: string, username?: string) {
    const details = this.shared.get(id);
    if (!details) throw new Error("Progetto non condiviso.");
    try {
      const updated = await sharedRequest("", {
        action,
        id,
        username,
        token: this.token,
        revision: details.revision,
      });
      if (action !== "release" && action !== "delete") {
        const existing = this.shared.get(id)!;
        // Renew: come prima, non avanzare la revisione attesa di modifiche
        // locali non salvate (audit/members/editingBy sì).
        this.shared.set(
          id,
          action === "renew"
            ? {
                ...existing,
                audit: updated.audit ?? existing.audit,
                members: updated.members ?? existing.members,
                editingBy: updated.editingBy ?? existing.editingBy,
              }
            : mergeSharedDetails(existing, updated),
        );
      }
      return updated;
    } catch (error) {
      if (error instanceof ProjectConflictError) {
        this.readonlyIds.add(id);
        this.notify();
      }
      throw error;
    }
  }
  /**
   * Elenco leggero: locali dal DB header separato, condivisi dai sommari
   * server (`?summaries=1`). `list()` resta per compatibilità di contratto.
   */
  async listHeaders(): Promise<ProjectHeader[]> {
    const local = await super.listHeaders();
    try {
      const { projects } = await sharedRequest("?summaries=1");
      this.listError = null;
      this.summariesLoaded = true;
      const ids = new Set(projects.map((p: { id: string }) => p.id));
      this.sharedIds = new Set(ids as Set<string>);
      const sharedHeaders: ProjectHeader[] = projects.map((item: unknown) =>
        isSummary(item)
          ? {
              id: item.id,
              name: item.name,
              code: item.code,
              updatedAt: item.updatedAt,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              roomCount: item.roomCount,
              floorCount: item.floorCount,
            }
          : projectHeader(item as Project),
      );
      return [
        ...sharedHeaders,
        ...local.filter((h) => !ids.has(h.id)),
      ].toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } catch {
      this.listError =
        "Archivio condiviso non disponibile. Sono visibili solo i progetti locali; quelli condivisi non sono stati cancellati.";
      return local.filter((h) => !this.isShared(h.id));
    }
  }
  async list() {
    const local = await super.list();
    try {
      const { projects } = await sharedRequest("?summaries=1");
      this.listError = null;
      this.summariesLoaded = true;
      const ids = new Set(projects.map((p: { id: string }) => p.id));
      this.sharedIds = new Set(ids as Set<string>);
      // I riepiloghi diventano stub con i campi che l'elenco usa
      // (name/code/updatedAt e lunghezze rooms/floors); il progetto vero
      // si scarica all'apertura con get(). I server storici rispondono
      // ancora con progetti completi: quelli passano invariati.
      const sharedProjects: Project[] = projects.map((item: unknown) =>
        isSummary(item)
          ? ({
              ...item,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              floors: Array.from({ length: item.floorCount }, () => ({})),
              rooms: Array.from({ length: item.roomCount }, () => ({})),
              walls: [],
            } as unknown as Project)
          : (item as Project),
      );
      return [
        ...sharedProjects,
        ...local.filter((p) => !ids.has(p.id)),
      ].toSorted((a: Project, b: Project) =>
        b.updatedAt.localeCompare(a.updatedAt),
      );
    } catch {
      this.listError =
        "Archivio condiviso non disponibile. Sono visibili solo i progetti locali; quelli condivisi non sono stati cancellati.";
      return local.filter((p) => !this.isShared(p.id));
    }
  }
  async get(id: string) {
    return this.openProject(id, false);
  }
  async openStored(id: string) {
    return this.openProject(id, true);
  }
  private async openProject(id: string, preserveStored: boolean) {
    const local = () =>
      preserveStored ? super.getStored(id) : super.get(id);
    // Con l'elenco sommari già caricato (o un 404 già visto per questo id) la
    // sonda sul dettaglio è inutile: per i progetti locali risponde 404 e
    // sporca la console del browser a ogni apertura. Si sonda solo al primo
    // accesso senza elenco, quando serve scoprire se il progetto è condiviso.
    if (
      !this.isShared(id) &&
      !this.sharedIds.has(id) &&
      (this.summariesLoaded || this.probedLocal.has(id))
    )
      return local();
    let details: SharedDetails;
    try {
      // Dettaglio una volta sola: niente download della lista per sapere se
      // il progetto è condiviso (404 sul dettaglio = ripiega sul locale).
      details = await this.refresh(id);
    } catch (error) {
      if (this.isShared(id) || this.sharedIds.has(id)) throw error;
      this.probedLocal.add(id);
      return local();
    }
    return this.openShared(details);
  }
  /** Legge una copia senza acquisire il lease di modifica condiviso. */
  async getCopySource(id: string) {
    if (this.isShared(id) || this.sharedIds.has(id))
      return (await this.refresh(id)).project;
    return super.getStored(id);
  }
  async save(project: Project, options?: { asIs?: boolean }) {
    if (!this.isShared(project.id)) return super.save(project, options);
    const details = this.shared.get(project.id)!;
    if (this.isReadOnly(project.id)) throw new ProjectConflictError();
    try {
      const updated = await sharedRequest("", {
        action: "save",
        id: project.id,
        token: this.token,
        revision: details.revision,
        project,
      });
      const merged = mergeSharedDetails(details, updated);
      this.shared.set(project.id, {
        ...merged,
        previous: details.project,
        project: updated.project ? merged.project : project,
      });
    } catch (error) {
      // Un salvataggio troppo grande non è partito: il progetto resta modificabile.
      // Ogni altro errore blocca in sola lettura (lo stato del lease è incerto); `resume` lo sblocca.
      if (!(error instanceof PayloadTooLargeError)) {
        this.readonlyIds.add(project.id);
        this.notify();
      }
      throw error;
    }
  }
  /**
   * Riprende la modifica dopo un blocco temporaneo, ma solo se nessuno ha salvato nel frattempo:
   * stessa revisione del server e lease riacquisito. Altrimenti resta in sola lettura.
   */
  async resume(id: string) {
    const local = this.shared.get(id);
    if (!local || !this.readonlyIds.has(id)) return false;
    try {
      const acquired: SharedDetails = await sharedRequest("", {
        action: "acquire",
        id,
        token: this.token,
      });
      if (acquired.revision !== local.revision) {
        await sharedRequest("", { action: "release", id, token: this.token });
        return false;
      }
      this.shared.set(id, {
        ...mergeSharedDetails(local, acquired),
        previous: local.previous,
      });
      this.readonlyIds.delete(id);
      this.notify();
      return true;
    } catch (error) {
      if (error instanceof ProjectConflictError) return false;
      throw error;
    }
  }
  async previous(id: string) {
    return this.isShared(id)
      ? ((await this.refresh(id)).previous ?? null)
      : super.previous(id);
  }
  async delete(id: string) {
    if (!this.isShared(id)) {
      if (await super.get(id)) return super.delete(id);
      await this.refresh(id);
      await this.openShared(this.shared.get(id)!);
    }
    await this.action(id, "delete");
    this.shared.delete(id);
    await super.delete(id);
  }
}
