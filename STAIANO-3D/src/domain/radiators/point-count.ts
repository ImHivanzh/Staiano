// Punti radiatore nella stanza: salvati + draft "radiator" ancora aperti.
// Filtro per sola stanza di proposito (non per installationId): ogni punto salvato
// crea la sua installazione e il fabbisogno si divide sui punti della stanza.
// Il punto corrente è già contato se è uno dei salvati o uno dei draft;
// +1 solo per un punto non ancora presente in nessuno dei due elenchi.
export function radiatorPointCount(
  project: {
    radiators: readonly { id: string; roomId: string }[];
    equipmentDrafts?: readonly {
      id: string;
      roomId: string;
      type: string;
    }[];
  },
  roomId: string,
  existingDeviceId?: string,
  existingDraftId?: string,
): number {
  const saved = project.radiators.filter((item) => item.roomId === roomId);
  const drafts = (project.equipmentDrafts ?? []).filter(
    (item) => item.roomId === roomId && item.type === "radiator",
  );
  const currentCounted =
    saved.some((item) => item.id === existingDeviceId) ||
    drafts.some((item) => item.id === existingDraftId);
  return saved.length + drafts.length + (currentCounted ? 0 : 1);
}
