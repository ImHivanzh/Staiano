import { validateProject } from "@/domain/validation";
import { calculateEcoclimaBom } from "@/domain/air-terminals/commercial-bom";
import type { EasyfattMappings } from "@/domain/catalogs/easyfatt-mapping";
import type { Project } from "@/schemas/project";
import { materialsEasyfattRows } from "./materials-easyfatt";

export type ExportIssue = {
  id: string;
  severity: "error" | "warning";
  message: string;
};

/**
 * `technical` ripete i controlli del progetto; `quote` aggiunge prezzi,
 * quantità e codici delle stesse righe che escono verso Danea.
 */
export type ExportScope = "technical" | "quote";

const euros = (cents: number) =>
  (cents / 100).toLocaleString("it-IT", { style: "currency", currency: "EUR" });

/** Controllo da mostrare prima dell'esportazione. Gli errori si possono ignorare. */
export function exportIssues(
  project: Project,
  options: { scope: ExportScope; mappings?: EasyfattMappings } = {
    scope: "technical",
  },
): ExportIssue[] {
  const issues: ExportIssue[] = [];
  for (const [index, check] of validateProject(project).entries()) {
    if (check.status === "valid") continue;
    issues.push({
      id: `check:${check.code}:${check.entityId ?? ""}:${index}`,
      severity: check.status === "invalid" ? "error" : "warning",
      message: check.message,
    });
  }
  if (options.scope === "quote")
    issues.push(...quoteIssues(project, options.mappings));
  return issues;
}

function quoteIssues(
  project: Project,
  mappings: EasyfattMappings | undefined,
): ExportIssue[] {
  const issues: ExportIssue[] = [];
  const quoteKeys = new Set<string>();
  for (const line of project.quoteLines ?? []) {
    if (quoteKeys.has(line.key))
      issues.push({
        id: `quote-duplicate:${line.key}:${quoteKeys.size}`,
        severity: "error",
        message: `Quotazione duplicata per ${line.key}: nel preventivo vince la prima riga.`,
      });
    quoteKeys.add(line.key);
  }
  const listPrices = new Map<string, number>();
  for (const line of calculateEcoclimaBom(project).lines) {
    if (line.sku && line.unitPriceCents !== null) {
      const previous = listPrices.get(line.sku);
      if (previous === undefined) listPrices.set(line.sku, line.unitPriceCents);
      else if (previous !== line.unitPriceCents)
        issues.push({
          id: `price-conflict:${line.id}:${line.sku}`,
          severity: "error",
          message: `${line.sku}: due prezzi di listino diversi (${euros(previous)} e ${euros(line.unitPriceCents)}). Verifica il listino Ecoclima.`,
        });
      if (line.unitPriceCents === 0)
        issues.push({
          id: `price-zero:${line.id}:${line.sku}`,
          severity: "error",
          message: `${line.sku}: prezzo di listino a zero.`,
        });
    }
    if (line.quantity === null || !(line.quantity > 0))
      issues.push({
        id: `bom-quantity:${line.id}`,
        severity: "error",
        message: `${line.sku ?? line.label}: quantità ${line.quantity === null ? "da verificare" : line.quantity}.`,
      });
    // Senza i codici Easyfatt la distinta resta l'unica lettura dei prezzi.
    if (
      !mappings &&
      line.sku &&
      line.unitPriceCents === null &&
      line.quantity !== null &&
      line.quantity > 0
    )
      issues.push({
        id: `bom-price:${line.id}:${line.sku}`,
        severity: "error",
        message: `${line.sku}: ${line.label} senza prezzo di listino.`,
      });
  }
  if (!mappings) return issues;
  // Le righe sono le stesse del file Excel/XML: niente controlli su dati diversi.
  let easyfattPrices = 0;
  for (const row of materialsEasyfattRows(project, mappings)) {
    if (!row.key) continue;
    const description = String(row.cells[1] ?? "Riga");
    const quantity = row.cells[2];
    const price = row.cells[3];
    if (typeof quantity === "number" && !(quantity > 0))
      issues.push({
        id: `quantity:${row.key}`,
        severity: "error",
        message: `${description}: quantità ${quantity}.`,
      });
    if (typeof price === "number" && price === 0)
      issues.push({
        id: `price-zero:${row.key}`,
        severity: "error",
        message: `${description}: prezzo unitario a zero.`,
      });
    if (row.missingPrice)
      issues.push({
        id: `price:${row.key}`,
        severity: "error",
        message: `${description}: prezzo mancante (da quotare).`,
      });
    if (row.priceInEasyfatt) easyfattPrices++;
    if (row.missingCode)
      issues.push({
        id: `code:${row.key}`,
        severity: "warning",
        message: `${description}: codice articolo Easyfatt non associato.`,
      });
  }
  if (easyfattPrices)
    issues.push({
      id: "price-easyfatt",
      severity: "warning",
      message: `${easyfattPrices} righe prendono il prezzo dalla scheda articolo Easyfatt: verifica che siano già quotate a magazzino.`,
    });
  return issues;
}
