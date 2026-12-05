import { useEffect, useState } from "react";
import styles from "./PlanImportWizard.module.css";

const activation =
  '$staianoPython312 = py -3.12 -c "import sys; print(sys.executable)"\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File ".\\deploy\\setup-plan-recognizer.ps1" -Python $staianoPython312';
export function PlanAiStatus({
  notes = [],
  enabled = true,
  onToggle,
}: {
  notes?: string[];
  enabled?: boolean;
  onToggle?: (enabled: boolean) => void;
}) {
  if (!enabled)
    return (
      <div className={styles.aiOff} role="group" aria-label="AI planimetria">
        <p className={styles.notice} role="status">
          <strong>AI spenta.</strong> Immagini e PDF non vengono analizzati:
          dopo la scala importi lo sfondo calibrato e segni i muri a mano.
        </p>
        <button
          type="button"
          className="bottone piccolo"
          onClick={() => onToggle?.(true)}
        >
          Accendi AI
        </button>
      </div>
    );
  return <PlanAiStatusOn notes={notes} onToggle={onToggle} />;
}

function PlanAiStatusOn({
  notes,
  onToggle,
}: {
  notes: string[];
  onToggle?: (enabled: boolean) => void;
}) {
  const [status, setStatus] = useState<{
      state: string;
      message: string;
      pythonMissing?: boolean;
    } | null>(null),
    [model, setModel] = useState<boolean | null>(null),
    [loading, setLoading] = useState(false),
    [copied, setCopied] = useState<"idle" | "copied" | "manual">("idle");
  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      fetch("/api/import/reconstruct", {
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw Error();
          setStatus(await response.json());
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setStatus({
              state: "error",
              message:
                "Stato del servizio non disponibile: ripeti la verifica.",
            });
        }),
      fetch("/models/floorplan-unet.onnx", {
        method: "HEAD",
        signal: controller.signal,
      })
        .then((r) => setModel(r.ok))
        .catch(() => {
          if (!controller.signal.aborted) setModel(false);
        }),
    ]);
    return () => controller.abort();
  }, []);
  // Durante la preparazione automatica il server si aggiorna da solo: riprova finché non finisce.
  useEffect(() => {
    if (status?.state !== "preparing") return;
    const timer = setInterval(() => {
      void fetch("/api/import/reconstruct", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((next) => next && setStatus(next))
        .catch(() => {});
    }, 15000);
    return () => clearInterval(timer);
  }, [status?.state]);
  async function check() {
    setLoading(true);
    try {
      const response = await fetch("/api/import/reconstruct?check=1", {
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw Error();
      setStatus(await response.json());
    } catch {
      setStatus({
        state: "error",
        message:
          "Verifica non riuscita. Controlla che Staiano Home Vision sia avviato sul PC server e riprova.",
      });
    } finally {
      setLoading(false);
    }
  }
  // Installa sul PC server solo dopo il clic: poi la preparazione del modello riparte da sola.
  async function installPython() {
    setLoading(true);
    try {
      const response = await fetch(
        "/api/import/reconstruct?action=install-python",
        {
          method: "POST",
          cache: "no-store",
        },
      );
      const result = await response.json();
      setStatus(
        response.ok
          ? result
          : {
              state: "error",
              message: result.message ?? "Installazione non riuscita.",
            },
      );
    } catch {
      setStatus({
        state: "error",
        message:
          "Installazione non avviata. Controlla che Staiano Home Vision sia avviato sul PC server e riprova.",
      });
    } finally {
      setLoading(false);
    }
  }
  const needsPython =
    status?.state !== "preparing" && status?.pythonMissing === true;
  const manualNeeded = status?.state === "unavailable" || needsPython;
  return (
    <>
      {onToggle && (
        <div className={styles.row}>
          <button
            type="button"
            className="bottone piccolo tenue"
            onClick={() => onToggle(false)}
          >
            Spegni AI (segno i muri a mano)
          </button>
        </div>
      )}
      <details
        className={styles.aiStatus}
        data-state={status?.state ?? "checking"}
      >
        <summary>
          <span className={styles.dot} aria-hidden="true" />
          Stato AI ·{" "}
          {status?.state === "ready"
            ? "pronta"
            : status?.state === "preparing"
              ? "in preparazione"
              : status?.state === "installed"
                ? "installata"
                : status?.state === "busy"
                  ? "in uso"
                  : status?.state === "error"
                    ? "verifica non riuscita"
                    : status
                      ? "da attivare"
                      : "controllo…"}
        </summary>
        <p className={styles.notice}>
          L’AI aiuta a riconoscere i muri su immagini e scansioni. Se non è
          pronta puoi importare lo stesso: l’analisi geometrica propone i muri e
          li scegli tu.
        </p>
        <p className={styles.notice}>
          {notes.some((n) => n.includes("Segmentazione AI locale"))
            ? "Rilevamento nel browser: AI locale in uso."
            : model === true
              ? "Rilevamento nel browser: modello AI locale disponibile."
              : model === false
                ? "Rilevamento nel browser: analisi geometrica disponibile; modello AI locale non raggiungibile."
                : "Controllo del modello locale…"}
        </p>
        <p className={styles.notice} role="status">
          {loading
            ? "Verifica di Python e dipendenze AI…"
            : (status?.message ?? "Controllo della ricostruzione avanzata…")}
        </p>
        {status?.state === "preparing" && (
          <p className={styles.notice}>
            Il server sta scaricando il modello: può richiedere diversi minuti.
            La pagina si aggiorna da sola.
          </p>
        )}
        <div className={styles.row}>
          <button
            type="button"
            className="bottone piccolo tenue"
            disabled={loading}
            onClick={() => void check()}
          >
            Verifica AI
          </button>
          {needsPython && (
            <button
              type="button"
              className="bottone piccolo"
              disabled={loading}
              onClick={() => void installPython()}
            >
              Installa Python 3.12 (winget)
            </button>
          )}
        </div>
        {needsPython && (
          <p className={styles.notice}>
            Python 3.12 manca sul PC server. Solo l’amministratore può
            installarlo: il pulsante avvia winget sul server, non su questo
            dispositivo.
          </p>
        )}
        {status?.state !== "preparing" && (
          <details className={styles.analysisOptions} open={manualNeeded}>
            <summary>Attivazione manuale (per l’amministratore)</summary>
            <p className={styles.notice}>
              Di norma il server prepara da solo la ricostruzione avanzata e, se
              il modello cambia, sostituisce quello vecchio. Questi passaggi
              servono solo se la preparazione automatica non riesce.
            </p>
            <ol className={styles.notice}>
              <li>
                Sul PC che esegue Staiano Home Vision installa Python 3.12. Su
                iPad il riconoscitore avanzato usa quel PC.
              </li>
              <li>
                Apri PowerShell nella cartella del server contenente{" "}
                <code>deploy</code> ed esegui il comando seguente. La procedura
                prepara il runtime e scarica modello e dipendenze locali
                (diversi GB). Con il programma EXE, la cartella è{" "}
                <code>runtime</code> accanto all’eseguibile.
              </li>
              <li>
                Torna qui e premi Verifica AI. Il riconoscitore parte su
                richiesta: non occorre avviare un servizio Windows separato.
              </li>
            </ol>
            <pre className={styles.aiCommand}>{activation}</pre>
            <button
              type="button"
              className="bottone piccolo tenue"
              onClick={() => {
                void (async () => {
                  try {
                    await navigator.clipboard.writeText(activation);
                    setCopied("copied");
                  } catch {
                    setCopied("manual");
                  }
                })();
              }}
            >
              {copied === "copied"
                ? "Comando copiato"
                : copied === "manual"
                  ? "Seleziona e copia il comando qui sopra"
                  : "Copia comando di attivazione"}
            </button>
          </details>
        )}
      </details>
    </>
  );
}
