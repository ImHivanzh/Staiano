"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { VirtualReality } from "@phosphor-icons/react";
import { arRoomSelection } from "./ar-room-selection";
import styles from "./ArLink.module.css";

type Room = { id: string; name: string; x: number; z: number };
type Link = {
  urls: string[];
  expiresAt: number;
  /** Ora di registrazione/aggiornamento del modello, per il banner snapshot. */
  generatedAt?: number;
  qr: string;
  /** null = endpoint VR presente ma origine inutilizzabile; assente = niente VR. */
  vr?: string | null;
  vrQr?: string;
  token?: string;
  rooms?: Room[];
  sizeBytes?: number;
};
type Created = {
  urls: string[];
  expiresAt: number;
  createdAt?: number;
  vr?: string | null;
  token?: string;
  rooms?: Room[];
  sizeBytes?: number;
};
type SwitchRoom = (
  roomId: string,
  token: string,
) => Promise<
  string | { label: string; sizeBytes?: number; generatedAt?: number }
>;

/** Errori di rete in italiano chiaro, mai il messaggio tecnico del browser. */
function errorMessage(reason: unknown, fallback: string) {
  if (reason instanceof TypeError)
    return "Server non raggiungibile: verifica che Staiano sia in esecuzione e che la rete sia attiva.";
  return reason instanceof Error && reason.message ? reason.message : fallback;
}

function formatSize(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

function formatClock(ts: number) {
  const date = new Date(ts);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** Link AR per iPad/telefono: valido 30 minuti, solo rete locale, QR sul PC. */
export function ArLink({
  label,
  variants,
  request,
  title = "Realtà aumentata su iPad/telefono",
  disabled = false,
  hint,
  rooms,
  initialRoom = "",
  switchRoom,
  refreshModel,
}: {
  label?: string;
  variants?: { label: string; url: string }[];
  /** Crea il link in altro modo (es. casa intera esportata dal browser). */
  request?: (roomId: string) => Promise<Created>;
  title?: string;
  disabled?: boolean;
  /** Suggerimento al passaggio del puntatore, quando il pulsante è spento. */
  hint?: string;
  /** Stanze mostrabili sullo stesso link, senza rigenerare il QR. */
  rooms?: { id: string; name: string }[];
  /** Stanza già mostrata alla creazione del link. */
  initialRoom?: string;
  /** Esporta la stanza e la manda al link aperto; restituisce l'etichetta. */
  switchRoom?: SwitchRoom;
  /** Rigenera il modello sul link aperto (stesso QR): casa o stessa stanza. */
  refreshModel?: (
    token: string,
    roomId: string,
  ) => Promise<{ generatedAt?: number } | unknown>;
}) {
  const [link, setLink] = useState<Link | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [guided, setGuided] = useState("");
  const [guideBusy, setGuideBusy] = useState(false);
  const [guideError, setGuideError] = useState("");
  const [currentRoom, setCurrentRoom] = useState(initialRoom);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const [currentVariant, setCurrentVariant] = useState(0);
  const [variantBusy, setVariantBusy] = useState(false);
  const [variantError, setVariantError] = useState("");
  const [terminated, setTerminated] = useState(false);
  const [lastSeenAt, setLastSeenAt] = useState<number | null>(null);
  const [extendBusy, setExtendBusy] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [linkActionError, setLinkActionError] = useState("");
  const [copyMsg, setCopyMsg] = useState("");
  const [guideVersion, setGuideVersion] = useState<number | null>(null);
  const [guideAckState, setGuideAckState] = useState<
    "idle" | "pending" | "confirmed" | "unconfirmed"
  >("idle");
  const activeRoomLink = !!link?.token && now < link.expiresAt;
  // Senza link attivo la stanza mostrata segue la selezione in planimetria;
  // con un link aperto resta quella già esportata.
  useEffect(() => {
    if (!activeRoomLink) setCurrentRoom(initialRoom);
  }, [initialRoom, activeRoomLink]);
  const roomAvailable = rooms?.some((room) => room.id === currentRoom) ?? false;
  // Un link ancora attivo continua a mostrare l'ultima stanza esportata, anche
  // se questa è stata rimossa dal progetto. Senza link scegli una stanza valida.
  const selectedRoom = arRoomSelection(
    currentRoom,
    rooms ?? [],
    activeRoomLink,
  );
  useEffect(() => {
    if (!link) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [link]);
  // Presenza del dispositivo: aggiornata ogni ~5s mentre il link è attivo.
  const linkToken = link?.token;
  useEffect(() => {
    if (!linkToken || terminated) return;
    let alive = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    const poll = async () => {
      try {
        const response = await fetch(`/api/ar/${linkToken}/presence`);
        if (!alive) return;
        if (response.status === 404) {
          if (timer) clearInterval(timer);
          return;
        }
        if (!response.ok) return;
        const body = (await response.json()) as { lastSeenAt?: unknown };
        if (alive)
          setLastSeenAt(
            typeof body.lastSeenAt === "number" ? body.lastSeenAt : null,
          );
      } catch {
        // Rete assente: riprova al giro successivo.
      }
    };
    void poll();
    timer = setInterval(() => void poll(), 5000);
    return () => {
      alive = false;
      if (timer) clearInterval(timer);
    };
  }, [linkToken, terminated]);
  // Conferma guida dal visore: poll presence ogni ~2s fino a conferma o ~15s.
  // La presence è pura: a differenza di `info` non sposta `lastSeenAt`, così
  // questo poll non finge la presenza del visore dopo ogni guida.
  useEffect(() => {
    if (!linkToken || guideVersion == null || terminated) return;
    const version = guideVersion;
    let alive = true;
    let confirmedTimer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    const poll = async () => {
      try {
        const response = await fetch(`/api/ar/${linkToken}/presence`);
        if (!response.ok) return false;
        const body = (await response.json()) as { ackedGuideVersion?: unknown };
        return (
          typeof body.ackedGuideVersion === "number" &&
          body.ackedGuideVersion >= version
        );
      } catch {
        return false;
      }
    };
    const timer = setInterval(async () => {
      if (!alive) return;
      if (await poll()) {
        if (!alive) return;
        clearInterval(timer);
        setGuideAckState("confirmed");
        confirmedTimer = setTimeout(() => setGuideAckState("idle"), 4000);
        return;
      }
      if (Date.now() - startedAt >= 15000) {
        clearInterval(timer);
        setGuideAckState("unconfirmed");
      }
    }, 2000);
    return () => {
      alive = false;
      clearInterval(timer);
      if (confirmedTimer) clearTimeout(confirmedTimer);
    };
  }, [linkToken, guideVersion, terminated]);

  async function create() {
    setBusy(true);
    setError("");
    setGuided("");
    setGuideError("");
    setSwitchError("");
    setRefreshError("");
    setVariantError("");
    setTerminated(false);
    setLastSeenAt(null);
    setLinkActionError("");
    setCopyMsg("");
    setCopied(false);
    setGuideVersion(null);
    setGuideAckState("idle");
    try {
      let body: Created;
      if (request) body = await request(selectedRoom);
      else {
        const response = await fetch("/api/ar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: [{ label, variants }] }),
        });
        if (response.status === 401) window.location.assign("/accedi");
        body = await response.json();
        if (!response.ok)
          throw new Error((body as { message?: string }).message);
      }
      const [qr, vrQr] = await Promise.all([
        QRCode.toDataURL(body.urls[0], { margin: 1, width: 240 }),
        body.vr
          ? QRCode.toDataURL(body.vr, { margin: 1, width: 240 })
          : Promise.resolve(undefined),
      ]);
      setLink({
        urls: body.urls,
        expiresAt: body.expiresAt,
        generatedAt: body.createdAt ?? Date.now(),
        vr: body.vr,
        vrQr,
        token: body.token,
        rooms: body.rooms,
        qr,
        sizeBytes: body.sizeBytes,
      });
      setCurrentRoom(selectedRoom);
      setNow(Date.now());
      setCurrentVariant(0);
    } catch (reason) {
      setLink(null);
      setError(errorMessage(reason, "Link AR non creato."));
    } finally {
      setBusy(false);
    }
  }

  /** Manda il visore in una stanza: lo legge chi è collegato al link VR. */
  async function guideTo(roomId: string) {
    if (!link?.token) return;
    setGuideBusy(true);
    setGuideError("");
    try {
      const response = await fetch("/api/vr/guide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: link.token, roomId }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        message?: string;
        version?: unknown;
      };
      if (!response.ok) throw new Error(body.message ?? "Comando non inviato.");
      setGuided(roomId);
      if (typeof body.version === "number") {
        setGuideVersion(body.version);
        setGuideAckState("pending");
      }
    } catch (reason) {
      setGuideError(errorMessage(reason, "Comando non inviato."));
    } finally {
      setGuideBusy(false);
    }
  }
  /** Cambia la stanza sul link aperto: il QR del telefono resta lo stesso.
   *  Con un link attivo rigenera anche la stanza già mostrata (stesso QR):
   *  il telefono ricarica il modello aggiornato al poll successivo. */
  async function showRoom(roomId: string) {
    if (!link?.token || Date.now() >= link.expiresAt || !switchRoom) {
      setCurrentRoom(roomId);
      return;
    }
    setSwitchBusy(true);
    setSwitchError("");
    try {
      const outcome = await switchRoom(roomId, link.token);
      setCurrentRoom(roomId);
      const meta =
        outcome && typeof outcome === "object" ? outcome : undefined;
      setLink((previous) =>
        previous
          ? {
              ...previous,
              generatedAt: meta?.generatedAt ?? Date.now(),
              ...(typeof meta?.sizeBytes === "number"
                ? { sizeBytes: meta.sizeBytes }
                : {}),
            }
          : previous,
      );
    } catch (reason) {
      setSwitchError(errorMessage(reason, "Stanza non aggiornata."));
    } finally {
      setSwitchBusy(false);
    }
  }
  /** Rigenera il modello corrente sul link aperto, senza nuovo QR. */
  async function refreshNow() {
    if (!link?.token || !refreshModel) return;
    setRefreshBusy(true);
    setRefreshError("");
    try {
      const outcome = await refreshModel(
        link.token,
        currentRoom || selectedRoom,
      );
      const meta =
        outcome && typeof outcome === "object"
          ? (outcome as { generatedAt?: unknown; sizeBytes?: unknown })
          : undefined;
      const generatedAt =
        typeof meta?.generatedAt === "number" ? meta.generatedAt : Date.now();
      setLink((previous) =>
        previous
          ? {
              ...previous,
              generatedAt,
              ...(typeof meta?.sizeBytes === "number"
                ? { sizeBytes: meta.sizeBytes }
                : {}),
            }
          : previous,
      );
    } catch (reason) {
      setRefreshError(errorMessage(reason, "Modello non aggiornato."));
    } finally {
      setRefreshBusy(false);
    }
  }
  /** Cambia la variante mostrata sul telefono: il QR resta lo stesso. */
  async function showVariant(index: number) {
    if (!link?.token || index === currentVariant) return;
    setVariantBusy(true);
    setVariantError("");
    try {
      const response = await fetch("/api/ar/variant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: link.token, variant: index }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        message?: string;
      };
      if (!response.ok)
        throw new Error(body.message ?? "Variante non aggiornata.");
      setCurrentVariant(index);
    } catch (reason) {
      setVariantError(errorMessage(reason, "Variante non aggiornata."));
    } finally {
      setVariantBusy(false);
    }
  }
  /** Proroga il link aperto di 30 minuti: token e QR restano gli stessi. */
  async function extendLink() {
    if (!link?.token) return;
    setExtendBusy(true);
    setLinkActionError("");
    try {
      const response = await fetch(`/api/ar/${link.token}/extend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (response.status === 401) window.location.assign("/accedi");
      const body = (await response.json().catch(() => ({}))) as {
        message?: string;
        expiresAt?: unknown;
      };
      if (!response.ok) throw new Error(body.message ?? "Link non prorogato.");
      if (typeof body.expiresAt === "number") {
        const expiresAt = body.expiresAt;
        setLink((previous) =>
          previous ? { ...previous, expiresAt } : previous,
        );
      }
    } catch (reason) {
      setLinkActionError(errorMessage(reason, "Link non prorogato."));
    } finally {
      setExtendBusy(false);
    }
  }
  /** Termina il link aperto: countdown e polling si fermano qui, sul telefono
   *  lo scaduto arriva al poll successivo. */
  async function revokeLink() {
    if (!link?.token) return;
    setRevokeBusy(true);
    setLinkActionError("");
    try {
      const response = await fetch(`/api/ar/${link.token}/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (response.status === 401) window.location.assign("/accedi");
      if (!response.ok && response.status !== 404) {
        const body = (await response.json().catch(() => ({}))) as {
          message?: string;
        };
        throw new Error(body.message ?? "Link non terminato.");
      }
      setTerminated(true);
      setLink(null);
      setLastSeenAt(null);
      setGuideVersion(null);
      setGuideAckState("idle");
    } catch (reason) {
      setLinkActionError(errorMessage(reason, "Link non terminato."));
    } finally {
      setRevokeBusy(false);
    }
  }
  const seconds = link
    ? Math.max(0, Math.round((link.expiresAt - now) / 1000))
    : 0;

  return (
    <div className={styles.ar}>
      {rooms && switchRoom && (
        <div className={styles.guide}>
          <label htmlFor="ar-room">Stanza da mostrare</label>
          <select
            id="ar-room"
            value={selectedRoom}
            onChange={(event) => void showRoom(event.target.value)}
            disabled={!rooms.length || switchBusy || busy}
          >
            {!rooms.length && (
              <option value="">Nessuna stanza disponibile</option>
            )}
            {activeRoomLink && currentRoom && !roomAvailable && (
              <option value={currentRoom}>
                Stanza rimossa dal progetto · ancora sul link
              </option>
            )}
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name || "Stanza"}
              </option>
            ))}
          </select>
          {switchBusy && <p role="status">Esportazione in corso…</p>}
          {link && seconds > 0 && (
            <p className="nota">Cambia stanza senza rigenerare il QR.</p>
          )}
          {switchError && <p role="alert">{switchError}</p>}
        </div>
      )}
      <button
        type="button"
        className="bottone"
        disabled={busy || disabled}
        title={
          link
            ? "Crea un link nuovo: il QR attuale non seguirà più i cambi di stanza."
            : hint
        }
        onClick={create}
      >
        {busy ? "Preparazione AR…" : link ? "Rigenera QR (link nuovo)" : title}
      </button>
      {error && <p role="alert">{error}</p>}
      {terminated && !link && <p role="status">Link terminato</p>}
      {link &&
        (seconds ? (
          <div>
            <div className={styles.qrPanel}>
              <div className={styles.qrBox}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={link.qr}
                  alt="QR code del link AR"
                  width={240}
                  height={240}
                  className={styles.qr}
                />
                <p className={styles.qrCaption}>1 · Telefono o tablet</p>
              </div>
              <div className={styles.qrMain}>
                <input
                  readOnly
                  aria-label="Link AR"
                  value={link.urls[0]}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <button
                  type="button"
                  className="bottone tenue"
                  onClick={() => {
                    // Su origine HTTP LAN `navigator.clipboard` è assente:
                    // esito esplicito di copia manuale, nessuna eccezione.
                    const clipboard = navigator.clipboard;
                    if (!clipboard?.writeText) {
                      setCopied(false);
                      setCopyMsg(
                        "Copia manuale: seleziona il link qui sopra",
                      );
                      return;
                    }
                    void clipboard
                      .writeText(link.urls[0])
                      .then(() => {
                        setCopied(true);
                        setCopyMsg("Copiato");
                      })
                      .catch(() => {
                        setCopied(false);
                        setCopyMsg(
                          "Copia non riuscita: seleziona il link e copialo a mano.",
                        );
                      });
                  }}
                >
                  {copied ? "Copiato" : "Copia link"}
                </button>
                <span aria-live="polite" className={styles.copyStatus}>
                  {copyMsg}
                </span>
                <p className="nota" aria-live="off">
                  Valido ancora {Math.floor(seconds / 60)}:
                  {String(seconds % 60).padStart(2, "0")} · funziona solo sulla
                  stessa rete Wi-Fi, senza accedere. Inquadra il QR con iPad o
                  telefono.
                </p>
                {typeof link.sizeBytes === "number" && (
                  <p className="nota">Modello: {formatSize(link.sizeBytes)}</p>
                )}
                {typeof link.generatedAt === "number" && (
                  <p className="nota">
                    Modello generato alle{" "}
                    {formatClock(link.generatedAt).slice(0, 5)}
                  </p>
                )}
                <p className="nota" aria-live="off">
                  {lastSeenAt
                    ? `Ultima attività del dispositivo: ${formatClock(lastSeenAt)}`
                    : "Ultima attività del dispositivo: in attesa del dispositivo…"}
                </p>
                <div className={styles.linkActions}>
                  {refreshModel && (
                    <button
                      type="button"
                      className="bottone tenue"
                      disabled={refreshBusy || busy}
                      onClick={() => void refreshNow()}
                    >
                      {refreshBusy
                        ? "Aggiornamento in corso…"
                        : "Aggiorna modello"}
                    </button>
                  )}
                  <button
                    type="button"
                    className="bottone tenue"
                    disabled={extendBusy}
                    onClick={() => void extendLink()}
                  >
                    Estendi +30 min
                  </button>
                  <button
                    type="button"
                    className="bottone tenue"
                    disabled={revokeBusy}
                    onClick={() => void revokeLink()}
                  >
                    Termina link
                  </button>
                </div>
                {refreshError && <p role="alert">{refreshError}</p>}
                {linkActionError && <p role="alert">{linkActionError}</p>}
              </div>
            </div>
            {!!variants?.length && variants.length > 1 && link.token && (
              <div
                className={styles.guide}
                role="group"
                aria-label="Variante mostrata"
              >
                <h3>Variante mostrata</h3>
                <p className="nota">
                  Cambia finitura dal computer: sul telefono arriva subito, il
                  QR resta lo stesso.
                </p>
                <div className={`${styles.rooms} ${styles.segmented}`}>
                  {variants.map((variant, index) => {
                    const current = currentVariant === index;
                    return (
                      <button
                        key={variant.label}
                        type="button"
                        className={
                          current ? "bottone pieno" : "bottone tenue piccolo"
                        }
                        aria-pressed={current}
                        disabled={variantBusy}
                        onClick={() => void showVariant(index)}
                      >
                        {variant.label}
                      </button>
                    );
                  })}
                </div>
                {variantBusy && (
                  <p role="status">Esportazione in corso…</p>
                )}
                {variantError && <p role="alert">{variantError}</p>}
              </div>
            )}
            {link.urls.length > 1 && (
              <p className="nota">
                Se non si apre, prova: {link.urls.slice(1).join(" · ")}
              </p>
            )}
            {link.vr && (
              <section className={styles.vr}>
                <h3 className={styles.vrTitle}>
                  <VirtualReality size={26} aria-hidden="true" />
                  Meta Quest · VR immersiva
                </h3>
                <p className={styles.vrText}>
                  Il QR sopra apre l&apos;AR su telefono o tablet. Per la VR
                  apri questo indirizzo nel browser del visore e premi «Entra
                  in VR».
                </p>
                <div className={styles.vrRow}>
                  <div className={styles.vrMain}>
                    <a
                      className="bottone pieno grande"
                      href={link.vr}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <VirtualReality size={18} aria-hidden="true" />
                      Apri in VR (Meta Quest)
                    </a>
                    <input readOnly aria-label="Link VR" value={link.vr} />
                  </div>
                  {link.vrQr && (
                    <figure className={styles.vrQrBox}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={link.vrQr}
                        alt="QR code VR"
                        width={240}
                        height={240}
                        className={styles.vrQr}
                      />
                      <figcaption>
                        2 · Meta Quest — inquadrali col telefono per aprire la
                        pagina VR
                      </figcaption>
                    </figure>
                  )}
                </div>
                {!!link.rooms?.length && link.token && (
                  <div className={styles.guide}>
                    <h4>Guida VR</h4>
                    <p className="nota">
                      Porta il cliente in un&apos;altra stanza: il visore la
                      raggiunge subito.
                    </p>
                    <div className={styles.rooms}>
                      {link.rooms.map((room) => {
                        const last = guided === room.id;
                        return (
                          <button
                            key={room.id}
                            type="button"
                            className={
                              last ? "bottone" : "bottone tenue piccolo"
                            }
                            aria-pressed={last}
                            disabled={guideBusy}
                            onClick={() => void guideTo(room.id)}
                          >
                            Porta in {room.name || "stanza"}
                            {last && " · inviata"}
                          </button>
                        );
                      })}
                    </div>
                    {guideError && <p role="alert">{guideError}</p>}
                    {guideAckState === "confirmed" && (
                      <p role="status">Confermato dal visore</p>
                    )}
                    {guideAckState === "unconfirmed" && (
                      <p className="nota">
                        Inviato — nessuna conferma dal visore
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}
            {link.vr === null && (
              <p className="nota">
                QR per Meta Quest non disponibile con questo indirizzo: apri
                Staiano dall&apos;indirizzo HTTPS abituale e ricrea il link.
              </p>
            )}
          </div>
        ) : (
          <p role="status">Link scaduto: creane uno nuovo.</p>
        ))}
    </div>
  );
}
