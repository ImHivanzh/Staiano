"use client";
import { useCallback, useEffect, useState } from "react";
import { ArrowsClockwise } from "@phosphor-icons/react";

/** Build inclusa in questo bundle: identica a quella del server solo se la pagina è aggiornata. */
const CLIENT_BUILD = process.env.NEXT_PUBLIC_STAIANO_BUILD ?? "development";
const APP_VERSION = process.env.NEXT_PUBLIC_STAIANO_VERSION ?? "0.1.0";
const BUILD_DATE = process.env.NEXT_PUBLIC_STAIANO_BUILD_DATE ?? "";

/** Etichetta numerica in testata (es. v0.1.0 · 12/12/2026): mai l'hash di build, che resta nel title. */
export function versionLabel(version: string, buildDate: string) {
  return `v${version.replace(/^v/, "")}${buildDate ? ` · ${buildDate}` : ""}`;
}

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

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Chiede al server di controllare subito gli aggiornamenti e aspetta (max 3 min) che cambi build. */
async function updateServerNow(before: string | null) {
  await fetch("/api/version", { method: "POST" }).catch(() => {});
  for (let i = 0; i < 60; i++) {
    await sleep(3000);
    try {
      const response = await fetch("/api/version", { cache: "no-store" });
      const { buildId } = (await response.json()) as { buildId: string };
      if (before !== null && buildId !== before) return;
    } catch {
      // Il server si riavvia durante l'aggiornamento: si riprova.
    }
  }
}

export function UpdateControl() {
  const [server, setServer] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
  const label = versionLabel(APP_VERSION, BUILD_DATE);
  return (
    <div className="aggiornamento-versione" role="group" aria-label="Versione">
      <small
        data-stale={stale ? "true" : undefined}
        title={`Questa pagina: ${CLIENT_BUILD}\nServer: ${server ?? "non raggiungibile"}`}
        aria-live="polite"
      >
        {stale
          ? `Nuova versione disponibile, in uso ${label}`
          : label}
      </small>
      <button
        className={stale ? "bottone piccolo" : "bottone tenue piccolo aggiorna-icona"}
        type="button"
        disabled={busy}
        aria-label={stale ? "Aggiorna ora" : "Forza aggiornamento"}
        title="Controlla subito se il server ha una versione nuova, la installa e ricarica la pagina. Salva il progetto prima."
        onClick={() => {
          if (
            !window.confirm(
              "Controllo aggiornamenti e ricarica della pagina: salva prima le modifiche. Continuare?",
            )
          )
            return;
          setBusy(true);
          // Se la pagina è già vecchia basta ricaricare; altrimenti prima si aggiorna il server.
          void (stale ? Promise.resolve() : updateServerNow(server)).then(
            forceReload,
          );
        }}
      >
        <ArrowsClockwise size={15} aria-hidden="true" />
        {stale ? (busy ? "Aggiornamento…" : "Aggiorna ora") : null}
      </button>
    </div>
  );
}
