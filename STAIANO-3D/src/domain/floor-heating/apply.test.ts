import { describe, expect, it } from "vitest";
import { addRectangle, createProject } from "@/domain/project";
import { projectSchema, CURRENT_SCHEMA_VERSION } from "@/schemas/project";
import type { Project } from "@/schemas/project";
import { parseProject } from "@/services/project/parse";
import {
  removeFloorHeatingSystem,
  upsertFloorHeatingSystem,
} from "./apply";

function fixture(): Project {
  let project = createProject();
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    name: "Soggiorno",
    origin: { x: 0, y: 0 },
  });
  project = addRectangle(project, project.floors[0].id, {
    width: 4,
    length: 4,
    height: 2.7,
    name: "Camera",
    origin: { x: 8, y: 0 },
  });
  return project;
}

describe("sistemi a pavimento radiante", () => {
  it("upsert crea installazione dedicata e riga agganciata", () => {
    const base = fixture();
    const room = base.rooms[0];
    const project = upsertFloorHeatingSystem(base, {
      roomId: room.id,
      options: { supplyTempC: 38, returnTempC: 33 },
    });
    expect(project.installations).toHaveLength(1);
    expect(project.installations[0].type).toBe("floorHeating");
    expect(project.installations[0].roomIds).toEqual([room.id]);
    expect(project.floorHeatingSystems).toHaveLength(1);
    expect(project.floorHeatingSystems[0]).toMatchObject({
      installationId: project.installations[0].id,
      roomId: room.id,
      supplyTempC: 38,
      returnTempC: 33,
    });
    expect(
      project.rooms.find((item) => item.id === room.id)?.systemType,
    ).toBe("floorHeating");
    expect(() => projectSchema.parse(project)).not.toThrow();
    // Round-trip attraverso il parser: riga e impianto restano coerenti.
    expect(parseProject(project).floorHeatingSystems).toEqual(
      project.floorHeatingSystems,
    );
  });

  it("upsert su stanza esistente aggiorna solo i campi forniti, senza duplicare", () => {
    const base = fixture();
    const room = base.rooms[0];
    let project = upsertFloorHeatingSystem(base, {
      roomId: room.id,
      options: { supplyTempC: 38, returnTempC: 33, pipeSpacingMm: 150 },
    });
    project = upsertFloorHeatingSystem(project, {
      roomId: room.id,
      options: { supplyTempC: 36 },
    });
    expect(project.floorHeatingSystems).toHaveLength(1);
    expect(project.installations).toHaveLength(1);
    expect(project.floorHeatingSystems[0]).toMatchObject({
      supplyTempC: 36,
      returnTempC: 33,
      pipeSpacingMm: 150,
    });
    // Chiave assente: il valore salvato resta invariato.
    project = upsertFloorHeatingSystem(project, {
      roomId: room.id,
      options: { maxSurfaceTempC: 27 },
    });
    expect(project.floorHeatingSystems[0]).toMatchObject({
      supplyTempC: 36,
      pipeSpacingMm: 150,
      maxSurfaceTempC: 27,
    });
    // Chiave presente con undefined esplicito: il campo viene rimosso dalla riga.
    project = upsertFloorHeatingSystem(project, {
      roomId: room.id,
      options: { pipeSpacingMm: undefined },
    });
    expect(project.floorHeatingSystems[0].pipeSpacingMm).toBeUndefined();
    expect("pipeSpacingMm" in project.floorHeatingSystems[0]).toBe(false);
    expect(project.floorHeatingSystems[0].supplyTempC).toBe(36);
    expect(() => projectSchema.parse(project)).not.toThrow();
  });

  it("stanza inesistente: errore in italiano", () => {
    const base = fixture();
    expect(() =>
      upsertFloorHeatingSystem(base, { roomId: "inesistente", options: {} }),
    ).toThrow(/Stanza inesistente/);
  });

  it("remove rimuove riga e installazione vuota, systemType torna none", () => {
    const base = fixture();
    const room = base.rooms[0];
    const project = upsertFloorHeatingSystem(base, { roomId: room.id });
    const next = removeFloorHeatingSystem(project, room.id);
    expect(next.floorHeatingSystems).toEqual([]);
    expect(next.installations).toEqual([]);
    expect(next.rooms.find((item) => item.id === room.id)?.systemType).toBe(
      "none",
    );
    expect(() => projectSchema.parse(next)).not.toThrow();
  });

  it("remove su un'altra stanza non tocca la prima; senza riga è no-op", () => {
    const base = fixture();
    const [first, second] = base.rooms;
    let project = upsertFloorHeatingSystem(base, {
      roomId: first.id,
      options: { supplyTempC: 37 },
    });
    project = upsertFloorHeatingSystem(project, { roomId: second.id });
    const next = removeFloorHeatingSystem(project, second.id);
    expect(next.floorHeatingSystems).toHaveLength(1);
    expect(next.floorHeatingSystems[0]).toMatchObject({
      roomId: first.id,
      supplyTempC: 37,
    });
    expect(next.installations).toHaveLength(1);
    expect(next.installations[0].roomIds).toEqual([first.id]);
    // Rimozione senza riga: stesso progetto, nessun errore (come removeWallControl).
    expect(removeFloorHeatingSystem(next, second.id)).toBe(next);
    expect(removeFloorHeatingSystem(next, "inesistente")).toBe(next);
  });

  it("remove parziale: installazione condivisa resta con le altre stanze", () => {
    const base = fixture();
    const [first, second] = base.rooms;
    let project = upsertFloorHeatingSystem(base, { roomId: first.id });
    const installation = project.installations[0];
    project = {
      ...project,
      installations: project.installations.map((item) =>
        item.id === installation.id
          ? { ...item, roomIds: [first.id, second.id] }
          : item,
      ),
      floorHeatingSystems: [
        ...project.floorHeatingSystems,
        {
          id: crypto.randomUUID(),
          installationId: installation.id,
          roomId: second.id,
        },
      ],
    };
    const next = removeFloorHeatingSystem(project, second.id);
    expect(next.floorHeatingSystems.map((row) => row.roomId)).toEqual([
      first.id,
    ]);
    expect(next.installations).toHaveLength(1);
    expect(next.installations[0].roomIds).toEqual([first.id]);
    expect(next.rooms.find((item) => item.id === second.id)?.systemType).toBe(
      "none",
    );
    expect(() => projectSchema.parse(next)).not.toThrow();
  });

  it("migrazione v16→v17: floorHeatingSystems [] e versione corrente", () => {
    const raw = JSON.parse(JSON.stringify(createProject())) as Record<
      string,
      unknown
    >;
    delete raw.floorHeatingSystems;
    raw.schemaVersion = 16;
    const parsed = parseProject(raw);
    expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsed.floorHeatingSystems).toEqual([]);
  });

  it("migrazione da ramo legacy (v14 → CURRENT): floorHeatingSystems [] a v17", () => {
    const raw = JSON.parse(JSON.stringify(createProject())) as Record<
      string,
      unknown
    >;
    delete raw.floorHeatingSystems;
    raw.schemaVersion = 14;
    const parsed = parseProject(raw);
    expect(parsed.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsed.floorHeatingSystems).toEqual([]);
  });
});
