import type { Project } from "@/schemas/project";

/**
 * Fabbisogno termico del punto (non della singola unità): il carico della
 * stanza viene ripartito sui punti di mandata o di ripresa. Il carico della
 * stanza è volume × coefficiente, quindi il valore segue la dimensione della
 * stanza e non è un valore fisso.
 */
export function terminalPointLoadW(
  project: Pick<Project, "rooms">,
  terminal: Pick<
    Project["airTerminals"][number],
    "roomId" | "use"
  >,
): number | null {
  const room = project.rooms.find((item) => item.id === terminal.roomId);
  if (!room) return null;
  const points =
    terminal.use === "supply" ? room.supplyPoints : room.returnPoints;
  return points > 0 ? room.designLoadW / points : null;
}

/** Quota del punto sulla singola unità quando più unità coprono lo stesso punto. */
export function terminalUnitLoadW(
  project: Pick<Project, "rooms" | "airTerminals">,
  terminal: Project["airTerminals"][number],
): number | null {
  const point = terminalPointLoadW(project, terminal);
  if (point === null) return null;
  const siblings = project.airTerminals.filter(
    (item) =>
      item.roomId === terminal.roomId &&
      item.use === terminal.use &&
      item.pointIndex === terminal.pointIndex &&
      item.systemId === terminal.systemId,
  ).length;
  return point / Math.max(1, siblings);
}
