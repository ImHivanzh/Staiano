"use client";
import { useState } from "react";
import type { Project } from "@/schemas/project";
import { materialsEasyfattXml } from "@/services/export/materials-easyfatt";
import { exportIssues } from "@/services/export/checks";
import { loadEasyfattMappings } from "@/services/export/easyfatt-mappings";
import { downloadFile } from "@/services/project/format";
import { withExportChecks } from "@/domain/project-commands";
import { useProjectStore } from "@/stores/project-store";
import { useExportGate } from "../ExportChecks";

export function EasyfattXmlExport({
  project,
  disabled = false,
}: {
  project: Project;
  disabled?: boolean;
}) {
  const [customer, setCustomer] = useState("");
  const [customerCode, setCustomerCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const gate = useExportGate();
  const commit = useProjectStore((state) => state.commit);
  // I metri dei flessibili sono una stima: di default non entrano nel
  // preventivo Easyfatt, si aggiungono solo se richiesti.
  const [omitDucts, setOmitDucts] = useState(true);
  async function exportXml() {
    if (!customer.trim() && !customerCode.trim()) {
      setError(
        "Inserisci il codice cliente Easyfatt oppure il nome del cliente.",
      );
      return;
    }
    try {
      const mappings = await loadEasyfattMappings();
      const run = () => {
        setBusy(true);
        try {
          const now = new Date();
          const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
          const xml = materialsEasyfattXml(
            project,
            mappings,
            customer,
            date,
            customerCode,
            { omitDucts },
          );
          const name =
            project.name.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(0, 100) ||
            "progetto";
          downloadFile(
            `${name}-preventivo-easyfatt.xml`,
            new Blob([xml], { type: "application/xml;charset=utf-8" }),
          );
          setError("");
        } catch (cause) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Esportazione XML non riuscita.",
          );
        } finally {
          setBusy(false);
        }
      };
      if (project.projectSettings.exportChecksEnabled === false) {
        run();
        return;
      }
      gate.request(
        exportIssues(project, { scope: "quote", mappings }),
        run,
        () => commit((p) => withExportChecks(p, false)),
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Esportazione XML non riuscita.",
      );
    }
  }
  return (
    <>
      <details className="easyfatt-xml">
        <summary>Preventivo Easyfatt · XML</summary>
        <label>
          Codice cliente Easyfatt{" "}
          <input
            value={customerCode}
            maxLength={100}
            placeholder="es. 125 (dall’anagrafica Easyfatt)"
            onChange={(event) => setCustomerCode(event.target.value)}
          />
        </label>
        <label>
          Cliente per preventivo XML{" "}
          {customerCode.trim() && "(non serve con il codice)"}
          <input
            value={customer}
            disabled={!!customerCode.trim()}
            maxLength={150}
            placeholder="Nome o ragione sociale"
            onChange={(event) => setCustomer(event.target.value)}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={omitDucts}
            onChange={(event) => setOmitDucts(event.target.checked)}
          />{" "}
          Ometti i tubi flessibili
        </label>
        <button
          type="button"
          className="bottone tenue piccolo"
          disabled={disabled || busy}
          onClick={() => void exportXml()}
        >
          Materiali per Danea Easyfatt · XML
        </button>
        {error && <p role="alert">{error}</p>}
        <p className="nota">
          L’XML crea un nuovo preventivo. In Easyfatt usa Documenti → Utilità →
          Importa documenti Easyfatt-XML; verifica cliente, prezzi e IVA. Il
          codice cliente è il numero dell’anagrafica Easyfatt: se lo inserisci
          il nome non serve e il preventivo si collega a quel cliente già
          esistente; se lo lasci vuoto Easyfatt potrebbe proporre una nuova
          anagrafica. Easyfatt collega ogni riga al prodotto per il codice
          articolo (Code): associa in «Codici Easyfatt condivisi» il codice con
          cui l’articolo è caricato a magazzino. Il codice fornitore di catalogo
          resta separato e non sostituisce il codice articolo; senza
          associazione la riga va collegata a mano.
        </p>
      </details>
      {gate.dialog}
    </>
  );
}
