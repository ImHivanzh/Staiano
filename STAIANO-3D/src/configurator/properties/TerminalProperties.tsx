"use client";
import { TerminalCommercialOptions } from "@/configurator/systems/TerminalCommercialOptions";
import type { Project } from "@/schemas/project";
import { airTerminalFamilyAtVersion } from "@/domain/catalogs/air-terminals";
import { useProjectStore } from "@/stores/project-store";
import { formatNumber } from "@/utils/format";
import { needsTerminalReconfiguration } from "@/domain/air-terminals/legacy";
import { airTerminalModelDescription } from "@/domain/air-terminals/description";
import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import { terminalPointLoadW } from "@/domain/air-terminals/point-load";
import { Info } from "@phosphor-icons/react";
import { TerminalEditForm } from "./TerminalEditForm";
import { terminalDataQuality } from "@/domain/air-terminals/data-quality";
import { deviceCodes } from "@/services/export/device-codes";
import styles from "./TerminalDetail.module.css";

/** Piccola tavola frontale: il dato della bocchetta si legge anche a colpo d'occhio. */
function TerminalDiagram({
  terminal,
  linear,
}: {
  terminal: Project["airTerminals"][number];
  linear: boolean;
}) {
  const width = Math.max(1, airTerminalFaceWidthMm(terminal));
  const height = Math.max(1, terminal.heightMm);
  const circular =
    terminal.shape === "circle" || terminal.family.startsWith("EDSC-");
  const label = circular
    ? `Fronte circolare Ø ${formatNumber(width, 0)} mm`
    : `Fronte ${formatNumber(width, 0)} × ${formatNumber(height, 0)} mm`;
  return (
    <figure className={styles.diagram}>
      <svg viewBox="0 0 128 92" role="img" aria-label={label}>
        {circular ? (
          <>
            <circle cx="64" cy="41" r="29" />
            <circle cx="64" cy="41" r="21" className={styles.diagramInset} />
            <path d="M64 8v66M31 41h66" className={styles.diagramAxis} />
            <text x="64" y="86" textAnchor="middle">
              Ø {formatNumber(width, 0)} mm
            </text>
          </>
        ) : (
          (() => {
            const maxW = 92;
            const maxH = 42;
            const ratio = width / height;
            const w = Math.min(maxW, Math.max(30, maxH * ratio));
            const h = Math.max(8, Math.min(maxH, w / ratio));
            const x = (128 - w) / 2;
            const y = 38 - h / 2;
            const slots = linear ? [0.25, 0.5, 0.75] : [0.33, 0.67];
            return (
              <>
                <rect x={x} y={y} width={w} height={h} rx="1.5" />
                <rect
                  x={x + 2}
                  y={y + 2}
                  width={Math.max(1, w - 4)}
                  height={Math.max(1, h - 4)}
                  className={styles.diagramInset}
                />
                {slots.map((fraction) => (
                  <line
                    key={fraction}
                    x1={x + 4}
                    x2={x + w - 4}
                    y1={y + h * fraction}
                    y2={y + h * fraction}
                    className={styles.diagramSlot}
                  />
                ))}
                <path
                  d={`M${x} ${y + h + 8}v4M${x + w} ${y + h + 8}v4M${x} ${y + h + 10}h${w}`}
                  className={styles.diagramDim}
                />
                <text x={x + w / 2} y={y + h + 21} textAnchor="middle">
                  {formatNumber(width, 0)} mm
                </text>
                <path
                  d={`M${x + w + 6} ${y}h4M${x + w + 6} ${y + h}h4M${x + w + 8} ${y}v${h}`}
                  className={styles.diagramDim}
                />
                <text x={x + w + 11} y={y + h / 2 + 3} textAnchor="start">
                  {formatNumber(height, 0)}
                </text>
              </>
            );
          })()
        )}
      </svg>
      <figcaption>
        {circular
          ? `Fronte · Ø ${formatNumber(width, 0)} mm`
          : `Fronte · ${formatNumber(width, 0)} × ${formatNumber(height, 0)} mm`}
      </figcaption>
    </figure>
  );
}

export function TerminalProperties({
  project,
  id,
}: {
  project: Project;
  id: string;
}) {
  const t = project.airTerminals.find((t) => t.id === id),
    select = useProjectStore((state) => state.select);
  if (!t) return null;
  const codes = deviceCodes(project);
  const plenum = project.plenums.find((p) => p.id === t.plenumId);
  const quality = terminalDataQuality(project, t);
  const room = project.rooms.find((r) => r.id === t.roomId),
    family = airTerminalFamilyAtVersion(t.family, t.catalogVersion),
    legacy = needsTerminalReconfiguration(t);
  const installationId =
    t.installationId ??
    project.hvacSystems.find(
      (item) => item.id === (t.systemId ?? t.pendingSystemId),
    )?.installationId ??
    project.installations.find(
      (item) => item.type === "ducted" && item.roomIds.includes(t.roomId),
    )?.id;
  const points =
    room === undefined
      ? null
      : t.use === "supply"
        ? room.supplyPoints
        : room.returnPoints;
  const pointLoadW = terminalPointLoadW(project, t);
  const pointLoadNote =
    room && points
      ? `Fabbisogno della stanza ${formatNumber(room.designLoadW / 1000, 2)} kW su ${points} ${
          points === 1 ? "punto" : "punti"
        } (${formatNumber(room.volumeM3, 1)} m³): il carico per punto segue il volume della stanza.`
      : null;
  return (
    <div className={`corpo-proprieta ${styles.detail}`}>
      <header className={styles.identity}>
        <div className={styles.identityText}>
          <h3 className={styles.heading}>
            {t.family} <span>· {t.use === "supply" ? "Mandata" : "Ripresa"}</span>
          </h3>
          <p className={styles.model}>
            {airTerminalModelDescription(
              family,
              t.productId,
              t.commercialOptions?.profileCode,
            )}
          </p>
          <div className={styles.chips}>
            <span className={styles.chip}>
              {room?.name ?? "Senza stanza"}
            </span>
            <span className={styles.chip}>
              {t.mounting === "ceiling"
                ? "Soffitto"
                : t.mounting === "wall"
                  ? "Parete"
                  : "Montaggio da verificare"}{" "}
              ·{" "}
              {t.elevationM === null
                ? "quota da verificare"
                : `quota ${formatNumber(t.elevationM)} m`}
            </span>
            {t.locked && <span className={styles.chip}>Bloccata</span>}
          </div>
        </div>
        <TerminalDiagram
          terminal={t}
          linear={family?.isLinearPerMeter ?? false}
        />
      </header>

      <dl className={styles.ledger} aria-label="Prestazioni della bocchetta">
        <div>
          <dt>Portata richiesta</dt>
          <dd>
            {formatNumber(t.requiredAirflowM3h, 1)} <small>m³/h</small>
          </dd>
        </div>
        <div>
          <dt>Carico per punto</dt>
          <dd>
            {pointLoadW === null
              ? "—"
              : `${formatNumber(pointLoadW / 1000, 2)} kW`}
          </dd>
        </div>
        <div>
          <dt>Rumore</dt>
          <dd>
            {t.noiseLabel} <small>dB(A)</small>
          </dd>
        </div>
        <div>
          <dt>Faccia</dt>
          <dd>
            {formatNumber(airTerminalFaceWidthMm(t), 0)} ×{" "}
            {formatNumber(t.heightMm, 0)} <small>mm</small>
          </dd>
        </div>
        {plenum && (
          <div>
            <dt>Plenum</dt>
            <dd>{codes.get(plenum.id) ?? "Collegato"}</dd>
          </div>
        )}
      </dl>
      {pointLoadNote && <p className={styles.note}>{pointLoadNote}</p>}

      <div className={styles.actions}>
        {installationId && (
          <button
            className="bottone"
            onClick={() =>
              useProjectStore.getState().openInstallationPlan(installationId)
            }
          >
            Configura in 2D
          </button>
        )}
        {plenum && (
          <button
            className="bottone chiara"
            onClick={() => select({ kind: "device", id: plenum.id })}
          >
            Apri il plenum {codes.get(plenum.id) ?? ""}
          </button>
        )}
      </div>

      <section className={styles.block}>
        <h4>Stato dei dati</h4>
        <dl className={styles.status} aria-label="Stato dei dati del terminale">
          <div>
            <dt>Prestazioni</dt>
            <dd>{quality.performance}</dd>
          </div>
          <div>
            <dt>Geometria</dt>
            <dd>{quality.geometry}</dd>
          </div>
          <div>
            <dt>Prezzo</dt>
            <dd>{quality.price}</dd>
          </div>
        </dl>
      </section>

      <div className={styles.commercial}>
        <TerminalCommercialOptions project={project} terminalId={id} />
      </div>

      {legacy && (
        <div role="status" className={styles.legacy}>
          <p>
            Terminale legacy da riconfigurare. Le misure e la posizione salvate
            sono conservate; montaggio, quota e punto di catalogo non sono
            verificati. La vista 3D richiede una nuova configurazione.
          </p>
          <button
            className="bottone chiara"
            type="button"
            onClick={() => select({ kind: "room", id: t.roomId })}
          >
            Configura terminali della stanza
          </button>
        </div>
      )}

      {!legacy && (
        <div className={styles.editBlock}>
          <h4>Posizione e posa</h4>
          <div className={styles.editBody}>
            <TerminalEditForm key={id} project={project} id={id} />
          </div>
        </div>
      )}

      <p className={styles.note}>
        {legacy
          ? "Seleziona la stanza e scegli nuovamente famiglia, variante e punto di funzionamento per verificare l'installazione."
          : "Trascina in pianta. A parete: aggancio al contorno interno. A soffitto: verifica ingombro della faccia."}
      </p>

      <details className={`azione-inspector dettagli-inspector ${styles.technical}`}>
        <summary>
          <Info size={19} aria-hidden="true" />
          <span>
            Dettagli tecnici
            <small>Misure, punto di funzionamento e fonte</small>
          </span>
        </summary>
        <p className="nota">
          {t.productId}
          <br />
          Faccia {formatNumber(airTerminalFaceWidthMm(t), 0)} ×{" "}
          {formatNumber(t.heightMm, 0)} mm
          <br />
          Profondità{" "}
          {t.depthMm === null ? "Dato non disponibile" : `${t.depthMm} mm`}
          <br />
          Portata richiesta {formatNumber(t.requiredAirflowM3h, 1)} m³/h
          <br />
          Portata di riferimento {formatNumber(t.availableAirflowM3h, 1)} m³/h
          <br />
          Rumore {t.noiseLabel} dB(A)
          <br />
          Perdita {t.pressureDropPa ?? "Non disponibile"} Pa
          <br />
          {t.openingMm !== null ? `Apertura cono S ${t.openingMm} mm` : ""}
        </p>
        {family && (
          <>
            <p className="nota">
              {family.operatingConditions}
              <br />
              {family.geometryNote}
            </p>
            <a
              className="fonte-catalogo"
              href={family.sourceMetadata.sourceUrl}
              target="_blank"
              rel="noreferrer"
            >
              Fonte ufficiale
            </a>
          </>
        )}
      </details>
    </div>
  );
}
