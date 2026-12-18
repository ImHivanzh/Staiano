"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useProjectStore } from "@/stores/project-store";
import {
  outdoorSnapshot,
  type SyncEdit,
} from "@/services/sketchup-sync/outdoor";

import { ductSnapshot, type DuctWaypointEdit, type DuctColorEdit } from "@/services/sketchup-sync/ducts";
import { wallSnapshot, type WallEndpointEdit } from "@/services/sketchup-sync/walls";

import { applyBridgeEdits } from "./applySketchupEdits";

type BridgeState = {
  projectId: string | null;
  edits: SyncEdit[];
  ductEdits: DuctWaypointEdit[];
  ductColors: DuctColorEdit[];
  wallEdits: WallEndpointEdit[];
  error: string | null;
};

/** Polling is opt-in and remains attached to the open configurator. */
export function useSketchupSync() {
  const [status, setStatus] = useState("Disconnesso");
  const [connected, setConnected] = useState(false);
  const generation = useRef(0);
  const stop = useCallback((message = "Disconnesso") => {
    generation.current++;
    setConnected(false);
    setStatus(message);
  }, []);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );

  const connect = useCallback(() => {
    setStatus(`Imposta in SketchUp la stessa origine: ${location.origin}`);
    const token = window.prompt(
      `Codice mostrato in SketchUp (Estensioni → Auris 3D Utilities → Staiano Live Sync: avvia); in SketchUp imposta come origine: ${location.origin}`,
    );
    if (!token) return;
    if (!/^[a-f0-9]{48}$/.test(token)) {
      setStatus(`Codice non valido. Origine da impostare in SketchUp: ${location.origin}`);
      return;
    }
    const initial = useProjectStore.getState();
    if (!initial.project || initial.readOnly) {
      setStatus("Apri un progetto modificabile.");
      return;
    }
    const projectId = initial.project.id;
    const run = ++generation.current;
    setConnected(true);
    setStatus("Connessione a SketchUp…");
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-Staiano-Client": crypto.randomUUID(),
    };
    const loop = async () => {
      try {
        let store = useProjectStore.getState();
        if (!store.project || store.project.id !== projectId || store.readOnly)
          throw Error(
            "Progetto cambiato o in sola lettura: collegamento interrotto.",
          );
        const response = await fetch("http://127.0.0.1:28484/sync", {
          headers,
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok)
          throw Error(`Collegamento SketchUp rifiutato: controlla il codice e che in SketchUp l'origine sia ${location.origin}.`);
        const bridge: BridgeState = await response.json();
        if (run !== generation.current) return;
        if (bridge.projectId && bridge.projectId !== projectId)
          throw Error("SketchUp è collegato a un altro progetto.");
        if (bridge.error) throw Error(`SketchUp: ${bridge.error}`);
        if (!Array.isArray(bridge.edits) || !Array.isArray(bridge.ductEdits) || !Array.isArray(bridge.ductColors))
          throw Error("Risposta SketchUp non valida.");
        applyBridgeEdits(projectId, bridge.edits, bridge.ductEdits, bridge.ductColors, Array.isArray(bridge.wallEdits) ? bridge.wallEdits : []);
        store = useProjectStore.getState();
        if (!store.project || store.project.id !== projectId || store.readOnly)
          throw Error("Progetto cambiato o in sola lettura.");
        const body = JSON.stringify({
            projectId,
            units: outdoorSnapshot(store.project),
            ducts: ductSnapshot(store.project),
            walls: wallSnapshot(store.project),
            scenarios: store.project.scenarios.map(({ id, label }) => ({
              id,
              label,
            })),
            activeScenarioId: store.project.activeScenarioId,
          });
        if (new TextEncoder().encode(body).length > 1_000_000)
          throw Error("Impianto troppo grande per il Live Sync sperimentale (limite 1 MB). Ridurre i componenti o usare l'export SketchUp.");
        const sent = await fetch("http://127.0.0.1:28484/sync", {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(5000),
        });
        if (!sent.ok) throw Error(`Invio a SketchUp non riuscito: controlla che in SketchUp l'origine sia ${location.origin}.`);
        if (run !== generation.current) return;
        setStatus("Connesso · componenti e canali schematici; posa secondo vincoli");
        setTimeout(() => {
          if (run === generation.current) void loop();
        }, 1500);
      } catch (error) {
        if (run === generation.current)
          stop(
            error instanceof TypeError
              ? `Bridge SketchUp non raggiungibile: controlla che sia avviato e che l'origine impostata in SketchUp sia ${location.origin}.`
              : error instanceof Error
                ? error.message
                : "Collegamento interrotto.",
          );
      }
    };
    void loop();
  }, [stop]);
  return { connect, stop, connected, status };
}
