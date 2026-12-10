// Dataset generato da Allegato A DPR 412/93 (zone climatiche dei comuni):
// sorgente https://raw.githubusercontent.com/ferdi2005/gradigiorno/master/tabella.csv,
// scaricata il 2026-12-10 (8105 righe; deduplica per provincia+nome -> 8104).
// `comuni.json` contiene solo {nome, provincia, zona}; il CSV non e' in Git.

export type ComuneInfo = {
  nome: string;
  provincia: string;
  zona: string;
};

let caricati: Promise<ComuneInfo[]> | undefined;

/** Carica il dataset con import dinamico: chunk lazy nel bundle standalone/EXE. */
export function loadComuni(): Promise<ComuneInfo[]> {
  caricati ??= import("./comuni.json")
    .then((mod) => mod.default as ComuneInfo[])
    .catch((err) => {
      caricati = undefined;
      throw err;
    });
  return caricati;
}

/** Chiave di confronto: maiuscole, accenti rimossi, apostrofi/spazi ignorati. */
function chiave(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘`´]/g, "'")
    .toUpperCase()
    .replace(/'/g, "")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/ /g, "");
}

/**
 * Cerca per nome (prefisso o substring, senza distinzione di maiuscole,
 * accenti, apostrofi e spazi) e opzionalmente per sigla di provincia
 * digitata (es. "roma rm", "rm roma", "na"). Prefissi prima dei substring;
 * dentro ogni gruppo ordine per nome, poi provincia. Max `limite` risultati.
 */
export function cercaComuni(
  lista: ComuneInfo[],
  query: string,
  limite = 8,
): ComuneInfo[] {
  const grezza = query
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘`´]/g, "'")
    .toUpperCase()
    .replace(/'/g, "")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!grezza) return [];
  const tokens = grezza.split(" ");
  const province = new Set(lista.map((c) => c.provincia.toUpperCase()));
  let sigla: string | undefined;
  const indiceSigla = tokens.findIndex(
    (token) => token.length === 2 && province.has(token),
  );
  let nomeQuery = grezza;
  if (indiceSigla >= 0) {
    sigla = tokens[indiceSigla];
    nomeQuery = tokens.filter((_, i) => i !== indiceSigla).join(" ");
  }
  const pool = sigla
    ? lista.filter((c) => c.provincia.toUpperCase() === sigla)
    : lista;
  const chiaveNome = chiave(nomeQuery);
  const perNome = (a: ComuneInfo, b: ComuneInfo) =>
    a.nome.localeCompare(b.nome, "it") ||
    a.provincia.localeCompare(b.provincia, "it");
  if (!chiaveNome) return [...pool].sort(perNome).slice(0, limite);
  const prefissi: ComuneInfo[] = [];
  const sottostringhe: ComuneInfo[] = [];
  for (const comune of pool) {
    const k = chiave(comune.nome);
    if (k.startsWith(chiaveNome)) prefissi.push(comune);
    else if (k.includes(chiaveNome)) sottostringhe.push(comune);
  }
  return [...prefissi.sort(perNome), ...sottostringhe.sort(perNome)].slice(
    0,
    limite,
  );
}
