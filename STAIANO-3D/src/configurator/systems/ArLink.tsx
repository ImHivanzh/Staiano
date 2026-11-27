"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import styles from "./ArLink.module.css";

type Room = { id: string; name: string; x: number; z: number };
type Link = {
  urls: string[];
  expiresAt: number;
  qr: string;
  vr?: string;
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

/** Link AR per iPad/telefono: valido 30 minuti, solo rete locale, QR sul PC. */
export function ArLink({
  label,
  variants,
  request,
  title = "Realtà aumentata su iPad/telefono",
}: {
  label?: string;
  variants?: { label: string; url: string }[];
  /** Crea il link in altro modo (es. casa intera esportata dal browser). */
  request?: () => Promise<Created>;
  title?: string;
}) {
  const [link, setLink] = useState<Link | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [guided, setGuided] = useState("");
  const [guideBusy, setGuideBusy] = useState(false);
  const [guideError, setGuideError] = useState("");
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
    try {
      let body: Created;
      if (request) body = await request();
      else {
        const response = await fetch("/api/ar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: [{ label, variants }] }),
        });
        body = await response.json();
        if (!response.ok)
          throw new Error((body as { message?: string }).message);
      }
      setLink({
        urls: body.urls,
        expiresAt: body.expiresAt,
        vr: body.vr,
        token: body.token,
        rooms: body.rooms,
        qr: await QRCode.toDataURL(body.urls[0], { margin: 1, width: 240 }),
      });
      setNow(Date.now());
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
  const seconds = link
    ? Math.max(0, Math.round((link.expiresAt - now) / 1000))
    : 0;

  return (
    <div className={styles.ar}>
      <button
        type="button"
        className="bottone"
        disabled={busy}
        onClick={create}
      >
        {busy ? "Preparazione AR…" : link ? "Nuovo link AR" : title}
      </button>
      {error && <p role="alert">{error}</p>}
      {link &&
        (seconds ? (
          <div role="status">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={link.qr}
              alt="QR code del link AR"
              width={240}
              height={240}
            />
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
            {link.urls.length > 1 && (
              <p className="nota">
                Se non si apre, prova: {link.urls.slice(1).join(" · ")}
              </p>
            )}
            {link.vr && (
              <>
                <a
                  className="bottone tenue"
                  href={link.vr}
                  target="_blank"
                  rel="noreferrer"
                >
                  Apri in VR (Meta Quest)
                </a>
                <input readOnly aria-label="Link VR" value={link.vr} />
                <p className="nota">
                  Su Meta Quest 3S: apri questo indirizzo nel browser del visore
                  e premi «Entra in VR». Serve lo stesso indirizzo HTTPS o di
                  rete usato dal computer.
                </p>
                {!!link.rooms?.length && link.token && (
                  <div className={styles.guide}>
                    <h3>Guida VR</h3>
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
              </>
            )}
          </div>
        ) : (
          <p role="status">Link scaduto: creane uno nuovo.</p>
        ))}
    </div>
  );
}
