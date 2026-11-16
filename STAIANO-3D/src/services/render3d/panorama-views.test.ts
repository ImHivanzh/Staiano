import { describe, expect, it } from "vitest";
import type { Project } from "@/schemas/project";
import { addRectangle, createProject } from "@/domain/project";
import { projectPanoramaViews } from "./panorama-views";

function twoFloorProject() {
  let project = createProject("Panoramiche per stanza");
  const ground = project.floors[0];
  project = addRectangle(project, ground.id, {
    width: 4,
    length: 5,
    height: 2.7,
    name: "Ingresso",
    origin: { x: 0, y: 0 },
  });
  const upper = {
    ...ground,
    id: "upper",
    name: "Piano primo",
    elevationM: 2.8,
  };
  project = { ...project, floors: [...project.floors, upper] };
  return addRectangle(project, upper.id, {
    width: 4,
    length: 5,
    height: 2.7,
    name: "Camera",
    origin: { x: 0, y: 0 },
  });
}

describe("render 3D del dossier", () => {
  it("keeps floor panoramas and adds no room view for rooms without equipment", () => {
    const project = twoFloorProject(),
      views = projectPanoramaViews(project, { includeRooms: true });
    expect(views).toHaveLength(2);
    expect(
      views.filter((view) => !view.room).map((view) => view.floorId),
    ).toEqual(project.floors.map((floor) => floor.id));
    expect(views.filter((view) => view.room)).toEqual([]);
  });

  it("skips rooms without any equipment in the room views", () => {
    const project = twoFloorProject(),
      radiator = {
        id: "rad-1",
        floorId: project.rooms[1].floorId,
        roomId: project.rooms[1].id,
      } as unknown as Project["radiators"][number],
      views = projectPanoramaViews(
        { ...project, radiators: [radiator] },
        { includeRooms: true },
      );
    expect(views.filter((view) => view.room).map((view) => view.room!.name)).toEqual([
      "Camera",
    ]);
    expect(views.filter((view) => !view.room)).toHaveLength(2);
  });

  it("keeps the room filter for a single selected-room render", () => {
    const project = twoFloorProject(),
      room = project.rooms[0],
      views = projectPanoramaViews(project, {
        floorId: room.floorId,
        roomId: room.id,
        includeRooms: true,
      });
    expect(views.map((view) => view.room?.id)).toEqual([undefined, room.id]);
  });
});
