"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createVrScene, type Hud, type VrApi } from "./vr-engine";
import styles from "./VrView.module.css";

const INITIAL: Hud = {
  status: "loading",
  progress: 0,
  inSession: false,
  supported: null,
  mode: "table",
  ratio: "1:12",
  grid: true,
  menuOpen: false,
  groups: [],
  error: "",
  guideOn: true,
  guideActive: false,
  expired: false,
  rooms: [],
  guideRoom: "",
  toast: "",
};

const subscribe = () => () => {};
const browserUrl = () => window.location.href;
const serverUrl = () => "";

/**
 * Esperienza VR della casa: teleport a raggio curvo, rotazione a scatti,
 * menù da polso e modalità tavolo/1:1. Su desktop la stessa scena si esplora
 * con OrbitControls e i pulsanti in basso.
 */
export function VrView({
  token,
  kind,
  label,
}: {
  token: string;
  kind: "house" | "room" | null;
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const api = useRef<VrApi | null>(null);
  const [hud, setHud] = useState<Hud>(INITIAL);
  const url = useSyncExternalStore(subscribe, browserUrl, serverUrl);
  const room = kind === "room";

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    api.current = createVrScene(container, token, setHud, room);
    return () => {
      const engine = api.current;
      api.current = null;
      engine?.dispose();
    };
  }, [token, room]);

  const enter = () => void api.current?.enter();
  const leave = () => void api.current?.leave();
  const snapLeft = () => api.current?.snap(-1);
  const snapRight = () => api.current?.snap(1);
  const toggleMode = () => api.current?.toggleMode();
  const recenter = () => api.current?.recenter();
  const toggleGrid = () => api.current?.toggleGrid();
  const teleportToCenter = () => api.current?.teleportToCenter();
  const toggleGuide = () => api.current?.toggleGuide();
  const guideState = hud.expired
    ? "Link scaduto"
    : !hud.guideOn
      ? "Guida remota in pausa"
      : hud.guideActive
        ? "Guida remota attiva"
        : "Guida remota in attesa";
  const guideLive = !hud.expired && hud.guideOn && hud.guideActive;

  return (
    <main className={styles.vr}>
      <header className={styles.header}>
        <div className={styles.brand}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className={styles.logo}
            src="/logo.svg"
            alt=""
            width={26}
            height={26}
          />
          <span className={styles.brandName}>Aurum</span>
          <span className={styles.brandPage}>Realtà virtuale</span>
        </div>
        <div className={styles.headerMeta}>
          {!room && (
            <p className={styles.status}>
              <span
                className={guideLive ? styles.dotOn : styles.dotOff}
                aria-hidden="true"
              />
              <span className={styles.statusText}>
                {guideState}
                {hud.guideRoom && ` · ${hud.guideRoom}`}
              </span>
            </p>
          )}
          <span className={styles.modeTag}>
            {hud.mode === "real" ? "1:1" : hud.ratio}
          </span>
        </div>
      </header>

      <div className={styles.stage}>
        <div className={styles.stageFrame}>
          <div ref={host} className={styles.canvas} />
        </div>
        <p className={styles.caption}>
          <span>Anteprima 3D</span>
          <span>Trascina per orbitare</span>
        </p>
      </div>

      <aside className={styles.sheet}>
        <h1 className={styles.title}>
          {room
            ? `${label || "Stanza"} in realtà virtuale`
            : "Casa in realtà virtuale"}
        </h1>

        {hud.status === "loading" && (
          <>
            <p className={styles.note}>Caricamento del modello…</p>
            <div className={styles.bar} aria-hidden="true">
              <span style={{ width: `${Math.max(4, hud.progress)}%` }} />
            </div>
          </>
        )}
        {hud.status === "error" && !hud.error && (
          <p role="alert" className={styles.warn}>
            Modello non disponibile: il link potrebbe essere scaduto.
          </p>
        )}
        {hud.status === "ready" && (
          <p className={styles.note}>
            {hud.mode === "table"
              ? `Plastico sul piedistallo · ${hud.ratio}`
              : room
                ? "Stanza a grandezza reale · sei al centro"
                : "Modello a grandezza reale · 1:1"}
          </p>
        )}

        {!room && (
          <p className={styles.guide}>
            <span
              className={guideLive ? styles.dotOn : styles.dotOff}
              aria-hidden="true"
            />
            {guideState}
            {hud.guideRoom && (
              <span className={styles.guideRoom}>· {hud.guideRoom}</span>
            )}
          </p>
        )}

        {hud.expired && (
          <p role="alert" className={styles.expired}>
            Link scaduto: chiedi un nuovo link dal computer.
          </p>
        )}

        {hud.inSession ? (
          <button type="button" className={styles.button} onClick={leave}>
            Esci dalla VR
          </button>
        ) : (
          <button
            type="button"
            className={styles.button}
            disabled={hud.supported !== true}
            onClick={enter}
          >
            {hud.supported === null ? "Controllo del visore…" : "Entra in VR"}
          </button>
        )}

        {hud.inSession && (
          <ul className={styles.hints}>
            <li>Grilletto destro su un punto a terra: teletrasporto.</li>
            <li>Levetta analogica: rotazione a scatti di 30°.</li>
            <li>B / Y: menù da polso del controller sinistro.</li>
            <li>Il computer può portarti in una stanza della casa.</li>
          </ul>
        )}

        {hud.error && (
          <p role="alert" className={styles.warn}>
            {hud.error}
          </p>
        )}

        {hud.supported === false && !hud.inSession && (
          <div className={styles.warn}>
            <p>
              Questo browser non supporta la realtà virtuale immersiva (WebXR).
              Sul <strong>Meta Quest 3S</strong> apri questo indirizzo nel
              browser del visore: serve HTTPS o la rete locale, non{" "}
              <code>localhost</code>.
            </p>
            {url && (
              <p>
                Indirizzo da aprire nel visore: <code>{url}</code>
              </p>
            )}
            <p>
              Serve una connessione sicura: WebXR non parte da{" "}
              <code>http://</code> (tranne <code>localhost</code> sul PC),
              quindi dal visore usa l&apos;indirizzo <code>https://…</code> del
              dominio interno.
            </p>
            <p>Qui intanto puoi esplorare la scena con il mouse.</p>
          </div>
        )}

        {hud.supported === true && !hud.inSession && (
          <p className={styles.note}>
            {room
              ? "Premi «Entra in VR»: sei dentro la stanza, a misura reale."
              : "Premi «Entra in VR»: la casa compare sul piedistallo davanti a te."}{" "}
            Il visore chiede il permesso di usare il movimento nella stanza.
          </p>
        )}

        {hud.rooms.length > 0 && (
          <div className={styles.rooms}>
            <span className={styles.roomsTitle}>
              Stanze · {hud.rooms.length}
            </span>
            <ul>
              {hud.rooms.map((room) => (
                <li key={room.id}>{room.name}</li>
              ))}
            </ul>
          </div>
        )}

        {!hud.expired && (
          <p className={`${styles.note} ${styles.footerNote}`}>
            Link valido 30 minuti, solo rete locale.{" "}
            <a href={`/ar/${token}`}>Vedi nella stanza (AR)</a>
          </p>
        )}
      </aside>

      {!hud.inSession && (
        <section className={styles.toolbar} aria-label="Prova da desktop">
          <h2 className={styles.toolbarTitle}>Prova da desktop</h2>
          <div className={styles.row}>
            <button type="button" className={styles.chip} onClick={snapLeft}>
              ↺ Gira 30°
            </button>
            <button type="button" className={styles.chip} onClick={snapRight}>
              ↻ Gira 30°
            </button>
            {!room && (
              <button
                type="button"
                className={styles.chip}
                aria-pressed={hud.mode === "real"}
                onClick={toggleMode}
              >
                {hud.mode === "table" ? "Scala 1:1" : "Tavolo"}
              </button>
            )}
            <button type="button" className={styles.chip} onClick={recenter}>
              Ricentra
            </button>
            <button
              type="button"
              className={styles.chip}
              aria-pressed={hud.grid}
              onClick={toggleGrid}
            >
              Griglia {hud.grid ? "attiva" : "nascosta"}
            </button>
            <button
              type="button"
              className={styles.chip}
              disabled={hud.mode === "table"}
              onClick={teleportToCenter}
            >
              Teletrasporto
            </button>
            {!room && (
              <button
                type="button"
                className={styles.chip}
                aria-pressed={hud.guideOn}
                onClick={toggleGuide}
              >
                Guida {hud.guideOn ? "attiva" : "in pausa"}
              </button>
            )}
          </div>
          {hud.groups.length > 0 && (
            <div className={styles.row}>
              {hud.groups.map((group) => (
                <button
                  key={group.kind}
                  type="button"
                  className={styles.chip}
                  aria-pressed={group.visible}
                  onClick={() => api.current?.toggleGroup(group.kind)}
                >
                  {group.label} {group.visible ? "visibile" : "nascosto"}
                </button>
              ))}
            </div>
          )}
          <p className={styles.note}>
            Clic sulla scena: teletrasporto nel punto indicato. Trascina per
            orbitare.
          </p>
        </section>
      )}

      {hud.toast && (
        <div className={styles.toast} role="status">
          {hud.toast}
        </div>
      )}
    </main>
  );
}
