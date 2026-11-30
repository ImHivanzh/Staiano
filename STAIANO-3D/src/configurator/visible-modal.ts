/**
 * Un `<dialog open>` nascosto (per esempio l'importazione planimetria chiusa
 * via CSS) non deve bloccare le scorciatoie della pianta. Conta solo un dialogo
 * che l'utente vede davvero.
 */
export function hasVisibleModal(): boolean {
  for (const element of document.querySelectorAll<HTMLElement>(
    'dialog[open],[role="dialog"][aria-modal="true"]',
  )) {
    const style = getComputedStyle(element);
    if (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      element.getClientRects().length > 0
    )
      return true;
  }
  return false;
}
