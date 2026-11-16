"use client";
import { useCallback, useEffect, useState } from "react";

/** Build inclusa in questo bundle: identica a quella del server solo se la pagina è aggiornata. */
const CLIENT_BUILD = process.env.NEXT_PUBLIC_STAIANO_BUILD ?? "development";

/** Con build di sviluppo (client o server) il confronto non ha senso. */
export function updateAvailable(client: string, server: string | null) {
  return (
    server !== null &&
    client !== "development" &&
    server !== "development" &&
    client !== server
  );
}

/** Scarta service worker e cache del browser, poi ricarica con un URL nuovo. */
async function forceReload() {
  try {
    const workers = await navigator.serviceWorker?.getRegistrations();
    await Promise.all((workers ?? []).map((worker) => worker.unregister()));
    const names = await window.caches?.keys();
    await Promise.all((names ?? []).map((name) => window.caches.delete(name)));
  } catch {
    // Cache non accessibili: il ricaricamento con URL nuovo basta comunque.
  }
  const url = new URL(window.location.href);
  url.searchParams.set("aggiorna", Date.now().toString(36));
  window.location.replace(url.toString());
}

export function UpdateControl() {
  const [server, setServer] = useState<string | null>(null);
  const check = useCallback(async () => {
    try {
      const response = await fetch("/api/version", { cache: "no-store" });
      if (response.ok)
        setServer(((await response.json()) as { buildId: string }).buildId);
    } catch {
      // Server non raggiungibile: si riprova al prossimo controllo.
    }
  }, []);
  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    window.addEventListener("focus", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [check]);
  const stale = updateAvailable(CLIENT_BUILD, server);
  const short = (id: string) => (id === "development" ? id : id.slice(0, 8));
  return (
    <div className="aggiornamento-versione" role="group" aria-label="Versione">
      <small
        title={`Questa pagina: ${CLIENT_BUILD}\nServer: ${server ?? "non raggiungibile"}`}
        aria-live="polite"
      >
        {stale
          ? `Nuova versione disponibile (${short(server!)}), in uso ${short(CLIENT_BUILD)}`
          : `Versione ${short(CLIENT_BUILD)}${server === null ? "" : " · aggiornata"}`}
      </small>
      <button
        className={stale ? "bottone" : "bottone tenue piccolo"}
        type="button"
        title="Svuota la cache del browser e ricarica la pagina. Salva il progetto prima."
        onClick={() => {
          if (
            window.confirm(
              "La pagina si ricarica con l’ultima versione: salva prima le modifiche. Continuare?",
            )
          )
            void forceReload();
        }}
      >
        {stale ? "Aggiorna ora" : "Forza aggiornamento"}
      </button>
    </div>
  );
}
