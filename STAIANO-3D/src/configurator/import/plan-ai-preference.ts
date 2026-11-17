const KEY = "staiano-plan-ai-off";

/** L'AI è accesa salvo scelta contraria dell'operatore su questo dispositivo. */
export function readPlanAiEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "1";
  } catch {
    return true;
  }
}

export function writePlanAiEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "1");
  } catch {
    // Senza storage la scelta vale solo per questa apertura.
  }
}
