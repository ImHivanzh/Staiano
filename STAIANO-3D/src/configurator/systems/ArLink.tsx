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
  qr: string;
  vr?: string;
  vrQr?: string;
  token?: string;
  rooms?: Room[];
};
type Created = {
  urls: string[];
  expiresAt: number;
  vr?: string;
  token?: string;
  rooms?: Room[];
};
type SwitchRoom = (roomId: string, token: string) => Promise<string>;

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

  async function create() {
    setBusy(true);
    setError("");
    setGuided("");
    setGuideError("");
    setSwitchError("");
    setVariantError("");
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
        vr: body.vr,
        vrQr,
        token: body.token,
        rooms: body.rooms,
        qr,
      });
      setCurrentRoom(selectedRoom);
      setNow(Date.now());
      setCurrentVariant(0);
    } catch (reason) {
      setLink(null);
      setError(
        reason instanceof Error ? reason.message : "Link AR non creato.",
      );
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
      };
      if (!response.ok) throw new Error(body.message ?? "Comando non inviato.");
      setGuided(roomId);
    } catch (reason) {
      setGuideError(
        reason instanceof Error ? reason.message : "Comando non inviato.",
      );
    } finally {
      setGuideBusy(false);
    }
  }
  /** Cambia la stanza sul link aperto: il QR del telefono resta lo stesso. */
  async function showRoom(roomId: string) {
    if (roomId === currentRoom) return;
    if (!link?.token || Date.now() >= link.expiresAt || !switchRoom) {
      setCurrentRoom(roomId);
      return;
    }
    setSwitchBusy(true);
    setSwitchError("");
    try {
      await switchRoom(roomId, link.token);
      setCurrentRoom(roomId);
    } catch (reason) {
      setSwitchError(
        reason instanceof Error ? reason.message : "Stanza non aggiornata.",
      );
    } finally {
      setSwitchBusy(false);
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
      setVariantError(
        reason instanceof Error ? reason.message : "Variante non aggiornata.",
      );
    } finally {
      setVariantBusy(false);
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
      {link &&
        (seconds ? (
          <div role="status">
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
                  onClick={() =>
                    navigator.clipboard
                      ?.writeText(link.urls[0])
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false))
                  }
                >
                  {copied ? "Copiato" : "Copia link"}
                </button>
                <p className="nota">
                  Valido ancora {Math.floor(seconds / 60)}:
                  {String(seconds % 60).padStart(2, "0")} · funziona solo sulla
                  stessa rete Wi-Fi, senza accedere. Inquadra il QR con iPad o
                  telefono.
                </p>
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
                        Scansiona con l&apos;app telefono per aprire la VR sul
                        Meta Quest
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
                  </div>
                )}
              </section>
            )}
          </div>
        ) : (
          <p role="status">Link scaduto: creane uno nuovo.</p>
        ))}
    </div>
  );
}
