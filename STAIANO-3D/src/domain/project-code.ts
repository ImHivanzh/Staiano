/**
 * Codice umano del progetto, senza dipendenze dal catalogo: lo importano anche
 * il worker di importazione e la migrazione, che devono restare leggeri.
 */
const PROJECT_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const PROJECT_CODE_PATTERN = /^[A-Z0-9-]{4,40}$/;
export const normalizeProjectCode = (value: string) =>
  value.trim().toUpperCase();
const codeYear = (createdAt: string) => {
  const date = new Date(createdAt);
  return Number.isNaN(date.getTime())
    ? new Date().getUTCFullYear()
    : date.getUTCFullYear();
};
/** Codice umano del progetto: ST-{anno}-{6 caratteri}, senza contatori globali. */
export function projectCode(createdAt = new Date().toISOString()): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  let suffix = "";
  for (const byte of bytes)
    suffix += PROJECT_CODE_ALPHABET[byte % PROJECT_CODE_ALPHABET.length];
  return `ST-${codeYear(createdAt)}-${suffix}`;
}
/** Codice stabile per i progetti storici: stesso id, stesso codice a ogni apertura. */
export function projectCodeFromId(
  id: string,
  createdAt = new Date().toISOString(),
): string {
  let hash = 2166136261;
  for (let index = 0; index < id.length; index++)
    hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  let value = hash >>> 0;
  let suffix = "";
  for (let index = 0; index < 6; index++) {
    suffix += PROJECT_CODE_ALPHABET[value % PROJECT_CODE_ALPHABET.length];
    value = Math.floor(value / PROJECT_CODE_ALPHABET.length);
  }
  return `ST-${codeYear(createdAt)}-${suffix}`;
}
export function uniqueProjectCode(taken: Iterable<string> = []): string {
  const used = new Set([...taken].map(normalizeProjectCode).filter(Boolean));
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = projectCode();
    if (!used.has(code)) return code;
  }
  // 20 collisioni casuali non capitano; il suffisso chiude il caso estremo.
  const base = projectCode();
  let suffix = 1;
  let code = `${base}-${suffix}`;
  while (used.has(code)) code = `${base}-${++suffix}`;
  return code;
}
/** `true` se il codice è usato da un progetto diverso da quello corrente. */
export function projectCodeConflict(
  code: string,
  taken: Iterable<string>,
  current: string,
): boolean {
  const normalized = normalizeProjectCode(code);
  const occurrences = [...taken].filter(
    (item) => normalizeProjectCode(item) === normalized,
  ).length;
  // L'elenco contiene i codici dell'archivio: quello del progetto corrente può
  // comparire una volta. Una seconda occorrenza è un altro progetto.
  return occurrences > (normalizeProjectCode(current) === normalized ? 1 : 0);
}
