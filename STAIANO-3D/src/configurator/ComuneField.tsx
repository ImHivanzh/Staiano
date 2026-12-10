"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { cercaComuni, loadComuni, type ComuneInfo } from "@/domain/comuni";

/**
 * Campo comune con suggerimenti dal dataset zone climatiche.
 * Testo libero non scelto dall'elenco = nessuna selezione (onSelect(null));
 * campo vuoto = nessun comune.
 */
export function ComuneField({
  initial,
  onSelect,
  label = "Comune",
}: {
  /** Comune gia' salvato nel progetto, mostrato senza toccare il campo. */
  initial?: { comune?: string; provincia?: string } | null;
  onSelect: (info: ComuneInfo | null) => void;
  label?: string;
}) {
  const [testo, setTesto] = useState(() =>
    initial?.comune
      ? initial.provincia
        ? `${initial.comune} (${initial.provincia})`
        : initial.comune
      : "",
  );
  const [lista, setLista] = useState<ComuneInfo[]>([]);
  const [aperto, setAperto] = useState(false);
  const [attivo, setAttivo] = useState(0);
  const [selezionato, setSelezionato] = useState<ComuneInfo | null>(() =>
    initial?.comune
      ? {
          nome: initial.comune,
          provincia: initial.provincia ?? "",
          zona: "",
        }
      : null,
  );
  const avvolgitore = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    loadComuni()
      .then((caricata) => {
        if (vivo) setLista(caricata);
      })
      .catch(() => {
        // Dataset non disponibile: il campo resta testo libero, nessuna zona.
      });
    return () => {
      vivo = false;
    };
  }, []);

  const suggerimenti = useMemo(
    () =>
      aperto && testo.trim()
        ? cercaComuni(lista, testo.replace(/\s*\([A-Za-z]{2}\)\s*$/, ""), 8)
        : [],
    [aperto, lista, testo],
  );

  const seleziona = (info: ComuneInfo) => {
    setSelezionato(info);
    setTesto(`${info.nome} (${info.provincia})`);
    setAperto(false);
    onSelect(info);
  };

  return (
    <label className="campo comune-campo">
      <span>{label}</span>
      <div
        className="comune-field"
        ref={avvolgitore}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget))
            setAperto(false);
        }}
      >
        <input
          type="text"
          value={testo}
          maxLength={80}
          autoComplete="off"
          placeholder="Cerca il comune"
          onFocus={() => {
            if (testo.trim()) setAperto(true);
          }}
          onChange={(event) => {
            const valore = event.target.value;
            setTesto(valore);
            setSelezionato(null);
            setAttivo(0);
            setAperto(true);
            onSelect(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setAperto(false);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              setAperto(true);
              setAttivo((i) =>
                Math.min(i + 1, Math.max(0, suggerimenti.length - 1)),
              );
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setAttivo((i) => Math.max(i - 1, 0));
            } else if (event.key === "Enter" && aperto && suggerimenti[attivo]) {
              event.preventDefault();
              seleziona(suggerimenti[attivo]);
            }
          }}
        />
        {aperto && suggerimenti.length > 0 && (
          <div className="comune-suggerimenti" role="listbox">
            {suggerimenti.map((info, indice) => (
              <button
                key={`${info.provincia}-${info.nome}`}
                type="button"
                role="option"
                aria-selected={indice === attivo}
                className={`comune-suggerimento${indice === attivo ? " attivo" : ""}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  seleziona(info);
                }}
                onMouseEnter={() => setAttivo(indice)}
              >
                {info.nome} ({info.provincia}) · Zona {info.zona}
              </button>
            ))}
          </div>
        )}
      </div>
      {testo.trim() && !selezionato && (
        <small className="nota comune-hint">
          scegli dall'elenco per la zona climatica automatica
        </small>
      )}
    </label>
  );
}
