import { formatNumber } from "@/utils/format";

/**
 * Messaggio del pallino «da aggiornare» sulle bocchette, oppure `undefined`
 * quando non c'è niente da segnalare.
 *
 * Il pallino segnala solo la portata che **manca**: una bocchetta che copre la
 * portata della macchina non è un problema, e nemmeno una che la supera.
 * È la stessa regola dei controlli di dominio: `returnAirflow` è valido quando
 * la ripresa installata è `>=` la portata della macchina e `supplyAirflow`
 * quando la mandata disponibile è `>=` il fabbisogno dell'ambiente. Segnalare
 * l'eccesso dipingeva ogni bocchetta di giallo in qualsiasi progetto reale,
 * dove le taglie si scelgono anche per rumore e velocità.
 *
 * La soglia di 1 m³/h assorbe le somme in virgola mobile delle portate.
 */
export function terminalUpdateAlert(remainingM3h: number): string | undefined {
  return remainingM3h >= 1
    ? `Mancano ${formatNumber(remainingM3h, 0)} m³/h: aggiorna le bocchette`
    : undefined;
}
