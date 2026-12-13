"use client";
import type { Project } from "@/schemas/project";
import { calculateEcoclimaBom } from "@/domain/air-terminals/commercial-bom";
import {
  quoteLineFor,
  withoutQuoteLine,
  withQuoteLine,
} from "@/domain/quote/lines";
import { buildDossier, type MaterialRow } from "@/services/pdf/dossier";
import {
  resolveDossierScenarioId,
  scenarioProject,
} from "@/domain/scenarios";
import { ecoclimaBomCsv } from "@/services/export/ecoclima-csv";
import { materialsEasyfattXlsx } from "@/services/export/materials-easyfatt";
import { exportIssues } from "@/services/export/checks";
import { downloadFile } from "@/services/project/format";
import { loadEasyfattMappings } from "@/services/export/easyfatt-mappings";
import { withExportChecks } from "@/domain/project-commands";
import type { EasyfattMappings } from "@/domain/catalogs/easyfatt-mapping";
import { useProjectStore } from "@/stores/project-store";
import { contoTermicoCardState } from "../SeasonalEstimates";
import { useExportGate } from "../ExportChecks";
import { EasyfattMappingsEditor } from "./EasyfattMappings";
import { EasyfattXmlExport } from "./EasyfattXmlExport";
import { useState } from "react";

const money = (cents: number) =>
  (cents / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });

/** Prezzi di listino Ecoclima per SKU, come nell'export Danea. */
function cataloguePrices(project: Project) {
  const prices = new Map<string, number | null>();
  for (const line of calculateEcoclimaBom(project).lines) {
    if (!line.sku || line.unitPriceCents === null) continue;
    prices.set(
      line.sku,
      prices.has(line.sku) && prices.get(line.sku) !== line.unitPriceCents
        ? null
        : line.unitPriceCents,
    );
  }
  return prices;
}

function centsFromText(text: string): number | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const normalized = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : trimmed;
  const value = Number(normalized);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : null;
}

function centsToText(cents: number | null) {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

function QuoteRow({
  row,
  project,
  catalogue,
}: {
  row: MaterialRow;
  project: Project;
  catalogue: number | null;
}) {
  const commit = useProjectStore((state) => state.commit);
  const quoted = quoteLineFor(project, row.mappingKey);
  const defaultDescription = row.compactDescription ?? row.description;
  const effectiveCents =
    quoted?.unitPriceCents !== undefined ? quoted.unitPriceCents : catalogue;
  const [description, setDescription] = useState(
    quoted?.description ?? defaultDescription,
  );
  const [price, setPrice] = useState(centsToText(effectiveCents));
  const parsed = centsFromText(price);
  const unitCents = parsed;
  const total = unitCents === null ? null : unitCents * row.quantity;
  const dirty = !!quoted;
  const save = () =>
    commit((p) =>
      withQuoteLine(p, row.mappingKey, {
        description:
          description.trim() === defaultDescription ? undefined : description,
        unitPriceCents: parsed === effectiveCents ? undefined : parsed,
      }),
    );
  return (
    <tr>
      <td>{row.sku ?? row.supplierCode ?? ""}</td>
      <td>
        <input
          className="preventivo-descrizione"
          aria-label={`Descrizione ${row.description}`}
          value={description}
          maxLength={500}
          onChange={(event) => setDescription(event.target.value)}
          onBlur={save}
        />
      </td>
      <td>{row.quantity}</td>
      <td>{row.unit}</td>
      <td>
        <input
          className="preventivo-prezzo"
          aria-label={`Prezzo unitario ${row.description}`}
          inputMode="decimal"
          value={price}
          placeholder={catalogue === null ? "da quotare" : undefined}
          onChange={(event) => setPrice(event.target.value)}
          onBlur={save}
        />
      </td>
      <td>{total === null ? "—" : money(total)}</td>
      <td>
        {dirty && (
          <button
            type="button"
            className="bottone piccolo tenue"
            onClick={() => {
              setDescription(defaultDescription);
              setPrice(centsToText(catalogue));
              commit((p) => withoutQuoteLine(p, row.mappingKey));
            }}
          >
            Ripristina
          </button>
        )}
      </td>
    </tr>
  );
}

export function EcoclimaBill({ project }: { project: Project }) {
  const [exportError, setExportError] = useState("");
  const gate = useExportGate();
  const commit = useProjectStore((state) => state.commit);
  // Come la stima Conto Termico: con scenari il preventivo è sulla variante
  // attiva; senza variante attiva risolvibile niente stima sull'intero.
  const scenarioState = contoTermicoCardState(project);
  const scopedProject =
    scenarioState.kind === "estimate"
      ? scenarioProject(
          project,
          resolveDossierScenarioId(project, scenarioState.scenarioId),
        )
      : null;
  const bill = scopedProject ? calculateEcoclimaBom(scopedProject) : null;
  function runChecked(
    run: () => void | Promise<void>,
    mappings?: EasyfattMappings,
  ) {
    if (project.projectSettings.exportChecksEnabled === false) {
      void run();
      return;
    }
    gate.request(
      exportIssues(scopedProject ?? project, { scope: "quote", mappings }),
      run,
      () => commit((p) => withExportChecks(p, false)),
    );
  }
  let rows: MaterialRow[] = [];
  let dossierError = "";
  try {
    if (scopedProject) {
      const dossier = buildDossier(scopedProject);
      rows = [...dossier.materials, ...dossier.accessories];
    }
  } catch (error) {
    dossierError =
      error instanceof Error
        ? error.message
        : "Distinta materiali non disponibile.";
  }
  const prices = scopedProject
    ? cataloguePrices(scopedProject)
    : new Map<string, number | null>();
  if (!scopedProject || !bill) {
    return (
      <>
        <section aria-label="Preventivo materiali">
          <h3>Preventivo materiali</h3>
          <p className="nota">
            Seleziona una variante attiva per vedere il preventivo Ecoclima.
          </p>
        </section>
        {gate.dialog}
      </>
    );
  }
  let total = 0;
  let missing = 0;
  for (const row of rows) {
    const quoted = quoteLineFor(project, row.mappingKey)?.unitPriceCents;
    const unit =
      quoted !== undefined
        ? quoted
        : row.sku
          ? (prices.get(row.sku) ?? null)
          : null;
    if (unit === null) missing++;
    else total += Math.round(unit * row.quantity);
  }
  const name =
    project.name.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 100) ||
    "progetto";
  return (
    <>
      <section aria-label="Preventivo materiali">
        <h3>Preventivo materiali</h3>
        <p className="nota">
          Quota il prezzo unitario e la descrizione che andranno in Danea: la
          modifica resta nel progetto. Le righe senza prezzo restano “da
          quotare” e il totale è parziale.
        </p>
        {dossierError && <p role="alert">{dossierError}</p>}
        {!rows.length && !dossierError && (
          <p className="nota">Nessun materiale da quotare nel progetto.</p>
        )}
        <div className="tabella-listino preventivo">
          <table>
            <thead>
              <tr>
                <th>Codice</th>
                <th>Articolo</th>
                <th>Q.tà</th>
                <th>U.M.</th>
                <th>Prezzo unitario</th>
                <th>Totale</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <QuoteRow
                  key={row.mappingKey}
                  row={row}
                  project={project}
                  catalogue={row.sku ? (prices.get(row.sku) ?? null) : null}
                />
              ))}
            </tbody>
          </table>
        </div>
        <p>
          <strong>Totale preventivo: {money(total)}</strong>
          {missing > 0 && (
            <span className="nota"> · {missing} voci da quotare</span>
          )}
        </p>
        <div className="azioni-preventivo">
          <button
            type="button"
            className="bottone piccolo"
            onClick={() =>
              runChecked(() => {
                downloadFile(
                  `${name}-distinta-ecoclima.csv`,
                  new Blob([ecoclimaBomCsv(bill)], {
                    type: "text/csv;charset=utf-8",
                  }),
                );
              })
            }
          >
            Esporta distinta CSV
          </button>
          <button
            type="button"
            className="bottone piccolo"
            onClick={async () => {
              try {
                const mappings = await loadEasyfattMappings();
                runChecked(() => {
                  try {
                    downloadFile(
                      `${name}-preventivo-easyfatt.xlsx`,
                      new Blob([materialsEasyfattXlsx(scopedProject ?? project, mappings)], {
                        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                      }),
                    );
                    setExportError("");
                  } catch {
                    setExportError("Esportazione non riuscita.");
                  }
                }, mappings);
              } catch {
                setExportError(
                  "Esportazione non riuscita: codici condivisi non disponibili.",
                );
              }
            }}
          >
            Esporta Excel per Easyfatt
          </button>
        </div>
        {exportError && <p role="alert">{exportError}</p>}
        <EasyfattXmlExport project={scopedProject ?? project} />
        <EasyfattMappingsEditor project={project} />
        <p className="nota">
          Excel e XML per Danea usano i prezzi e le descrizioni quotati qui. I
          codici gestionali associati restano quelli del pannello sotto; i
          prezzi quotati vincono sul listino. IVA da impostare in Easyfatt.
        </p>
        <details>
          <summary>Come importare il preventivo in Easyfatt</summary>
          <p className="nota">
            Nel preventivo Easyfatt scegli Utilità → Importa righe da
            Excel/OpenOffice/LibreOffice e “Prepara modello vuoto di
            importazione”. Apri l’Excel esportato e copia le righe del foglio
            “Righe preventivo” nelle colonne corrispondenti del modello: codice,
            descrizione, quantità e prezzo unitario. Per gli articoli associati
            usa invece il foglio “Codici Easyfatt”: copia solo codice e
            quantità, lasciando vuoti descrizione e prezzo. Non importare due
            volte le stesse righe. Per i documenti di acquisto, il foglio
            “Codici fornitori” contiene i codici disponibili per tutti gli
            articoli: seleziona solo le righe del fornitore associato al
            documento e copia codice prodotto fornitore e quantità nelle
            rispettive colonne del modello. Mantieni le intestazioni originali
            del modello, salva e importalo. Verifica i codici articolo e imposta
            l’IVA corretta: la colonna “Cod.” è il codice articolo Easyfatt
            (quello caricato a magazzino), non il codice fornitore; le righe
            senza codice vanno associate a mano. Le voci nel foglio “Da
            completare” richiedono verifica prima dell’importazione.
          </p>
          <a
            href="https://help.danea.it/easyfatt/html/Microsoft_Excel.htm"
            target="_blank"
            rel="noreferrer"
          >
            Guida ufficiale Danea
          </a>
        </details>
        <p className="nota">
          Prezzi di catalogo pubblicati dal produttore, senza sconti.{" "}
          {bill.revision
            ? `Listino ${bill.revision}.`
            : "Revisione non indicata."}{" "}
          Trattamento IVA da confermare sulla fonte.
        </p>
      </section>
      {gate.dialog}
    </>
  );
}
