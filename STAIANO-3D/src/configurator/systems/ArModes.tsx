"use client";

import { useState } from "react";
import { Cube, VectorThree } from "@phosphor-icons/react";
import type { Project } from "@/schemas/project";
import { ArLink } from "./ArLink";
import styles from "./ArModes.module.css";

export function ArModes({
  project,
  selectedRoomId,
}: {
  project: Project;
  selectedRoomId?: string;
}) {
  const rooms = project.rooms.filter(
    (room) => room.wallIds.length && room.polygon.length >= 3,
  );
  const [mode, setMode] = useState<"house" | "room">("house");
  // Derivata a ogni render: il componente resta montato e la stanza scelta in
  // planimetria cambia mentre il dialogo è chiuso.
  const roomId = rooms.some((room) => room.id === selectedRoomId)
    ? selectedRoomId!
    : (rooms[0]?.id ?? "");

  return (
    <div className={styles.layout}>
      <p className={styles.intro}>
        Scegli come mostrare il progetto sul telefono o sul tablet.
      </p>
      <div className={styles.modes} role="group" aria-label="Modalità AR">
        <button
          type="button"
          className={styles.mode}
          aria-pressed={mode === "house"}
          onClick={() => setMode("house")}
        >
          <span className={styles.modeIcon} aria-hidden="true">
            <Cube size={24} />
          </span>
          <strong>Plastico della casa</strong>
          <span>Il progetto in miniatura, da esplorare su un tavolo.</span>
        </button>
        <button
          type="button"
          className={styles.mode}
          aria-pressed={mode === "room"}
          onClick={() => setMode("room")}
        >
          <span className={styles.modeIcon} aria-hidden="true">
            <VectorThree size={24} />
          </span>
          <strong>Stanza in scala 1:1</strong>
          <span>Una stanza a grandezza reale, da collocare sul pavimento.</span>
        </button>
      </div>
      <section hidden={mode !== "house"} className={styles.content}>
        <h3>Plastico della casa</h3>
        <p>
          Inquadra una superficie piana e posiziona il modello. Puoi ingrandirlo
          per vedere meglio i dettagli.
        </p>
        <ArLink
          title="Crea QR per il plastico"
          request={async () =>
            (await import("@/services/render3d/ar-house")).shareHouseAr(project)
          }
        />
      </section>
      <section hidden={mode !== "room"} className={styles.content}>
        <h3>Stanza in scala 1:1</h3>
        <ol className={styles.steps}>
          <li>
            Apri il QR sul telefono e inquadra lentamente il pavimento ben
            illuminato.
          </li>
          <li>
            Posiziona il modello vicino a un angolo della stanza reale e usa i
            gesti disponibili sul dispositivo per spostarlo e ruotarlo.
          </li>
          <li>
            Confronta pareti e angoli; se non coincidono, riposiziona il
            modello. Verifica le misure sul posto.
          </li>
        </ol>
        <ArLink
          title="Crea QR per la stanza 1:1"
          disabled={!rooms.length}
          hint={
            !rooms.length ? "Disegna prima una stanza con i muri." : undefined
          }
          initialRoom={roomId}
          rooms={rooms.map(({ id, name }) => ({ id, name }))}
          switchRoom={async (id, token) =>
            (await import("@/services/render3d/ar-house"))
              .updateRoomAr(project, id, token)
              .then((result) => result.label)
          }
          request={async (selectedRoom) => {
            if (!rooms.some((room) => room.id === selectedRoom))
              throw new Error("Seleziona una stanza.");
            return (await import("@/services/render3d/ar-house")).shareRoomAr(
              project,
              selectedRoom,
            );
          }}
        />
      </section>
    </div>
  );
}
