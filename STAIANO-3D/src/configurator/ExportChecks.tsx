"use client";
import { useState } from "react";
import type { ExportIssue } from "@/services/export/checks";

/** Riepilogo leggibile prima di scrivere un file: gli errori si possono ignorare. */
export function ExportChecksDialog({
  issues,
  onCancel,
  onProceed,
}: {
  issues: ExportIssue[];
  onCancel: () => void;
  onProceed: (remember: boolean) => void;
}) {
  const [remember, setRemember] = useState(false);
  const errors = issues.filter((issue) => issue.severity === "error");
  const warnings = issues.filter((issue) => issue.severity === "warning");
  return (
    <div className="sfondo-dialogo">
      <section
        className="dialogo controlli-esportazione"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-checks-title"
        data-testid="controlli-esportazione"
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          onCancel();
        }}
      >
        <div className="testata-dialogo">
          <div>
            <span className="occhiello">Prima dell’esportazione</span>
            <h2 id="export-checks-title">
              {errors.length ? "Controlli da correggere" : "Controlli del file"}
            </h2>
          </div>
          <button
            type="button"
            className="bottone tenue"
            aria-label="Chiudi controlli"
            onClick={onCancel}
          >
            ×
          </button>
        </div>
        <p className="nota">
          {errors.length
            ? `${errors.length} ${errors.length === 1 ? "errore" : "errori"} e ${warnings.length} ${warnings.length === 1 ? "avviso" : "avvisi"}. Puoi correggere il progetto oppure esportare lo stesso.`
            : `${warnings.length} ${warnings.length === 1 ? "avviso" : "avvisi"}. Puoi correggere il progetto oppure esportare lo stesso.`}
        </p>
        <ul className="elenco-controlli">
          {[...errors, ...warnings].map((issue) => (
            <li
              key={issue.id}
              className={
                issue.severity === "error" ? "controllo-errore" : undefined
              }
            >
              {issue.message}
            </li>
          ))}
        </ul>
        <label className="opzione-render-pdf controllo-ricorda">
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
          />
          Non chiedere più per questo progetto
        </label>
        <div className="azioni">
          <button type="button" className="bottone tenue" onClick={onCancel}>
            Annulla
          </button>
          <button
            type="button"
            className={errors.length ? "bottone chiara" : "bottone pieno"}
            onClick={() => onProceed(remember)}
          >
            {errors.length ? "Esporta comunque" : "Esporta"}
          </button>
        </div>
      </section>
    </div>
  );
}

/**
 * Blocca un attimo l'esportazione per mostrare i controlli. Senza segnalazioni
 * il file parte subito, come prima.
 */
export function useExportGate() {
  const [pending, setPending] = useState<{
    issues: ExportIssue[];
    run: () => void | Promise<void>;
    remember?: () => void;
  } | null>(null);
  function request(
    issues: ExportIssue[],
    run: () => void | Promise<void>,
    remember?: () => void,
  ) {
    if (!issues.length) {
      void run();
      return;
    }
    setPending({ issues, run, remember });
  }
  const dialog = pending ? (
    <ExportChecksDialog
      issues={pending.issues}
      onCancel={() => setPending(null)}
      onProceed={(remember) => {
        if (remember) pending.remember?.();
        const run = pending.run;
        setPending(null);
        void run();
      }}
    />
  ) : null;
  return { request, dialog };
}
