/** Conserva la stanza inviata finché il link è attivo; altrimenti scegline una disponibile. */
export function arRoomSelection(
  current: string,
  rooms: readonly { id: string }[],
  hasActiveLink: boolean,
) {
  return rooms.some((room) => room.id === current) || hasActiveLink
    ? current
    : (rooms[0]?.id ?? "");
}
