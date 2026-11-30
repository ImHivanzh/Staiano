"use client";
import { NotificationToast } from "./NotificationToast";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import {
  ArrowsOut,
  Cube,
  DeviceMobile,
  Fire,
  MapTrifold,
  Path,
  Power,
  Presentation,
  Scan,
  Sun,
  Thermometer,
} from "@phosphor-icons/react";
import { projectSchema } from "@/schemas/project";
import { useProjectStore } from "@/stores/project-store";
import styles from "./CustomerView.module.css";
import { clipFormat } from "./viewer3d/SocialRecorder";
import { SOCIAL_CLIP_SECONDS } from "./viewer3d/social-shots";
import { StoveCatalog } from "./systems/StoveCatalog";
import { CustomerPresentation } from "./CustomerPresentation";
import { CustomerPlan } from "./CustomerPlan";
import { loadProjectCatalogs } from "@/services/project/catalogs";
import {
  customerCameraSchema,
  useCustomerCamera,
} from "./viewer3d/customer-camera";
import {
  customerViewSchema,
  useCustomerView,
  type CustomerViewState,
} from "./viewer3d/customer-view-state";
import {
  DEFAULT_SUN_SETTINGS,
  SEASONS,
  clockLabel,
  sunCaption,
  type SunSettings,
} from "./viewer3d/sun";

const Viewer3D = dynamic(() => import("./viewer3d/Viewer3D"), { ssr: false });
export function CustomerView() {
  const project = useProjectStore((state) => state.project);
  const activeFloor = useProjectStore((state) => state.activeFloorId);
  const [status, setStatus] = useState("In attesa del configuratore…");
  const [fullscreenError, setFullscreenError] = useState("");
  const [showStoves, setShowStoves] = useState(false);
  const [showPlan, setShowPlan] = useState(false);
  const [showLight, setShowLight] = useState(false);
  const view = useCustomerView();
  const link = useRef<BroadcastChannel | null>(null);
  // Cambio dalla TV: vale subito qui e viene comunicato al PC.
  const change = (next: Partial<CustomerViewState>) => {
    useCustomerView.setState(next);
    const { systemOn, comfort, tour, explain, xray, light, photo } =
      useCustomerView.getState();
    link.current?.postMessage({
      type: "view",
      view: { systemOn, comfort, tour, explain, xray, light, photo },
    });
  };
  // Il sole accesso nasce dall'ultimo valore scelto, così i cursori non tornano a mezzogiorno.
  const setLight = (patch: Partial<SunSettings>) =>
    change({ light: { ...(view.light ?? DEFAULT_SUN_SETTINGS), ...patch } });
  // Esc chiude la modalità social e riporta i comandi.
  useEffect(() => {
    if (!view.social) return;
    const leave = (event: KeyboardEvent) => {
      if (event.key === "Escape")
        useCustomerView.setState({ social: false, recording: false });
    };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [view.social]);
  useEffect(() => {
    const token = window.location.hash.slice(1);
    if (!/^[a-f0-9-]{36}$/i.test(token)) return;
    const channel = new BroadcastChannel(`staiano-customer-${token}`);
    link.current = channel;
    let lastSeen = 0;
    let lastRevision: number | undefined;
    let lastFloor: string | undefined;
    let generation = 0;
    let closed = false;
    channel.onmessage = (event) => {
      if (event.data?.type === "camera") {
        const parsed = customerCameraSchema.safeParse(event.data.camera);
        if (parsed.success) useCustomerCamera.setState({ camera: parsed.data });
        return;
      }
      if (event.data?.type === "view") {
        const parsed = customerViewSchema.safeParse(event.data.view);
        if (parsed.success) useCustomerView.setState(parsed.data);
        return;
      }
      if (event.data?.type === "closed") {
        generation++;
        setStatus("Configuratore scollegato · ultima vista ricevuta");
        return;
      }
      if (event.data?.type !== "snapshot") return;
      lastSeen = Date.now();
      setStatus("Aggiornamento in diretta");
      if (
        lastRevision === event.data.revision &&
        lastFloor === event.data.activeFloorId
      )
        return;
      if (event.data.project === null) {
        generation++;
        useProjectStore.setState({ project: null });
        setStatus("Nessun progetto aperto");
        return;
      }
      const parsed = projectSchema.safeParse(event.data.project);
      if (!parsed.success) {
        setStatus("Aggiornamento non valido · ultima vista ricevuta");
        return;
      }
      const next = parsed.data;
      const revision = event.data.revision;
      const floor = event.data.activeFloorId;
      const update = ++generation;
      const activeFloorId = next.floors.some(
        (floor) => floor.id === event.data.activeFloorId,
      )
        ? event.data.activeFloorId
        : next.floors[0].id;
      void loadProjectCatalogs(next)
        .then(() => {
          if (closed || generation !== update) return;
          lastRevision = revision;
          lastFloor = floor;
          useProjectStore.setState((state) => ({
            project: next,
            activeFloorId,
            revision: state.revision + 1,
            presentation: true,
            selection: [],
            dirty: false,
          }));
          setStatus("Aggiornamento in diretta");
        })
        .catch(() => {
          if (!closed && generation === update)
            setStatus(
              "Catalogo storico non disponibile · ultima vista ricevuta",
            );
        });
    };
    channel.postMessage({ type: "ready" });
    const heartbeat = window.setInterval(() => {
      if (lastSeen && Date.now() - lastSeen > 10000)
        setStatus("Configuratore scollegato · ultima vista ricevuta");
      channel.postMessage({ type: "ready" });
    }, 4000);
    return () => {
      closed = true;
      link.current = null;
      clearInterval(heartbeat);
      channel.close();
    };
  }, []);
  return (
    <main className={styles.customer} data-social={view.social || undefined}>
      {view.social && project && !showStoves && (
        <header className={styles.socialBar}>
          <Image
            src="/logo.svg"
            alt="Termoidraulica Staiano"
            width={150}
            height={52}
            priority
          />
          <h1>{project.name}</h1>
        </header>
      )}
      <header className={styles.header}>
        <Image
          src="/logo.svg"
          alt="Termoidraulica Staiano"
          width={116}
          height={40}
        />
        <div>
          <h1>{project?.name ?? "Vista cliente"}</h1>
          <p role="status">{status}</p>
        </div>
        <button
          type="button"
          className="bottone piccolo tenue"
          aria-pressed={showStoves}
          onClick={() => setShowStoves((value) => !value)}
        >
          {showStoves ? (
            <Cube aria-hidden="true" />
          ) : (
            <Fire aria-hidden="true" />
          )}{" "}
          {showStoves ? "Mostra progetto" : "Catalogo stufe"}
        </button>
        <button
          className="bottone piccolo tenue"
          onClick={() => {
            const action = document.fullscreenElement
              ? document.exitFullscreen()
              : document.documentElement.requestFullscreen();
            void action.catch(() =>
              setFullscreenError(
                "Schermo intero non disponibile. Usa il comando del browser.",
              ),
            );
          }}
        >
          <ArrowsOut aria-hidden="true" /> Schermo intero
        </button>
      </header>
      {fullscreenError && <NotificationToast message={fullscreenError} />}
      <div className={showStoves ? styles.catalog : styles.model}>
        {showStoves ? (
          <StoveCatalog />
        ) : project ? (
          <>
            <Viewer3D key={project.id} readOnly />
            {view.explain && !view.social && (
              <CustomerPresentation project={project} />
            )}
            {showPlan && !view.social && activeFloor && (
              <CustomerPlan project={project} floorId={activeFloor} />
            )}
          </>
        ) : (
          <div className={styles.waiting}>
            Apri “Vista cliente” dal configuratore.
            <p>
              Questa finestra mostra il progetto mentre viene modificato sul PC.
            </p>
          </div>
        )}
      </div>
      {project && !showStoves && view.social && (
        <div className={styles.socialBarBottom}>
          <button
            type="button"
            className={styles.socialRec}
            data-recording={view.recording || undefined}
            style={
              {
                "--avanzamento": view.progress,
              } as React.CSSProperties
            }
            disabled={view.recording}
            onClick={() => {
              if (!clipFormat())
                return setFullscreenError(
                  "Registrazione video non disponibile in questo browser.",
                );
              useCustomerView.setState({ recording: true });
            }}
          >
            {view.recording
              ? `Creazione video… ${Math.round(view.progress * 100)}%`
              : `Registra video · ${SOCIAL_CLIP_SECONDS} s`}
          </button>
          <button
            type="button"
            aria-pressed={view.captions}
            disabled={view.recording}
            onClick={() =>
              useCustomerView.setState({ captions: !view.captions })
            }
          >
            Testi {view.captions ? "sì" : "no"}
          </button>
          <button
            type="button"
            onClick={() =>
              useCustomerView.setState({ social: false, recording: false })
            }
          >
            Esci · Esc
          </button>
        </div>
      )}
      {project && !showStoves && !view.social && (
        <div className={styles.bottom}>
          {showLight && (
            <div
              className={styles.lightBar}
              role="group"
              aria-label="Luce della scena"
            >
              <div className={styles.lightSeasons}>
                <button
                  type="button"
                  aria-pressed={view.light === null}
                  onClick={() => change({ light: null })}
                >
                  Studio
                </button>
                {SEASONS.map((season) => (
                  <button
                    key={season.id}
                    type="button"
                    aria-pressed={view.light?.dayOfYear === season.dayOfYear}
                    onClick={() => setLight({ dayOfYear: season.dayOfYear })}
                  >
                    {season.label}
                  </button>
                ))}
              </div>
              <label className={styles.lightRange}>
                <span>Ora</span>
                <input
                  type="range"
                  min={5}
                  max={22}
                  step={0.25}
                  value={view.light?.hour ?? 12}
                  aria-label="Ora del giorno"
                  onChange={(e) => setLight({ hour: Number(e.target.value) })}
                />
                <output>{clockLabel(view.light?.hour ?? 12)}</output>
              </label>
              <label className={styles.lightRange}>
                <span>Nord</span>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={15}
                  value={view.light?.northDeg ?? 0}
                  aria-label="Rotazione del nord"
                  onChange={(e) =>
                    setLight({ northDeg: Number(e.target.value) })
                  }
                />
                <output>{Math.round(view.light?.northDeg ?? 0)}°</output>
              </label>
              {view.light && <small>{sunCaption(view.light)}</small>}
            </div>
          )}
          <nav className={styles.controls} aria-label="Comandi presentazione">
            <button
              type="button"
              aria-pressed={view.systemOn}
              onClick={() => change({ systemOn: !view.systemOn })}
            >
              <Power aria-hidden="true" />
              Impianto {view.systemOn ? "acceso" : "spento"}
            </button>
            <button
              type="button"
              aria-pressed={view.xray}
              title="Pareti e controsoffitti trasparenti: si vede l'impianto dentro la casa"
              onClick={() => change({ xray: !view.xray })}
            >
              <Scan aria-hidden="true" />
              Radiografia
            </button>
            <button
              type="button"
              aria-label="Aria fresca o calore"
              aria-pressed={view.comfort === "heat"}
              onClick={() =>
                change({ comfort: view.comfort === "heat" ? "cool" : "heat" })
              }
            >
              <Thermometer aria-hidden="true" />
              {view.comfort === "heat" ? "Calore" : "Aria fresca"}
            </button>
            <button
              type="button"
              aria-pressed={view.tour}
              onClick={() => change({ tour: !view.tour })}
            >
              <Path aria-hidden="true" />
              {view.tour ? "Ferma tour" : "Tour del progetto"}
            </button>
            <button
              type="button"
              aria-pressed={showLight}
              onClick={() => setShowLight((value) => !value)}
            >
              <Sun aria-hidden="true" />
              Luce
            </button>
            <button
              type="button"
              aria-pressed={showPlan}
              onClick={() => setShowPlan((value) => !value)}
            >
              <MapTrifold aria-hidden="true" />
              Pianta
            </button>
            <button
              type="button"
              aria-pressed={view.explain}
              onClick={() => change({ explain: !view.explain })}
            >
              <Presentation aria-hidden="true" />
              Presentazione
            </button>
            <button
              type="button"
              onClick={() => {
                // Impianto acceso: nel video si vedono anche i flussi d'aria.
                useCustomerView.setState({ social: true, systemOn: true });
                setShowPlan(false);
              }}
            >
              <DeviceMobile aria-hidden="true" />
              Social
            </button>
          </nav>
          <footer className={styles.footer}>
            <span>
              {project.floors.find((floor) => floor.id === activeFloor)?.name}
            </span>
            <span className={styles.credit}>realizzato da ivanbuonocore.dev</span>
            <small>Finiture illustrative · modello di progetto</small>
          </footer>
        </div>
      )}
    </main>
  );
}
