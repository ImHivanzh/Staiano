"use client";
import { useMemo, useState } from "react";
import type { Project } from "@/schemas/project";
import { checkHelp, genericHelp } from "@/domain/check-help";
import {
  addDuctWaypoint,
  ductLength,
  ductRoute,
  generateDuctRoutes,
  setDuctKind,
} from "@/domain/ducted/routes";
import { fixDuctRoute } from "@/domain/ducted/fix-route";
import { useProjectStore } from "@/stores/project-store";
import { ductAirflowM3h, ductAirVelocityMs } from "@/domain/ducted/airflow";
import { deviceCodes } from "@/services/export/device-codes";
import { formatNumber, numberFromForm } from "@/utils/format";
import {
  flexibleDuctPressureLossPaM,
  flexibleDuctProducts,
  flexibleDuctInsulationMm,
  flexibleDuctOuterRadiusM,
} from "@/domain/catalogs/flexible-ducts";

export function DuctPanel({
  project,
  systemId,
  onEdit3D,
  selectedDuctId,
}: {
  project: Project;
  systemId: string;
  onEdit3D?: () => void;
  selectedDuctId?: string;
}) {
  const commit = useProjectStore((state) => state.commit);
  // Controlli già calcolati fuori thread dall'app: ricalcolare qui l'intero
  // progetto bloccava la pagina per secondi a ogni spostamento della macchina.
  const checks = useProjectStore((state) => state.checks);
  const [fixNote, setFixNote] = useState<Record<string, string>>({});
  const negotiateRoutes = useProjectStore((state) => state.negotiateRoutes);
  const repairing = useProjectStore((state) => state.repairing);
  const [rustNote, setRustNote] = useState("");
  const ducts = useMemo(
    () => project.ducts?.filter((d) => d.systemId === systemId) ?? [],
    [project, systemId],
  );
  const codes = deviceCodes(project);
  const problems = useMemo(
    () => checks.filter((check) => check.status !== "valid" && check.entityId),
    [checks],
  );
  const lengths = useMemo(
    () =>
      ducts.map((duct) =>
        // Flessibile senza percorso memorizzato: lo sta calcolando il worker.
        // Calcolarlo qui sul thread della pagina la bloccherebbe per secondi.
        duct.kind === "flexible" && duct.routing !== "manual"
          ? null
          : ductLength(
              ductRoute(project, duct),
              duct.kind === "flexible" ? (duct.diameterMm ?? 160) : undefined,
              duct.flexibleProductId,
            ),
      ),
    [project, ducts],
  );
  const pending = ducts.filter(
    (duct) => duct.kind === "flexible" && duct.routing !== "manual",
  ).length;
  const unmeasurable = lengths.filter((length) => length === null).length;
  return (
    <section className="pannello-canali" aria-label="Canalizzazione collegata">
      <h3>Canali · {codes.get(systemId)}</h3>
      <button
        className="bottone piccolo"
        onClick={() => commit((p) => generateDuctRoutes(p, systemId))}
      >
        Genera / aggiorna percorsi proposti
      </button>
      <button
        className="bottone piccolo tenue"
        disabled={repairing}
        title="Ricalcola insieme tutti i flessibili del progetto, esclusi quelli bloccati o tracciati a mano. Si può annullare."
        onClick={() => {
          setRustNote("Calcolo in corso…");
          negotiateRoutes((message) =>
            setRustNote(
              [...codes].reduce((text, [id, code]) => text.replaceAll(id, code), message),
            ),
          );
        }}
      >
        Ricalcola flessibili (Rust, sperimentale)
      </button>
      {rustNote && <small role="status">{rustNote}</small>}
      <p className="riepilogo-canali">
        <strong>
          {ducts.filter((d) => d.terminalId).length} rami collegati
        </strong>
        <span>
          {formatNumber(
            lengths.reduce<number>((sum, length) => sum + (length ?? 0), 0),
          )}{" "}
          m misurabili lungo l’asse dei canali
          {pending > 0 && ` · ${pending} percorsi da calcolare`}
          {unmeasurable - pending > 0 &&
            ` · ${unmeasurable - pending} percorsi da correggere`}
        </span>
      </p>
      {ducts.map((duct, index) => {
        const plenum = project.plenums.find(
          (item) => item.id === duct.plenumId,
        );
        const diameterFixed = !!plenum?.attachmentId;
        const product = flexibleDuctProducts.find(
          (item) => item.id === duct.flexibleProductId,
        );
        const supportedDiameter = !!product?.diametersMm.includes(
          duct.diameterMm ?? -1,
        );
        const ductProblems = problems.filter(
          (check) => check.entityId === duct.id,
        );
        const airflowM3h = ductAirflowM3h(project, duct);
        const velocity = ductAirVelocityMs(project, duct);
        const lossPaM = flexibleDuctPressureLossPaM(
          duct.flexibleProductId,
          duct.diameterMm,
          airflowM3h,
        );
        return (
          <details key={duct.id} open={duct.id === selectedDuctId || undefined}>
            <summary>
              <strong>{codes.get(duct.id)}</strong>
              <span
                className={`stato-canale ${ductProblems.some((c) => c.status === "invalid") ? "invalid" : ductProblems.length ? "warning" : "valid"}`}
              >
                {ductProblems.some((c) => c.status === "invalid")
                  ? "Da correggere"
                  : ductProblems.length
                    ? "Da verificare"
                    : "OK"}
              </span>
              <span>
                {duct.terminalId
                  ? `verso ${codes.get(duct.terminalId)}`
                  : "macchina → plenum"}
              </span>
              <small>
                {duct.kind === "flexible" ? "Flessibile" : "Rigido"} ·{" "}
                {duct.shape === "circle"
                  ? `Ø ${duct.diameterMm} mm`
                  : `${duct.widthMm} × ${duct.heightMm} mm`}
              </small>
            </summary>
            {ductProblems.map((check) => {
              const help = checkHelp[check.code] ?? genericHelp;
              return (
                <div
                  key={check.code + check.message}
                  className={`problema-canale ${check.status}`}
                  role="alert"
                >
                  <strong>{check.message}</strong>
                  <span>{help.meaning}</span>
                  <ol>
                    {help.fix.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                </div>
              );
            })}
            {ductProblems.some((check) =>
              ["ductCollision", "ductBendRadius", "ductEnvelope"].includes(
                check.code,
              ),
            ) && (
              <>
                <button
                  className="bottone piccolo"
                  disabled={duct.locked}
                  onClick={() => {
                    try {
                      const fix = fixDuctRoute(project, duct.id);
                      const improved = fix.after < fix.before;
                      if (improved) commit(() => fix.project);
                      setFixNote((notes) => ({
                        ...notes,
                        [duct.id]: !improved
                          ? "Nessuna correzione automatica trovata: usa «Modifica percorso in 3D»."
                          : fix.after
                            ? `Percorso corretto: restano ${fix.after} problemi.`
                            : "Percorso corretto: nessun problema.",
                      }));
                    } catch (error) {
                      setFixNote((notes) => ({
                        ...notes,
                        [duct.id]:
                          error instanceof Error
                            ? error.message
                            : "Correzione non riuscita.",
                      }));
                    }
                  }}
                >
                  Correggi percorso automaticamente
                </button>
                {fixNote[duct.id] && (
                  <small role="status">{fixNote[duct.id]}</small>
                )}
              </>
            )}
            <button
              className="bottone piccolo"
              disabled={duct.locked}
              onClick={() => {
                if (!duct.waypoints.length)
                  commit((p) => addDuctWaypoint(p, duct.id).project);
                useProjectStore.setState({
                  view: "3d",
                  selection: [{ kind: "device", id: duct.id }],
                });
                onEdit3D?.();
              }}
            >
              Modifica percorso in 3D
            </button>
            <button
              className="bottone piccolo tenue"
              disabled={duct.locked}
              onClick={() => commit((p) => addDuctWaypoint(p, duct.id).project)}
            >
              Aggiungi punto percorso
            </button>
            <label className="campo">
              <span>Tipo di canale</span>
              <select
                aria-label={`Tipo del canale ${codes.get(duct.id) ?? duct.id}`}
                value={duct.kind}
                disabled={duct.locked}
                onChange={(e) =>
                  commit((p) =>
                    setDuctKind(
                      p,
                      duct.id,
                      e.target.value as "rigid" | "flexible",
                    ),
                  )
                }
              >
                <option value="rigid">Rigido · sezione rettangolare</option>
                <option value="flexible">
                  Flessibile · tubo corrugato tondo
                </option>
              </select>
            </label>
            {duct.kind === "flexible" && (
              <>
                <label className="campo">
                  <span>SKU del flessibile</span>
                  <select
                    aria-label={`SKU del flessibile ${codes.get(duct.id) ?? duct.id}`}
                    value={duct.flexibleProductId ?? ""}
                    disabled={duct.locked}
                    onChange={(event) => {
                      const flexibleProductId =
                        event.target.value === "ecoclima-etf10"
                          ? "ecoclima-etf10"
                          : undefined;
                      commit((p) => ({
                        ...p,
                        ducts: p.ducts?.map((item) =>
                          item.id === duct.id
                            ? { ...item, flexibleProductId }
                            : item,
                        ),
                      }));
                    }}
                  >
                    <option value="">
                      Generico isolato · 25 mm · SKU non selezionato
                    </option>
                    {flexibleDuctProducts.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.sourceMetadata.manufacturer} {item.familyCode}
                      </option>
                    ))}
                  </select>
                </label>
                {!product && (
                  <p className="nota">
                    Isolante {flexibleDuctInsulationMm()} mm · diametro esterno{" "}
                    {formatNumber(
                      flexibleDuctOuterRadiusM(duct.diameterMm ?? 160) * 2000,
                    )}{" "}
                    mm. L’ingombro esterno è incluso nei controlli di
                    collisione.
                  </p>
                )}
                {product && (
                  <>
                    <label className="campo">
                      <span>Diametro interno OEM (mm)</span>
                      <select
                        aria-label={`Diametro OEM del flessibile ${codes.get(duct.id) ?? duct.id}`}
                        value={supportedDiameter ? String(duct.diameterMm) : ""}
                        disabled={duct.locked || diameterFixed}
                        onChange={(event) => {
                          const diameterMm = Number(event.target.value);
                          if (!product.diametersMm.includes(diameterMm)) return;
                          commit((p) => ({
                            ...p,
                            ducts: p.ducts?.map((item) =>
                              item.id === duct.id
                                ? { ...item, diameterMm }
                                : item,
                            ),
                          }));
                        }}
                      >
                        <option value="" disabled>
                          Seleziona il diametro
                        </option>
                        {product.diametersMm.map((diameterMm) => (
                          <option key={diameterMm} value={diameterMm}>
                            Ø {diameterMm} mm ·{" "}
                            {diameterMm >= 457 ? "AC NERO" : "ETF10"}
                          </option>
                        ))}
                      </select>
                    </label>
                    <small>
                      {velocity === null
                        ? "Velocità non determinabile: portata di ramo non univoca."
                        : `Velocità media: ${formatNumber(velocity)} m/s${supportedDiameter && velocity > product.maxAirVelocityMs ? " · supera il limite OEM" : ""}.`}
                    </small>
                    <small>
                      {supportedDiameter
                        ? `Raggio minimo ${formatNumber(product.minimumBendRadiusFactor)} × Ø · velocità massima ${product.maxAirVelocityMs} m/s · pressione massima ${product.maxPressurePa} Pa. Interasse dei sostegni non pubblicato.`
                        : `ETF10 non pubblica Ø ${duct.diameterMm} mm; i dati OEM non si applicano. Interasse dei sostegni non pubblicato.`}
                    </small>
                    <small>
                      {!supportedDiameter
                        ? "Scegli un diametro pubblicato per applicare i dati OEM."
                        : lossPaM !== null && lengths[index] !== null
                          ? `Perdita distribuita tabellare: ${formatNumber(lossPaM)} Pa/m a ${formatNumber(airflowM3h!)} m³/h; ${formatNumber(lossPaM * lengths[index]!)} Pa sul tratto. Totale incompleto: raccordi e terminale esclusi; pressione massima non verificata.`
                          : "Perdita di carico non calcolata: manca una portata di ramo univoca o un punto OEM esatto; nessuna interpolazione."}
                    </small>
                    <a
                      href={product.sourceMetadata.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Scheda Ecoclima ETF10 · rev.{" "}
                      {product.sourceMetadata.documentRevision}
                    </a>
                  </>
                )}
              </>
            )}
            <details>
              <summary>Coordinate avanzate</summary>
              <form
                key={JSON.stringify(duct.waypoints)}
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  commit((p) => {
                    const text = String(data.get("waypoints")).trim();
                    const waypoints = text
                      ? text.split(/\n+/).map((line) => {
                          const values = line.split(";");
                          if (values.length !== 3)
                            throw new Error(
                              "Ogni punto intermedio deve avere X;Y;quota, in metri.",
                            );
                          return {
                            x: numberFromForm(values[0]),
                            y: numberFromForm(values[1]),
                            elevationM: numberFromForm(values[2]),
                          };
                        })
                      : [];
                    return {
                      ...p,
                      ducts: p.ducts?.map((d) =>
                        d.id === duct.id
                          ? {
                              ...d,
                              routing: "manual",
                              waypoints,
                              decisionOrigin: "manual",
                            }
                          : d,
                      ),
                    };
                  });
                }}
              >
                <label className="campo">
                  <span>Punti intermedi X;Y;quota (metri), uno per riga</span>
                  <textarea
                    name="waypoints"
                    disabled={duct.locked}
                    defaultValue={duct.waypoints
                      .map((p) => `${p.x};${p.y};${p.elevationM}`)
                      .join("\n")}
                  />
                </label>
                <button className="bottone piccolo" disabled={duct.locked}>
                  Applica percorso manuale
                </button>
              </form>
            </details>
            <label>
              <input
                type="checkbox"
                checked={duct.locked}
                onChange={(e) => {
                  const locked = e.target.checked;
                  commit((p) => ({
                    ...p,
                    ducts: p.ducts?.map((d) =>
                      d.id === duct.id ? { ...d, locked } : d,
                    ),
                  }));
                }}
              />{" "}
              Blocca canale
            </label>
            <button
              className="bottone piccolo tenue"
              disabled={
                duct.locked ||
                project.plenums.some(
                  (p) => p.id === duct.plenumId && !!p.attachmentId,
                )
              }
              title="I flessibili del plenum si rimuovono eliminando il plenum o scollegando la bocchetta dalla macchina."
              onClick={() =>
                commit((p) => ({
                  ...p,
                  ducts: p.ducts?.filter((d) => d.id !== duct.id),
                }))
              }
            >
              Elimina canale
            </button>
          </details>
        );
      })}
      <details className="guida-canali">
        <summary>Come si crea un canale</summary>
        <ol>
          <li>
            In pianta scegli lo strumento <strong>Canale</strong> (tasto K).
          </li>
          <li>
            Clicca il plenum della bocchetta: il primo punto è già sullo stacco.
          </li>
          <li>Clicca la macchina.</li>
          <li>
            Per cambiare il percorso trascina i punti in 2D o in 3D con
            «Flessibili».
          </li>
        </ol>
        <p className="nota">
          I percorsi sono proposte geometriche. I dati del costruttore valgono
          solo per lo SKU scelto; sostegni e perdite dei raccordi restano da
          verificare. Il flusso animato è illustrativo.
        </p>
      </details>
    </section>
  );
}
