"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "@phosphor-icons/react";
import type { Project } from "@/schemas/project";
import {
  newId,
  normalizeProjectCode,
  PROJECT_CODE_PATTERN,
  projectCodeConflict,
} from "@/domain/project";
import {
  applyWallThicknessPreservingInterior,
  growWallThickness,
  WALL_THICKNESS_STEP_M,
} from "@/domain/geometry/wall-thickness";
import { ArrowLeft } from "@phosphor-icons/react";
import { useProjectStore } from "@/stores/project-store";
import { numberFromForm } from "@/utils/format";
import { LengthInput } from "./LengthInput";
import styles from "./ProjectSettings.module.css";

/** Pianta di un angolo: la faccia interna resta ferma, lo spessore si aggiunge fuori. */
function WallGrowthSketch() {
  return (
    <figure className="schema-muri">
      <svg
        viewBox="0 0 260 130"
        role="img"
        aria-label="Lo spessore dei muri esterni cresce verso l’esterno, la faccia interna e la stanza restano ferme"
      >
        <rect x="70" y="30" width="170" height="90" className="schema-stanza" />
        <path d="M58 120V18H240V30H70V120Z" className="schema-muro-nuovo" />
        <path d="M70 120V30H240" className="schema-faccia" />
        <path d="M70 75H30M30 75l7-4M30 75l7 4" className="schema-freccia" />
        <path d="M155 30V6M155 6l-4 7M155 6l4 7" className="schema-freccia" />
        <text x="155" y="80" textAnchor="middle" className="schema-testo">
          stanza invariata
        </text>
        <text x="30" y="92" textAnchor="middle" className="schema-testo">
          esterno
        </text>
      </svg>
      <figcaption>
        <strong>Come crescono i muri esterni</strong>
        <span>
          La linea scura è la faccia interna: resta dov’è. Il muro in più si
          aggiunge solo verso l’esterno, quindi le misure interne non cambiano.
        </span>
      </figcaption>
    </figure>
  );
}

export function ProjectSettings({
  project,
  takenCodes = [],
  onBack,
}: {
  project: Project;
  takenCodes?: string[];
  /** Ritorno all'editor; senza, la testata non mostra il comando indietro. */
  onBack?: () => void;
}) {
  const commit = useProjectStore((state) => state.commit),
    setFloor = useProjectStore((state) => state.setFloor),
    [code, setCode] = useState(project.code),
    [codeError, setCodeError] = useState("");
  return (
    <main className={`pagina archivio impostazioni-progetto ${styles.root}`}>
      {onBack && (
        <button
          type="button"
          className="bottone tenue indietro-pagina"
          onClick={onBack}
          aria-label="Torna al progetto"
        >
          <ArrowLeft size={18} aria-hidden="true" />
          Indietro
        </button>
      )}
      <h2>Impostazioni progetto</h2>
      <p className="nota">
        Valori per i nuovi elementi, aggiornamento dei muri esistenti e piani
        del progetto.
      </p>
      <div className="foglio-impostazioni">
        <form
          key={JSON.stringify(project.projectSettings)}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const submitter = (event.nativeEvent as SubmitEvent).submitter;
            const settings = {
              ...project.projectSettings,
              defaultHeightM: numberFromForm(data.get("height")),
              externalWallThicknessM: numberFromForm(data.get("external")),
              internalWallThicknessM: numberFromForm(data.get("internal")),
              coefficientWm3: numberFromForm(data.get("coefficientWm3")),
            };
            if (
              submitter instanceof HTMLButtonElement &&
              ["walls", "external-walls"].includes(submitter.value)
            ) {
              commit((p) =>
                applyWallThicknessPreservingInterior(
                  { ...p, projectSettings: settings },
                  settings,
                  submitter.value === "external-walls" ? "ESTERNO" : undefined,
                ),
              );
              return;
            }
            commit((p) => ({ ...p, projectSettings: settings }));
          }}
        >
          <section className="scheda-impostazioni">
            <header>
              <h3>Valori predefiniti</h3>
              <p className="nota">Usati per i nuovi ambienti e i nuovi muri.</p>
            </header>
            <div className="griglia-impostazioni">
              <label className="campo">
                <span id="settings-coefficient-label">
                  Coefficiente termico (W/m³)
                </span>
                <input
                  name="coefficientWm3"
                  type="number"
                  min="0"
                  step="any"
                  required
                  defaultValue={project.projectSettings.coefficientWm3}
                  aria-labelledby="settings-coefficient-label"
                  aria-describedby="settings-coefficient-help"
                />
              </label>
              <LengthInput
                label="Altezza predefinita"
                name="height"
                defaultValue={project.projectSettings.defaultHeightM}
                min={0.1}
                max={30}
                required
              />
              <LengthInput
                label="Spessore muri esterni"
                name="external"
                baseUnit="m"
                defaultValue={project.projectSettings.externalWallThicknessM}
                min={0.01}
                max={2}
                required
              />
              <LengthInput
                label="Spessore muri interni"
                name="internal"
                baseUnit="m"
                defaultValue={project.projectSettings.internalWallThicknessM}
                min={0.01}
                max={2}
                required
              />
            </div>
            <footer>
              <small id="settings-coefficient-help" className="nota">
                Il coefficiente ricalcola il fabbisogno di tutti gli ambienti;
                gli apparecchi già scelti restano nel progetto.
              </small>
              {/* Primo pulsante del modulo: Invio applica solo le impostazioni, mai i muri. */}
              <button className="bottone pieno">Applica impostazioni</button>
            </footer>
          </section>
          <section className="scheda-impostazioni">
            <header>
              <h3>Muri già disegnati</h3>
              <p className="nota">
                Portano i muri esistenti agli spessori qui sopra.
              </p>
            </header>
            <div className="muri-esistenti">
              <WallGrowthSketch />
              <div className="azioni-muri">
                <div className="azione-muri">
                  <div>
                    <strong>Solo muri esterni</strong>
                    <small>
                      Muri perimetrali allo spessore «muri esterni». Crescono
                      verso l’esterno: stanze e misure interne non cambiano.
                    </small>
                  </div>
                  <button
                    className="bottone chiara"
                    value="external-walls"
                    disabled={
                      !project.walls.some((wall) => wall.type === "ESTERNO")
                    }
                  >
                    Ingrandisci tutti i muri esterni
                  </button>
                  <div className="passo-spessore">
                    <button
                      type="button"
                      className="bottone chiara"
                      title={`Riduci i muri esterni di ${WALL_THICKNESS_STEP_M * 100} cm (Numpad −)`}
                      disabled={
                        !project.walls.some((wall) => wall.type === "ESTERNO")
                      }
                      onClick={() =>
                        commit((p) =>
                          growWallThickness(p, -WALL_THICKNESS_STEP_M),
                        )
                      }
                    >
                      − {WALL_THICKNESS_STEP_M * 100} cm
                    </button>
                    <button
                      type="button"
                      className="bottone chiara"
                      title={`Ingrandisci i muri esterni di ${WALL_THICKNESS_STEP_M * 100} cm verso l’esterno (Numpad +)`}
                      disabled={
                        !project.walls.some((wall) => wall.type === "ESTERNO")
                      }
                      onClick={() =>
                        commit((p) =>
                          growWallThickness(p, WALL_THICKNESS_STEP_M),
                        )
                      }
                    >
                      + {WALL_THICKNESS_STEP_M * 100} cm
                    </button>
                  </div>
                </div>
                <div className="azione-muri">
                  <div>
                    <strong>Esterni e interni</strong>
                    <small>
                      Anche i muri interni prendono il loro spessore; gli
                      ambienti si spostano per conservare le misure nette.
                    </small>
                  </div>
                  <button
                    className="bottone chiara"
                    value="walls"
                    disabled={!project.walls.length}
                  >
                    Applica spessori a tutti i muri
                  </button>
                </div>
              </div>
            </div>
          </section>
        </form>
        <section className="scheda-impostazioni">
          <header>
            <h3>Codice progetto</h3>
            <p className="nota">
              Etichetta umana stabile e unica nell’archivio, usata anche nel
              dossier. L’identificatore interno del progetto resta la chiave.
            </p>
          </header>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const next = normalizeProjectCode(code);
              if (!PROJECT_CODE_PATTERN.test(next)) {
                setCodeError(
                  "Il codice deve avere 4–40 caratteri: lettere maiuscole, numeri e trattini.",
                );
                return;
              }
              if (projectCodeConflict(next, takenCodes, project.code)) {
                setCodeError(
                  "Codice già usato da un altro progetto. Scegline un altro.",
                );
                return;
              }
              setCodeError("");
              setCode(next);
              commit((current) => ({ ...current, code: next }));
            }}
          >
            <div className="griglia-impostazioni">
              <label className="campo">
                <span>Codice progetto</span>
                <input
                  name="code"
                  value={code}
                  maxLength={40}
                  required
                  onChange={(event) => setCode(event.target.value)}
                />
              </label>
            </div>
            <footer>
              <small className="nota">
                Formato consigliato: ST-anno-XXXXXX, ad esempio ST-2026-7KQ4M9.
              </small>
              <button className="bottone">Salva codice</button>
            </footer>
            {codeError && <p role="alert">{codeError}</p>}
          </form>
        </section>
        <section className="scheda-impostazioni">
          <header>
            <h3>Gestione piani</h3>
            <p className="nota">
              L’ordine vale per navigazione e dossier. Le frecce portano un
              piano più in basso o più in alto: in 3D gli altri piani compaiono
              sopra o sotto quello attivo (si nascondono dal menu Vista 3D).
            </p>
          </header>
          <div className="elenco-piani">
            {project.floors.map((floor, index) => (
              <form
                className="gestione-piano"
                key={`${floor.id}-${floor.name}`}
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = String(
                    new FormData(event.currentTarget).get("name"),
                  ).trim();
                  commit((p) => ({
                    ...p,
                    floors: p.floors.map((item) =>
                      item.id === floor.id ? { ...item, name } : item,
                    ),
                  }));
                }}
              >
                <label className="campo">
                  <span>Nome piano</span>
                  <input
                    name="name"
                    aria-label={`Nome piano ${index + 1}`}
                    defaultValue={floor.name}
                    maxLength={100}
                    required
                  />
                </label>
                <button className="bottone piccolo">Rinomina piano</button>
                <span className="quota-piano">Quota {floor.elevationM} m</span>
                {[-1, 1].map((direction) => (
                  <button
                    key={direction}
                    type="button"
                    className="bottone piccolo"
                    disabled={
                      index + direction < 0 ||
                      index + direction >= project.floors.length
                    }
                    aria-label={`${direction < 0 ? "Sposta prima" : "Sposta dopo"} ${floor.name}`}
                    title={
                      direction < 0 ? "Porta più in basso" : "Porta più in alto"
                    }
                    onClick={() =>
                      commit((p) => {
                        const floors = [...p.floors];
                        const current = floors.findIndex(
                          (item) => item.id === floor.id,
                        );
                        const next = current + direction;
                        if (current < 0 || next < 0 || next >= floors.length)
                          return p;
                        // Spostare un piano ne scambia anche la quota: in 3D sale o scende.
                        const [a, b] = [floors[current], floors[next]];
                        floors[current] = { ...b, elevationM: a.elevationM };
                        floors[next] = { ...a, elevationM: b.elevationM };
                        return {
                          ...p,
                          floors,
                          rooms: [...p.rooms].toSorted(
                            (a, b) =>
                              floors.findIndex(
                                (item) => item.id === a.floorId,
                              ) -
                              floors.findIndex((item) => item.id === b.floorId),
                          ),
                        };
                      })
                    }
                  >
                    {direction < 0 ? (
                      <ArrowDown aria-hidden="true" />
                    ) : (
                      <ArrowUp aria-hidden="true" />
                    )}
                  </button>
                ))}
              </form>
            ))}
          </div>
          <form
            className="gestione-piano nuovo-piano"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const name = String(new FormData(form).get("name")).trim();
              if (!name) return;
              const id = newId();
              commit((p) => ({
                ...p,
                floors: [
                  ...p.floors,
                  {
                    id,
                    name,
                    elevationM: p.floors.length * 3,
                    scaleVerified: true,
                    background: null,
                    importAnalysis: null,
                  },
                ],
              }));
              setFloor(id);
              form.reset();
            }}
          >
            <label className="campo">
              <span>Nuovo piano</span>
              <input
                name="name"
                aria-label="Nome del nuovo piano"
                placeholder={`es. Piano ${project.floors.length}`}
                maxLength={100}
                required
              />
            </label>
            <button className="bottone piccolo">
              <Plus aria-hidden="true" /> Aggiungi piano
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
