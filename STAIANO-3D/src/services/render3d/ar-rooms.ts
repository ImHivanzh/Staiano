/** Stanza in coordinate del modello esportato: metri, origine al centro, scala k. */
export type HouseRoomTarget = {
  id: string;
  name: string;
  x: number;
  z: number;
};

/**
 * Centri stanza per la guida VR. L'export usa `x` del piano come x e `y` del
 * piano come z (ArchitectureMeshes: position={[p.x, 0, p.y]}), poi centra e
 * scala il gruppo come in Export.
 */
export function houseRoomTargets(
  project: {
    rooms: readonly {
      id: string;
      name: string;
      centroid: { x: number; y: number };
    }[];
  },
  box: { min: { x: number; z: number }; max: { x: number; z: number } },
  k: number,
): HouseRoomTarget[] {
  const centerX = (box.min.x + box.max.x) / 2;
  const centerZ = (box.min.z + box.max.z) / 2;
  return project.rooms.map((room) => ({
    id: room.id,
    name: room.name,
    x: Number(((room.centroid.x - centerX) * k).toFixed(3)),
    z: Number(((room.centroid.y - centerZ) * k).toFixed(3)),
  }));
}
