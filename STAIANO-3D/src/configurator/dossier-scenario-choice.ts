const DOSSIER_SCENARIO_PREFIXES = ["finale:", "attivo:", "scenario:"] as const;

/** Prefisso noto della scelta dossier, o null per `auto` e id plain legacy. */
export function dossierScenarioChoicePrefix(choice: string): string | null {
  for (const prefix of DOSSIER_SCENARIO_PREFIXES)
    if (choice.startsWith(prefix)) return prefix;
  return null;
}

/** Id scenario della scelta dossier (null per `auto`): mai split generico su ":". */
export function dossierScenarioChoiceId(choice: string): string | null {
  if (choice === "auto") return null;
  const prefix = dossierScenarioChoicePrefix(choice);
  return prefix ? choice.slice(prefix.length) : choice;
}

/**
 * Valore effettivo della select «Scenario dossier»: deve esistere sempre
 * tra le options (auto, finale:/attivo: correnti, scenario:<id>).
 * Scelta stale di ruolo — `finale:<idA>` dopo che il finale è diventato B,
 * o `attivo:<idA>` dopo che l'attivo è cambiato — ricade su
 * `scenario:<id corrente del ruolo>`; se il ruolo non è più assegnato o
 * lo scenario non esiste più, ricade su `auto`. Mai un value assente dalle
 * options (select vuota con PDF sullo scenario sbagliato).
 */
export function dossierScenarioChoiceEffectiveValue(
  choice: string,
  scenarios: readonly { id: string }[],
  finalScenarioId: string | null | undefined,
  activeScenarioId: string | null | undefined,
): string {
  const targetId = dossierScenarioChoiceId(choice);
  if (targetId === null) return choice;
  const prefix = dossierScenarioChoicePrefix(choice);
  const exists = (id: string | null | undefined) =>
    !!id && scenarios.some((scenario) => scenario.id === id);
  if (prefix === "finale:" || prefix === "attivo:") {
    const currentId = prefix === "finale:" ? finalScenarioId : activeScenarioId;
    if (exists(currentId))
      return targetId === currentId ? choice : `scenario:${currentId}`;
    return "auto";
  }
  return exists(targetId)
    ? prefix
      ? choice
      : `scenario:${targetId}`
    : "auto";
}
