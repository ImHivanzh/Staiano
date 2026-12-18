import { airTerminalFaceWidthMm } from "@/domain/air-terminals/geometry";
import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb as pdfRgb,
  type PDFPage,
  type PDFFont,
  PDFString,
} from "pdf-lib";
import QRCode from "qrcode";
import { DOSSIER_GUIDE_URL, dossierGuideLink } from "./dossier-guide";
import type { Project, Point } from "@/schemas/project";
import { buildDossier, technicalNoteFor } from "./dossier";
import { hvacProductAtVersion } from "@/domain/catalogs/hvac";
import { ductedRoomAllocation } from "@/domain/ducted/apply";
import { machineLoadDivisor } from "@/domain/ducted/machine";
import { calculateEcoclimaBom } from "@/domain/air-terminals/commercial-bom";
import {
  calculatePlenum,
  calculateSupplyPlenum,
  PLENUM_SOURCES,
} from "@/domain/ducted/plenum";
import {
  splitCombinationAtVersion,
  splitIndoorAtVersion,
} from "@/domain/catalogs/splits";
import { vrvIndoorAtVersion, vrvOutdoorAtVersion } from "@/domain/catalogs/vrv";
import type { ProjectPanorama } from "@/services/render3d/export";
import {
  machineAssemblyDrawing,
  plenumTechnicalDrawing,
} from "@/domain/ducted/technical-view";
import { plenumSheets } from "./plenums";
import { roomMeasuredSides } from "@/domain/geometry/dimensions";
import { ductLength, ductRoute } from "@/domain/ducted/routes";
import { placedPlenumGeometry } from "@/domain/ducted/placement";
import { flexibleDuctMetersByRoom } from "./duct-lengths";
import {
  fanCoilMaximumPoint,
  fanCoilProductAtVersion,
  fanCoilControlAtVersion,
  controllerBoardFor,
} from "@/domain/catalogs/fan-coils";
import {
  heatPumpProductAtVersion,
  heatPumpCapacity,
} from "@/domain/catalogs/heat-pumps";
import { btuSize, wattsToBtuh } from "@/domain/thermal/calculate";
import { roomLabelPointAvoiding } from "@/domain/geometry/room-label";
import { pointInPolygon } from "@/domain/geometry/primitives";

export type DossierRenderOptions = {
  variant?: "complete" | "summary" | "plenums";
  monochrome?: boolean;
  includePrices?: boolean;
  scenarioId?: string | null;
  logoSvg?: string;
  generatedAt?: Date;
  renderImages?: readonly ProjectPanorama[];
};

const formatters = new Map<number, Intl.NumberFormat>();
const n = (v: number, decimals = 2) => {
  let formatter = formatters.get(decimals);
  if (!formatter)
    formatters.set(
      decimals,
      (formatter = new Intl.NumberFormat("it-IT", {
        maximumFractionDigits: decimals,
      })),
    );
  return formatter.format(v);
};
// Le quantita restano leggibili: unita al singolare e pezzi raggruppati a parte.
const singular: Record<string, string> = {
    batterie: "batteria",
    elementi: "elemento",
    pezzi: "pezzo",
    sistemi: "sistema",
  },
  unitLabel = (count: number, unit: string) =>
    count === 1 ? (singular[unit] ?? unit) : unit,
  quantityText = (row: {
    quantity: number;
    unit: string;
    pieces: number;
    pieceUnit?: string;
  }) =>
    `${n(row.quantity, 0)} ${unitLabel(row.quantity, row.unit)}${
      row.pieces > 1 && row.pieceUnit
        ? ` (${n(row.pieces, 0)} ${unitLabel(row.pieces, row.pieceUnit)})`
        : ""
    }`;
// Helvetica is WinAnsi. Keep technical notation readable and user names safe.
const safe = (s: string) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\r?\n/g, " / ")
    .replaceAll("ΔT", "DT")
    .replaceAll("≤", "<=")
    .replaceAll("≥", ">=")
    .replaceAll("→", "->")
    .replace(/[\u2010-\u2015]/g, "-")
    .replace(/[^\u0020-\u007e\u00a0-\u00ff\u20ac]/g, "?");

export type StatusToneKind = "ok" | "deficit" | "warning" | "error" | "pending";

const statusPhrases: [StatusToneKind, RegExp][] = [
  ["deficit", /DEFICIT/],
  ["warning", /AVVISO|WARNING/],
  ["error", /ERRORE|NON VALIDABILE/],
  // Pending prima di ok: "non verificata" finisce con "verificata".
  [
    "pending",
    /NON VERIFICATO|NON VERIFICATA|NON VERIFICABILE|NON VERIFICABILI|DA VERIFICARE|DA COMPLETARE|DA QUOTARE|OLTRE CRITERIO|NON PUBBLICATO|NON PUBBLICATA|NON DOCUMENTATO|NON DOCUMENTATA|N\.D\.|NON SCELTO|NON SCELTA|NON COLLEGATO|PROPOSTO/,
  ],
  [
    "ok",
    /OK|SUFFICIENTE|VERIFICATA|VERIFICATO|DOCUMENTATO|DOCUMENTATA|CONFORME|ENTRO CRITERIO|PUBBLICATO|PUBBLICATA/,
  ],
];

/**
 * Tono di un singolo segmento (pezzo di cella separato da ";"): la frase di
 * stato deve chiudere il segmento, con al più 3 parole descrittive davanti
 * ("Punto documentato", "profondità non pubblicata").
 */
export function statusSegmentTone(segment: string): StatusToneKind | null {
  const seg = segment.trim().replace(/\.$/, "").trim();
  if (!seg) return null;
  for (const [kind, phrase] of statusPhrases) {
    const match = new RegExp(String.raw`(?:^|\s)(${phrase.source})\.?$`, "i").exec(
      seg,
    );
    if (!match) continue;
    const prefix = seg.slice(0, match.index).trim();
    if (prefix && prefix.split(/\s+/).length > 3) continue;
    return kind;
  }
  return null;
}

/**
 * Tono dell'intera cella: segmento unico di stato, oppure ultimo segmento di
 * stato con prefisso numerico (velocità/margine). Le celle descrittive
 * composte non vengono tinte per intero.
 */
export function statusCellTone(value: string): StatusToneKind | null {
  const segments = value
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!segments.length) return null;
  if (segments.length === 1) return statusSegmentTone(segments[0]);
  const last = statusSegmentTone(segments[segments.length - 1]);
  if (!last) return null;
  const head = segments.slice(0, -1).join("; ").trim();
  // Solo prefisso numerico puro (velocità/margine in due segmenti): le celle
  // descrittive con misure dentro ("quota 2,7 m; …; plenum non collegato")
  // restano senza tono intero.
  const numericHead =
    segments.length === 2 &&
    /^[+\\-−]?[\d.,]+\s*(m\/s|mm|m)$/i.test(head);
  return numericHead ? last : null;
}

export async function renderDossierPdf(
  project: Project,
  options: DossierRenderOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const data = buildDossier(project, { scenarioId: options.scenarioId }),
    p = data.project;
  const isSummary = options.variant === "summary";
  const isPlenums = options.variant === "plenums";
  const rgb = (r: number, g: number, b: number) => {
    const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return options.monochrome ? pdfRgb(gray, gray, gray) : pdfRgb(r, g, b);
  };
  const navy = rgb(0.094, 0.196, 0.286),
    blue = rgb(0.212, 0.353, 0.659),
    cyan = rgb(0.412, 0.792, 0.98),
    green = rgb(0.184, 0.49, 0.235),
    // Ripresa ambra (#c29a52): il verde resta solo a statusTone/strip/copertina.
    returnTone = rgb(0.761, 0.604, 0.322),
    amber = rgb(0.706, 0.325, 0.035),
    red = rgb(0.776, 0.157, 0.157),
    ink = navy,
    muted = rgb(0.318, 0.4, 0.475),
    faint = rgb(0.38, 0.459, 0.537),
    line = rgb(0.875, 0.902, 0.929),
    lineStrong = rgb(0.729, 0.784, 0.839),
    pale = rgb(0.941, 0.961, 0.98),
    paper2 = rgb(0.957, 0.969, 0.98),
    white = rgb(1, 1, 1),
    navText = options.monochrome ? ink : rgb(0.733, 0.812, 0.875),
    band = options.monochrome ? paper2 : navy,
    bandText = options.monochrome ? ink : white;
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const date = options.generatedAt ?? new Date();
  const guideUrl = isPlenums
    ? DOSSIER_GUIDE_URL
    : await dossierGuideLink(
        data,
        options.variant === "summary" ? "summary" : "complete",
        date,
      );
  const qr = QRCode.create(guideUrl, { errorCorrectionLevel: "M" });
  const variantLabel = isPlenums
    ? "Plenum mandata e ripresa"
    : options.variant === "summary"
      ? "Dossier sintetico"
      : "Dossier tecnico";
  doc.setTitle(
    isPlenums
      ? `Plenum di mandata e ripresa - ${p.name}`
      : `Dossier ${options.variant === "summary" ? "sintetico" : "tecnico"}${options.monochrome ? " - bianco e nero" : ""} - ${p.name}`,
  );
  doc.setAuthor("Staiano Point");
  doc.setSubject(
    p.projectSettings.thermalMethod === "uni12831-beta"
      ? "Configurazione HVAC e dimensionamento UNI 12831 semplificato (beta)"
      : "Configurazione HVAC e dimensionamento convenzionale",
  );
  doc.setCreationDate(date);
  let page!: PDFPage,
    coverPage: PDFPage | null = null,
    sectionTitle = "",
    y = 0;
  const margin = 46,
    width = 595.28,
    height = 841.89,
    usable = width - margin * 2;
  const txt = (
    s: string,
    x: number,
    yy: number,
    size = 10,
    f: PDFFont = font,
    color = ink,
  ) => page.drawText(safe(s), { x, y: yy, size, font: f, color });
  const centered = (
    s: string,
    centerX: number,
    yy: number,
    size = 10,
    f: PDFFont = font,
    color = ink,
  ) =>
    txt(
      s,
      centerX - f.widthOfTextAtSize(safe(s), size) / 2,
      yy,
      size,
      f,
      color,
    );
  const wrap = (s: string, max: number, size: number, f = font) => {
    const lines: string[] = [];
    let line = "";
    for (const word of safe(s).split(/\s+/)) {
      if (f.widthOfTextAtSize((line ? line + " " : "") + word, size) <= max) {
        line += (line ? " " : "") + word;
        continue;
      }
      if (line) {
        lines.push(line);
        line = "";
      }
      if (f.widthOfTextAtSize(word, size) <= max) {
        line = word;
        continue;
      }
      for (const ch of word) {
        if (f.widthOfTextAtSize(line + ch, size) > max) {
          lines.push(line);
          line = "";
        }
        line += ch;
      }
    }
    if (line) lines.push(line);
    return lines.length ? lines : [""];
  };
  const trackedWidth = (
    s: string,
    size: number,
    f: PDFFont,
    spacing: number,
  ) => {
    const gap = Math.min(spacing, 0.8);
    return [...safe(s)].reduce(
      (sum, ch, index) =>
        sum + f.widthOfTextAtSize(ch, size) + (index ? gap : 0),
      0,
    );
  };
  const tracked = (
    s: string,
    x: number,
    yy: number,
    size: number,
    f: PDFFont,
    color: ReturnType<typeof rgb>,
    spacing = 1.2,
  ) => {
    let cursor = x;
    // Oltre ~0,8pt l'estrazione testo separa le lettere: teniamo la spaziatura leggibile.
    const gap = Math.min(spacing, 0.8);
    for (const ch of [...safe(s)]) {
      txt(ch, cursor, yy, size, f, color);
      cursor += f.widthOfTextAtSize(ch, size) + gap;
    }
  };
  const toneStyle = (kind: StatusToneKind | null) =>
    kind === "ok"
      ? { color: green, strong: true }
      : kind === "deficit" || kind === "error"
        ? { color: red, strong: true }
        : kind === "warning"
          ? { color: amber, strong: true }
          : kind === "pending"
            ? { color: amber, strong: false }
            : null;
  const statusTone = (value: string) => toneStyle(statusCellTone(value));
  const continuationTitle = () =>
    `${sectionTitle.replace(/ - seguito$/, "") || "Dossier tecnico"} - seguito`;
  const newPage = (title: string) => {
    page = doc.addPage([width, height]);
    sectionTitle = title;
    txt("AURIS", margin, height - 34, 8, bold, blue);
    txt(
      variantLabel,
      width - margin - font.widthOfTextAtSize(safe(variantLabel), 8),
      height - 34,
      8,
      font,
      muted,
    );
    y = height - 86;
    for (const line of wrap(title, usable, 24, bold)) {
      txt(line, margin, y, 24, bold, navy);
      y -= 28;
    }
    y -= 8;
  };
  const ensure = (needed: number, title = continuationTitle()) => {
    if (y - needed < 68) newPage(title);
  };
  const paragraph = (s: string, size = 9.5, color = ink) => {
    const lead = size * 1.5;
    for (const line of wrap(s, usable, size)) {
      ensure(lead + 2);
      txt(line, margin, y, size, font, color);
      y -= lead;
    }
    y -= 9;
  };
  const heading = (s: string) => {
    ensure(120); // titolo + intestazione + prima riga: niente titolo orfano a fondo pagina
    y -= 20;
    const lines = wrap(s, usable, 13, bold);
    lines.forEach((line, index) =>
      txt(line, margin, y - index * 16, 13, bold, navy),
    );
    y -= (lines.length - 1) * 16 + 20;
  };
  const table = (
    headers: string[],
    rows: string[][],
    fractions: number[],
    title?: string,
    /** Tabelle di dati lunghe: righe più fitte, stesso contenuto. */
    dense = false,
  ) => {
    const col = fractions.map((v) => v * usable),
      headerSize = dense ? 7.6 : 8.1,
      bodySize = dense ? 8.1 : 9,
      lead = dense ? 11 : 12.6,
      padding = dense ? 5 : 7,
      numeric = headers.map((_, index) => {
        const values = rows
            .map((row) => (row[index] ?? "").trim())
            .filter(Boolean),
          unit =
            "(?:m²|m³|m|mm|cm|kW|W|Pa|dB\\(A\\)|dB|h|%|K|kg|°C|EUR|BTU\\/h|m³\\/h)",
          token = `[+\\-−]?\\d[\\d.,]*(?:\\s*${unit})?`,
          pattern = new RegExp(`^${token}(?:\\s*\\/\\s*${token})?$`);
        return (
          values.some((v) => pattern.test(v)) &&
          values.every((v) => pattern.test(v) || statusTone(v))
        );
      }),
      drawHeader = (rowLines = 1, withTitle = false) => {
        const headerLines = headers.map((h, i) =>
          wrap(h, col[i] - padding * 2, headerSize, bold),
        );
        const hh =
          Math.max(...headerLines.map((lines) => lines.length)) * 11.5 +
          padding * 2;
        ensure(
          hh + rowLines * lead + padding * 2 + (withTitle && title ? 52 : 0),
        );
        if (withTitle && title) heading(title);
        let x = margin;
        headerLines.forEach((lines, i) => {
          const ascent = bold.heightAtSize(headerSize, { descender: false });
          const descent = bold.heightAtSize(headerSize) - ascent;
          const baseline =
            y -
            hh / 2 +
            ((lines.length - 1) * 11.5) / 2 -
            (ascent - descent) / 2;
          lines.forEach((label, k) => {
            if (numeric[i])
              centered(
                label,
                x + col[i] / 2,
                baseline - k * 11.5,
                headerSize,
                bold,
                navy,
              );
            else
              txt(
                label,
                x + padding,
                baseline - k * 11.5,
                headerSize,
                bold,
                navy,
              );
          });
          x += col[i];
        });
        page.drawLine({
          start: { x: margin, y: y - hh },
          end: { x: margin + usable, y: y - hh },
          color: navy,
          thickness: 1.1,
        });
        y -= hh;
      };
    drawHeader(
      Math.min(
        40,
        Math.max(
          1,
          ...(rows[0]?.map(
            (text, index) =>
              wrap(text, col[index] - padding * 2, bodySize).length,
          ) ?? [1]),
        ),
      ),
      true,
    );
    rows.forEach((row, rowIndex) => {
      const lines = row.map((s, i) => wrap(s, col[i] - padding * 2, bodySize));
      const count = Math.max(...lines.map((l) => l.length));
      let offset = 0;
      while (offset < count) {
        let available = Math.floor((y - 70 - padding * 2) / lead);
        if (
          available < 1 ||
          (offset === 0 && count <= 40 && count > available)
        ) {
          newPage(continuationTitle());
          drawHeader(Math.min(40, count - offset));
          available = Math.floor((y - 70 - padding * 2) / lead);
        }
        const take = Math.min(count - offset, available),
          hh = take * lead + padding * 2;
        let x = margin;
        lines.forEach((ll, i) => {
          const visible = ll.slice(offset, offset + take);
          visible.forEach((text, k) => {
            // Cella numerica/stato singolo: tono intero. Altrimenti solo la
            // riga col segmento di stato — salvo celle descrittive con ≥3
            // segmenti di stato (liste di campi non scelti: niente esito).
            const cell = row[i] ?? text;
            const descriptive =
              cell
                .split(";")
                .map((s) => s.trim())
                .filter(Boolean)
                .filter((s) => statusSegmentTone(s)).length >= 3;
            const tone = toneStyle(
              statusCellTone(cell) ??
                (descriptive ? null : statusSegmentTone(text)),
            ),
              f = tone?.strong ? bold : font,
              color = tone?.color ?? ink,
              drawX = numeric[i]
                ? x + (col[i] - f.widthOfTextAtSize(safe(text), bodySize)) / 2
                : x + padding,
              ascent = f.heightAtSize(bodySize, { descender: false }),
              descent = f.heightAtSize(bodySize) - ascent,
              baseline =
                y -
                hh / 2 +
                ((visible.length - 1) * lead) / 2 -
                (ascent - descent) / 2;
            txt(text, drawX, baseline - k * lead, bodySize, f, color);
          });
          x += col[i];
        });
        page.drawLine({
          start: { x: margin, y: y - hh },
          end: { x: margin + usable, y: y - hh },
          color: line,
          thickness: 0.4,
        });
        y -= hh;
        offset += take;
      }
    });
    y -= 16;
  };
  const notice = (
    title: string,
    body: string,
    tone: "warn" | "error" | "info" = "warn",
  ) => {
    const color = tone === "warn" ? amber : tone === "error" ? red : blue,
      background =
        tone === "warn"
          ? rgb(0.996, 0.965, 0.914)
          : tone === "error"
            ? rgb(0.996, 0.941, 0.941)
            : paper2,
      lines = wrap(body, usable - 30, 9),
      blockHeight = 36 + lines.length * 13.5;
    ensure(blockHeight + 14);
    page.drawRectangle({
      x: margin,
      y: y - blockHeight + 8,
      width: usable,
      height: blockHeight,
      color: background,
    });
    page.drawLine({
      start: { x: margin, y: y + 8 },
      end: { x: width - margin, y: y + 8 },
      color,
      thickness: 2,
    });
    txt(title, margin + 15, y - 12, 9.5, bold, color);
    lines.forEach((text, index) =>
      txt(text, margin + 15, y - 30 - index * 13.5, 9, font, ink),
    );
    y -= blockHeight + 14;
  };
  const statusStrip = (invalid: number, warnings: number) => {
    ensure(56);
    y -= 6;
    const items: [string, number, ReturnType<typeof rgb>][] = [
      ["Errori", invalid, invalid ? red : green],
      ["Avvisi", warnings, warnings ? amber : green],
      ["Verifiche", data.checks.length, blue],
    ];
    const top = y,
      cell = usable / items.length;
    items.forEach(([label, value, color], index) => {
      const x = margin + cell * index;
      if (index)
        page.drawLine({
          start: { x, y: top + 14 },
          end: { x, y: top - 28 },
          color: line,
          thickness: 0.5,
        });
      centered(String(value), x + cell / 2, top - 4, 17, bold, color);
      centered(label, x + cell / 2, top - 23, 8, font, muted);
    });
    y = top - 38;
  };
  /**
   * Riquadri di sintesi: numero grande, etichetta e nota breve al posto dei
   * paragrafi. Quattro per riga, come la copertina.
   */
  const statCards = (
    items: { label: string; value: string; note?: string }[],
    columns = 4,
    frame = { x: margin, width: usable },
  ) => {
    const gap = 9,
      boxHeight = 58;
    for (let start = 0; start < items.length; start += columns) {
      const row = items.slice(start, start + columns),
        cellWidth = (frame.width - gap * (row.length - 1)) / row.length;
      ensure(boxHeight + 14);
      page.drawLine({
        start: { x: frame.x, y: y + 8 },
        end: { x: frame.x + frame.width, y: y + 8 },
        color: navy,
        thickness: 1.1,
      });
      row.forEach((item, index) => {
        const x = frame.x + (cellWidth + gap) * index;
        if (index)
          page.drawLine({
            start: { x: x - gap / 2, y },
            end: { x: x - gap / 2, y: y - boxHeight + 10 },
            color: line,
            thickness: 0.6,
          });
        const fit = (text: string, maxWidth: number, size: number, f: PDFFont) => {
            let fitted = safe(text);
            if (f.widthOfTextAtSize(fitted, size) <= maxWidth) return fitted;
            while (
              fitted.length > 1 &&
              f.widthOfTextAtSize(`${fitted}...`, size) > maxWidth
            )
              fitted = fitted.slice(0, -1);
            return `${fitted}...`;
          },
          inner = cellWidth - 12,
          left = index ? x + 6 : x;
        // Il numero resta grande finché ci sta: poi scende di corpo.
        let valueSize = 22;
        for (const size of [22, 17, 13, 10.5, 9])
          if (
            bold.widthOfTextAtSize(safe(item.value), size) <= inner ||
            size === 9
          ) {
            valueSize = size;
            break;
          }
        txt(
          fit(item.value, inner, valueSize, bold),
          left,
          y - 20,
          valueSize,
          bold,
          navy,
        );
        txt(
          fit(item.label, inner, 8, font),
          left,
          y - 34,
          8,
          font,
          muted,
        );
        if (item.note)
          txt(
            fit(item.note, inner, 7.2, font),
            left,
            y - 45,
            7.2,
            font,
            faint,
          );
      });
      y -= boxHeight + 12;
    }
    y -= 2;
  };
  /** Barre orizzontali: confronto fra ambienti a colpo d'occhio. */
  const bars = (
    items: { label: string; value: number }[],
    unit: string,
    decimals = 2,
  ) => {
    const labelWidth = 150,
      barWidth = usable - labelWidth - 76,
      max = Math.max(...items.map((item) => item.value), 0.001);
    ensure(items.length * 16 + 34);
    for (const item of items) {
      let label = safe(item.label);
      while (label && font.widthOfTextAtSize(label, 8.4) > labelWidth - 10)
        label = label.slice(0, -1);
      txt(label, margin, y, 8.4, font, ink);
      page.drawRectangle({
        x: margin + labelWidth,
        y: y - 1.5,
        width: barWidth,
        height: 9,
        color: paper2,
      });
      page.drawRectangle({
        x: margin + labelWidth,
        y: y - 1.5,
        width: Math.max(2, (item.value / max) * barWidth),
        height: 9,
        color: blue,
      });
      txt(
        `${n(item.value, decimals)} ${unit}`,
        margin + labelWidth + barWidth + 10,
        y,
        8,
        bold,
        navy,
      );
      y -= 16;
    }
    y -= 8;
  };
  /** Nota a piè di blocco: una riga grigia invece di un paragrafo. */
  const caption = (
    s: string,
    size = 7.8,
    frame = { x: margin, width: usable },
  ) => {
    const lead = size * 1.4;
    for (const line of wrap(s, frame.width, size)) {
      ensure(lead + 2);
      txt(line, frame.x, y, size, font, muted);
      y -= lead;
    }
    y -= 5;
  };
  const legend = (
    items: { label: string; color: ReturnType<typeof rgb> }[],
    symbols: [string, string][] = [],
    frame = { x: margin, width: usable },
  ) => {
    ensure(24);
    let x = frame.x;
    for (const item of items) {
      page.drawRectangle({
        x,
        y: y - 1,
        width: 8,
        height: 8,
        color: item.color,
        borderColor: lineStrong,
        borderWidth: 0.4,
      });
      txt(item.label, x + 12, y, 7.4, font, muted);
      x += 12 + font.widthOfTextAtSize(safe(item.label), 7.4) + 18;
    }
    for (const [label, symbol] of symbols) {
      txt(symbol, x, y, 7.6, bold, navy);
      const symbolWidth = bold.widthOfTextAtSize(safe(symbol), 7.6);
      txt(label, x + symbolWidth + 4, y, 7.4, font, muted);
      x += symbolWidth + 8 + font.widthOfTextAtSize(safe(label), 7.4) + 18;
    }
    y -= 16;
  };
  const drawTechnical = (
    drawing: NonNullable<ReturnType<typeof plenumTechnicalDrawing>>,
    blockHeight: number,
    machineName: string,
    frame = { x: margin, width: usable },
    marks: {
      plaque?: [string, string][];
      /** Quote del corpo in mm: orizzontale e verticale della vista. */
      dims?: { color: string; horizontal: number; vertical: number };
    } = {},
  ) => {
    const plaque = marks.plaque ?? [],
      plaqueWidth = plaque.length ? 104 : 0,
      drawingWidth = frame.width - plaqueWidth - 12,
      // La macchina resta la parte chiara: i plenum si leggono subito.
      tone = (hex: string) => {
        const channel = (start: number) =>
          parseInt(hex.slice(start, start + 2), 16) / 255;
        return hex.toLowerCase() === "#dbe3e6"
          ? rgb(0.93, 0.94, 0.945)
          : rgb(channel(1), channel(3), channel(5));
      },
      // Con le quote resta spazio a sinistra e sotto per linee e misure.
      gutter = marks.dims ? 34 : 0,
      scale = Math.min(
        (drawingWidth - 20 - gutter * 2) /
          (drawing.bounds.maxX - drawing.bounds.minX),
        (blockHeight - 14 - gutter * 2) /
          (drawing.bounds.maxY - drawing.bounds.minY),
      ),
      spanX = (drawing.bounds.maxX - drawing.bounds.minX) * scale,
      spanY = (drawing.bounds.maxY - drawing.bounds.minY) * scale,
      map = (point: [number, number]): [number, number] => [
        frame.x +
          (drawingWidth - spanX) / 2 +
          (point[0] - drawing.bounds.minX) * scale,
        y - blockHeight + 8 + (blockHeight - 14 - spanY) / 2 + (point[1] - drawing.bounds.minY) * scale,
      ];
    for (const polygon of drawing.polygons) {
      const points = polygon.points.map(map),
        first = points[0];
      if (!first) continue;
      const machine = polygon.color.toLowerCase() === "#dbe3e6";
      page.drawSvgPath(
        `M ${first[0]} ${-first[1]} ${points
          .slice(1)
          .map((point) => `L ${point[0]} ${-point[1]}`)
          .join(" ")} Z`,
        {
          color: tone(polygon.color),
          borderColor: machine ? lineStrong : muted,
          borderWidth: machine ? 0.7 : 0.5,
        },
      );
    }
    for (const line of drawing.lines)
      for (let i = 1; i < line.length; i++) {
        const a = map(line[i - 1]),
          b = map(line[i]);
        page.drawLine({
          start: { x: a[0], y: a[1] },
          end: { x: b[0], y: b[1] },
          color: blue,
          thickness: 0.6,
        });
      }
    if (marks.dims) {
      const body = drawing.polygons
        .filter((polygon) => polygon.color === marks.dims!.color)
        .flatMap((polygon) => polygon.points.map(map));
      if (body.length) {
        const xs = body.map((point) => point[0]),
          ys = body.map((point) => point[1]),
          left = Math.min(...xs),
          right = Math.max(...xs),
          low = Math.min(...ys),
          high = Math.max(...ys),
          lowest = map([0, drawing.bounds.minY])[1],
          leftmost = map([drawing.bounds.minX, 0])[0],
          dimY = lowest - 20,
          dimX = leftmost - 16,
          stroke = (a: [number, number], b: [number, number]) =>
            page.drawLine({
              start: { x: a[0], y: a[1] },
              end: { x: b[0], y: b[1] },
              color: muted,
              thickness: 0.5,
            });
        stroke([left, low - 3], [left, dimY - 4]);
        stroke([right, low - 3], [right, dimY - 4]);
        stroke([left, dimY], [right, dimY]);
        stroke([left - 3, low], [dimX - 4, low]);
        stroke([left - 3, high], [dimX - 4, high]);
        stroke([dimX, low], [dimX, high]);
        for (const x of [left, right]) stroke([x - 3, dimY - 3], [x + 3, dimY + 3]);
        for (const at of [low, high]) stroke([dimX - 3, at - 3], [dimX + 3, at + 3]);
        centered(
          `${n(marks.dims.horizontal, 0)} mm`,
          (left + right) / 2,
          dimY - 11,
          8,
          bold,
        );
        const vertical = `${n(marks.dims.vertical, 0)} mm`;
        page.drawText(vertical, {
          x: dimX - 5,
          y: (low + high) / 2 - bold.widthOfTextAtSize(vertical, 8) / 2,
          size: 8,
          font: bold,
          color: ink,
          rotate: degrees(90),
        });
      }
    }
    // Le etichette non devono coprirsi a vicenda: si spostano in verticale
    // finché la loro scatola non è libera.
    const placed: { x: number; y: number; w: number; h: number }[] = [],
      boxes = drawing.labels.map((label) => {
        const lines = wrap(
            label.text === "MACCHINA" ? machineName : label.text,
            Math.min(190, drawingWidth - 16),
            8,
            bold,
          ),
          width = Math.max(
            ...lines.map((text) => bold.widthOfTextAtSize(safe(text), 8)),
          ) + 8,
          height = lines.length * 11 + 2,
          anchor = map(label.point),
          centerX = Math.max(
            frame.x + width / 2 + 2,
            Math.min(frame.x + drawingWidth - width / 2 - 2, anchor[0]),
          );
        let centerY = anchor[1];
        for (let guard = 0; guard < 40; guard++) {
          const clash = placed.some(
            (box) =>
              Math.abs(box.x - centerX) < (box.w + width) / 2 - 2 &&
              Math.abs(box.y - centerY) < (box.h + height) / 2 - 1,
          );
          if (!clash) break;
          centerY -= height / 2 + 1.5;
        }
        placed.push({
          x: centerX,
          y: centerY,
          w: width,
          h: height,
        });
        return { lines, width, height, centerX, centerY };
      });
    for (const box of boxes) {
      page.drawRectangle({
        x: box.centerX - box.width / 2,
        y: box.centerY - box.height / 2,
        width: box.width,
        height: box.height,
        color: rgb(1, 1, 1),
        borderColor: line,
        borderWidth: 0.4,
      });
      box.lines.forEach((text, index) =>
        centered(
          text,
          box.centerX,
          box.centerY +
            ((box.lines.length - 1) * 11) / 2 -
            3 -
            index * 11,
          8,
          bold,
          ink,
        ),
      );
    }
    if (plaque.length) {
      const left = frame.x + drawingWidth + 12,
        plateHeight = plaque.length * 26 + 14;
      page.drawLine({
        start: { x: left, y: y - 12 },
        end: { x: left + plaqueWidth, y: y - 12 },
        color: navy,
        thickness: 1.1,
      });
      plaque.forEach(([label, value], index) => {
        txt(label, left, y - 23 - index * 26, 7, font, muted);
        let fitted = value;
        let size = 10.5;
        while (size > 7 && bold.widthOfTextAtSize(safe(fitted), size) > plaqueWidth) size -= 0.5;
        if (bold.widthOfTextAtSize(safe(fitted), size) > plaqueWidth) {
          while (fitted && bold.widthOfTextAtSize(safe(fitted + "..."), size) > plaqueWidth) fitted = fitted.slice(0, -1);
          fitted += "...";
        }
        txt(fitted, left, y - 35 - index * 26, size, bold, navy);
      });
    }
    y -= blockHeight + 12;
  };
  const embedRender = async (panorama: ProjectPanorama) => {
    if (panorama.mimeType !== "image/jpeg" || !panorama.bytes.byteLength)
      throw new Error("Immagine render del dossier non valida.");
    if (
      !p.floors.some((floor) => floor.id === panorama.floorId) ||
      (panorama.roomId &&
        !p.rooms.some(
          (room) =>
            room.id === panorama.roomId && room.floorId === panorama.floorId,
        ))
    )
      throw new Error(
        "Il render non appartiene a un piano o ambiente del progetto.",
      );
    let imageBytes = panorama.bytes;
    // Feature-check prima dell'uso: API assenti (Node/Safari) o filter non
    // applicabile → fallback all'immagine originale, mai abortire il dossier.
    if (
      options.monochrome &&
      typeof createImageBitmap === "function" &&
      typeof OffscreenCanvas !== "undefined"
    ) {
      let bitmap: ImageBitmap | undefined;
      try {
        bitmap = await createImageBitmap(
          new Blob([new Uint8Array(imageBytes)], { type: "image/jpeg" }),
        );
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
        const context = canvas.getContext("2d");
        if (!context || typeof context.filter !== "string")
          throw new Error("Filtro grayscale non applicabile.");
        context.filter = "grayscale(1)";
        context.drawImage(bitmap, 0, 0);
        const blob = await canvas.convertToBlob({
          type: "image/jpeg",
          quality: 0.91,
        });
        imageBytes = new Uint8Array(await blob.arrayBuffer());
      } catch {
        // Fallback dichiarato: resta l'immagine a colori originale.
      } finally {
        bitmap?.close();
      }
    }
    return doc.embedJpg(imageBytes);
  };
  const placedRenders = new Set<ProjectPanorama>();
  const drawFloorPlans = () => {
    for (const floor of p.floors) {
      page = doc.addPage([1190.55, 841.89]);
      page.drawRectangle({
        x: 0,
        y: 841.89 - 22,
        width: 1190.55,
        height: 22,
        color: band,
      });
      tracked("AURIS", 56, 841.89 - 15, 6.6, bold, bandText, 1.1);
      const a3Right = isSummary
        ? "DOSSIER SINTETICO · A3"
        : "DOSSIER TECNICO · A3";
      tracked(
        a3Right,
        1190.55 - 56 - trackedWidth(a3Right, 6.6, bold, 1.1),
        841.89 - 15,
        6.6,
        bold,
        navText,
        1.1,
      );
      txt(`Planimetria - ${floor.name}`, 56, 780, 20, bold, navy);
      const walls = p.walls.filter((w) => w.floorId === floor.id),
        rooms = p.rooms.filter((r) => r.floorId === floor.id);
      const points = [
        ...walls.flatMap((w) => [w.start, w.end]),
        ...rooms.flatMap((r) => r.polygon),
        ...(p.hydronicSystems ?? [])
          .filter((system) => system.outdoorUnit.floorId === floor.id)
          .map((system) => system.outdoorUnit.position),
      ];
      if (!points.length) {
        doc.removePage(doc.getPageCount() - 1);
        continue;
      }
      const minX = Math.min(...points.map((v) => v.x)),
        maxX = Math.max(...points.map((v) => v.x)),
        minY = Math.min(...points.map((v) => v.y)),
        maxY = Math.max(...points.map((v) => v.y));
      const box = { x: 48, y: 138, w: 1094.55, h: 610 },
        spanX = Math.max(maxX - minX + 1, 1),
        spanY = Math.max(maxY - minY + 1, 1),
        // Edificio più alto che largo su un foglio orizzontale: la pianta gira
        // di 90° e sfrutta la larghezza del foglio, con una scala più grande.
        turned =
          Math.min(box.w / spanY, box.h / spanX) >
          Math.min(box.w / spanX, box.h / spanY),
        ratio = Math.min(
          box.w / (turned ? spanY : spanX),
          box.h / (turned ? spanX : spanY),
        ),
        // Orientamento tavola vs modello: le label si decidono in coordinate
        // pagina, poi le mezze misure si scambiano in coordinate modello.
        sheetTurned = turned;
      const px = (v: Point) =>
        turned
          ? {
              x: box.x + box.w / 2 + (v.y - (minY + maxY) / 2) * ratio,
              y: box.y + box.h / 2 - (v.x - (minX + maxX) / 2) * ratio,
            }
          : {
              x: box.x + box.w / 2 + (v.x - (minX + maxX) / 2) * ratio,
              y: box.y + box.h / 2 - (v.y - (minY + maxY) / 2) * ratio,
            };
      txt(
        `${
          isSummary
            ? `Quota piano ${n(floor.elevationM)} m; superfici nette e codici apparecchi`
            : `Quota piano ${n(floor.elevationM)} m; scala ${floor.scaleVerified ? "verificata" : "NON VERIFICATA"}; superfici stanza al netto`
        }${turned ? " · pianta ruotata di 90° per usare il foglio" : ""}`,
        56,
        760,
        8.5,
        font,
        muted,
      );
      const polygon = (
        vertices: Point[],
        color: ReturnType<typeof rgb>,
        border?: ReturnType<typeof rgb>,
      ) => {
        const q = vertices.map(px);
        const path =
          q.map((v, i) => `${i ? "L" : "M"} ${v.x} ${841.89 - v.y}`).join(" ") +
          " Z";
        page.drawSvgPath(path, {
          x: 0,
          y: 841.89,
          color,
          borderColor: border,
          borderWidth: 0.8,
        });
      };
      // Un solo tono chiaro per tutti gli ambienti: i colori per stanza
      // rendevano il disegno un mosaico e rubavano contrasto a muri e percorsi.
      rooms.forEach((r) =>
        polygon(
          r.polygon,
          !isSummary && r.geometryStatus === "unresolved"
            ? rgb(1, 0.9, 0.75)
            : pale,
        ),
      );
      walls.forEach((w) => {
        const a = px(w.start),
          b = px(w.end);
        page.drawLine({
          start: a,
          end: b,
          thickness: Math.max(1.3, w.thickness * ratio),
          color: ink,
        });
      });
      for (const opening of p.openings.filter((o) => o.floorId === floor.id)) {
        const wall = walls.find((w) => w.id === opening.wallId);
        if (!wall) continue;
        const len = Math.hypot(
            wall.end.x - wall.start.x,
            wall.end.y - wall.start.y,
          ),
          t = (offset: number) =>
            px({
              x: wall.start.x + ((wall.end.x - wall.start.x) * offset) / len,
              y: wall.start.y + ((wall.end.y - wall.start.y) * offset) / len,
            });
        page.drawLine({
          start: t(opening.offsetM),
          end: t(Math.min(len, opening.offsetM + opening.widthM)),
          thickness: wall.thickness * ratio + 1,
          color: rgb(1, 1, 1),
        });
        page.drawLine({
          start: t(opening.offsetM),
          end: t(Math.min(len, opening.offsetM + opening.widthM)),
          thickness: 1,
          color: opening.type === "window" ? cyan : muted,
        });
      }
      for (const duct of p.ducts ?? []) {
        const ductTerminal = duct.terminalId
          ? p.airTerminals.find((t) => t.id === duct.terminalId)
          : undefined;
        const ductPlenum = p.plenums.find((pl) => pl.id === duct.plenumId);
        // Disegnato se plenum O terminale è su questo piano (il colore sotto
        // segue la stessa precedenza terminale → plenum.use → mandata).
        if (
          ductPlenum?.floorId !== floor.id &&
          ductTerminal?.floorId !== floor.id
        )
          continue;
        const route = ductRoute(p, duct);
        const ductColor = (
          ductTerminal ? ductTerminal.use === "return" : ductPlenum?.use === "return"
        )
          ? returnTone
          : cyan;
        // Percorso con bordo bianco: la linea resta leggibile sopra muri e
        // riempimenti, come nei disegni impiantistici.
        for (let i = 1; i < route.length; i++) {
          page.drawLine({
            start: px(route[i - 1]),
            end: px(route[i]),
            color: white,
            thickness: 3,
          });
        }
        for (let i = 1; i < route.length; i++)
          page.drawLine({
            start: px(route[i - 1]),
            end: px(route[i]),
            color: ductColor,
            thickness: 1.3,
            dashArray: duct.decisionOrigin === "suggested" ? [5, 3] : undefined,
          });
      }
      // `label` = apparecchio che si cerca in pianta (macchina, ventilconvettore,
      // radiatore): bocchette e plenum restano simboli, i loro codici sono nelle
      // tabelle. Prima ogni simbolo aveva targhetta e richiamo: quaranta etichette
      // rendevano il disegno illeggibile.
      const devices = [
        ...p.radiators.map((d) => ({ ...d, tint: blue, label: true })),
        ...p.airTerminals.map((d) => ({
          ...d,
          tint: d.use === "supply" ? cyan : returnTone,
          label: false,
        })),
        ...p.hvacSystems.flatMap((s) =>
          s.fanCoilId
            ? []
            : s.indoorUnits.map((d) => ({
                ...d,
                tint: rgb(0.55, 0.32, 0.68),
                label: true,
              })),
        ),
        ...p.plenums.map((d) => ({
          ...d,
          // Simbolo per lato come canali/terminali: ripresa ambra.
          tint: d.use === "return" ? returnTone : rgb(0.3, 0.65, 0.72),
          outline: true,
          label: false,
        })),
        ...(p.fanCoils ?? []).map((d) => ({
          ...d,
          tint: rgb(0.79, 0.45, 0.18),
          label: true,
        })),
        ...(p.hydronicSystems ?? []).map((system) => ({
          ...system.outdoorUnit,
          tint: muted,
          label: true,
        })),
        ...(p.pillars ?? []).map((d) => ({
          ...d,
          tint: rgb(0.5, 0.53, 0.53),
          label: false,
        })),
      ].filter((d) => d.floorId === floor.id);
      const labelBoxes: { x: number; y: number; w: number; h: number }[] = [];
      const deviceLabels: (() => void)[] = [];
      // Nomi delle stanze prima dei codici apparecchio: l'ambiente si legge per
      // primo, le sigle si spostano attorno. Il punto è quello libero più vicino
      // al centro del locale (roomLabelPointAvoiding), non un salto fuori pianta.
      type LabelBox = { x: number; y: number; w: number; h: number };
      const roomLabels: {
        block: LabelBox;
        code: string;
        name: string;
        area: string;
        rotate: boolean;
        leader?: { from: Point; to: Point };
      }[] = [];
      // Apparecchi come ostacoli, in metri: il blocco non nasce sopra un simbolo.
      const obstacles = devices.map((d) => ({
        x: d.position.x,
        y: d.position.y,
        radius:
          Math.max(d.widthMm, "depthMm" in d ? (d.depthMm ?? 0) : 0, 400) /
            2000 +
          0.15,
      }));
      for (const r of [...rooms].sort((a, b) => b.netAreaM2 - a.netAreaM2)) {
        const code = `A${p.rooms.findIndex((v) => v.id === r.id) + 1}`,
          rr = r.polygon.map(px),
          roomBox = {
            x: Math.min(...rr.map((v) => v.x)),
            y: Math.min(...rr.map((v) => v.y)),
            w:
              Math.max(...rr.map((v) => v.x)) - Math.min(...rr.map((v) => v.x)),
            h:
              Math.max(...rr.map((v) => v.y)) - Math.min(...rr.map((v) => v.y)),
          };
        const name = (r.name || "Senza nome").trim() || "Senza nome";
        const area =
          r.geometryStatus === "unresolved"
            ? isSummary
              ? ""
              : "DA RICHIUDERE"
            : roomBox.w > 96 && roomBox.h > 58
              ? `${n(r.netAreaM2)} m² · ${n(r.designLoadW / 1000, 3)} kW`
              : "";
        const nameW = bold.widthOfTextAtSize(safe(name), 9.6);
        const codeW = font.widthOfTextAtSize(code, 7.2);
        const w = Math.max(
          nameW + codeW + 5,
          area ? font.widthOfTextAtSize(area, 7.8) : 0,
        );
        const h = area ? 20 : 11;
        // Il punto si giudica sul poligono, non sul rettangolo che lo contiene:
        // un corridoio a L ha una bbox larga ma la striscia dove passa il testo
        // è stretta. Se il blocco orizzontale esce dal contorno si prova ruotato
        // di 90° (corridoi e bagni); in ultima istanza resta orizzontale.
        const insideAt = (p: Point, halfX: number, halfY: number) =>
          [
            [p.x - halfX, p.y - halfY],
            [p.x + halfX, p.y - halfY],
            [p.x - halfX, p.y + halfY],
            [p.x + halfX, p.y + halfY],
          ].every(([x, y]) => pointInPolygon({ x, y }, r.polygon));
        const halfW = w / 2 / ratio,
          halfH = h / 2 / ratio;
        // Blocco piatto in pagina → mezze misure in modello (scambiate se la
        // tavola è ruotata); il blocco ruotato in pagina le inverte di nuovo.
        const modelHalfX = sheetTurned ? halfH : halfW,
          modelHalfY = sheetTurned ? halfW : halfH;
        const flat = roomLabelPointAvoiding(
          r.polygon,
          obstacles,
          modelHalfX,
          modelHalfY,
        );
        const flatFits = insideAt(flat, modelHalfX, modelHalfY);
        const rotatedPoint = flatFits
          ? flat
          : roomLabelPointAvoiding(
              r.polygon,
              obstacles,
              modelHalfY,
              modelHalfX,
            );
        const rotate =
          !flatFits && insideAt(rotatedPoint, modelHalfY, modelHalfX);
        const point = rotate ? rotatedPoint : flat;
        obstacles.push({
          x: point.x,
          y: point.y,
          radius: Math.max(w, h) / 2 / ratio,
        });
        const at = px(point);
        let block: LabelBox = rotate
          ? { x: at.x - h / 2, y: at.y - w / 2, w: h, h: w }
          : {
              x: Math.min(
                Math.max(at.x - w / 2, box.x + 3),
                box.x + box.w - w - 3,
              ),
              y: Math.min(
                Math.max(at.y - h / 2, box.y + 3),
                box.y + box.h - h - 3,
              ),
              w,
              h,
            };
        // Nemmeno ruotato ci sta (locale di un metro): targhetta accanto al
        // contorno con un richiamo sottile, invece di coprire il muro.
        let leader: { from: Point; to: Point } | undefined;
        if (!rotate && !flatFits) {
          const roomPx = {
            x: Math.min(...rr.map((v) => v.x)),
            y: Math.min(...rr.map((v) => v.y)),
          };
          for (const candidate of [
            { x: roomPx.x + roomBox.w + 6, y: at.y - h / 2, w, h },
            { x: roomPx.x - w - 6, y: at.y - h / 2, w, h },
            { x: at.x - w / 2, y: roomPx.y - h - 6, w, h },
            { x: at.x - w / 2, y: roomPx.y + roomBox.h + 6, w, h },
          ])
            if (
              candidate.x >= box.x + 2 &&
              candidate.x + w <= box.x + box.w - 2 &&
              candidate.y >= box.y + 2 &&
              candidate.y + h <= box.y + box.h - 2 &&
              !labelBoxes.some(
                (b) =>
                  candidate.x < b.x + b.w &&
                  candidate.x + w > b.x &&
                  candidate.y < b.y + b.h &&
                  candidate.y + h > b.y,
              )
            ) {
              block = candidate;
              leader = {
                from: { x: at.x, y: at.y },
                to: {
                  x: Math.min(Math.max(at.x, candidate.x), candidate.x + w),
                  y: Math.min(Math.max(at.y, candidate.y), candidate.y + h),
                },
              };
              break;
            }
        }
        labelBoxes.push(block);
        roomLabels.push({ block, code, name, area, rotate, leader });
      }
      devices.forEach((d) => {
        const halfW = d.widthMm / 2000,
          depth =
            "mounting" in d && d.mounting === "ceiling"
              ? d.heightMm / 1000
              : (d.depthMm ?? 0) / 1000,
          c = Math.cos(d.rotation),
          s = Math.sin(d.rotation);
        const unverified =
          "mounting" in d &&
          (d.mounting === "unknown" ||
            ("legacyUnverified" in d && d.legacyUnverified));
        if (unverified) {
          const center = px(d.position);
          page.drawLine({
            start: { x: center.x - 4, y: center.y - 4 },
            end: { x: center.x + 4, y: center.y + 4 },
            color: d.tint,
            thickness: 1,
          });
          page.drawLine({
            start: { x: center.x - 4, y: center.y + 4 },
            end: { x: center.x + 4, y: center.y - 4 },
            color: d.tint,
            thickness: 1,
          });
        } else if (
          "shape" in d &&
          d.shape === "circle" &&
          d.mounting === "ceiling"
        ) {
          const center = px(d.position);
          page.drawCircle({
            x: center.x,
            y: center.y,
            size: halfW * ratio,
            color: "outline" in d && d.outline ? white : d.tint,
            borderColor: d.tint,
            borderWidth: 0.8,
          });
        } else {
          // Il finto pilastro disegnato porta il contorno vero, non il rettangolo.
          const corners: [number, number][] =
            "profile" in d && d.profile?.length
              ? d.profile.map((v: Point) => [v.x, v.y])
              : [
                  [-halfW, -depth / 2],
                  [halfW, -depth / 2],
                  [halfW, depth / 2],
                  [-halfW, depth / 2],
                ];
          polygon(
            corners.map(([u, v]) => ({
              x: d.position.x + u * c - v * s,
              y: d.position.y + u * s + v * c,
            })),
            "outline" in d && d.outline ? white : d.tint,
            d.tint,
          );
        }
        if (!d.label) return;
        const at = px(d.position),
          code = data.codes.get(d.id)!,
          tw = bold.widthOfTextAtSize(code, 8) + 8;
        let chosen = { x: at.x + 7, y: at.y + 9, w: tw, h: 12 };
        for (let attempt = 0; attempt < 80; attempt++) {
          const angle = attempt * 2.4,
            radius = 12 + Math.floor(attempt / 8) * 12;
          const candidate = {
            x: Math.min(
              box.x + box.w - tw,
              Math.max(box.x, at.x + Math.cos(angle) * radius),
            ),
            y: Math.min(
              box.y + box.h,
              Math.max(box.y, at.y + Math.sin(angle) * radius),
            ),
            w: tw,
            h: 12,
          };
          if (
            !labelBoxes.some(
              (b) =>
                candidate.x < b.x + b.w &&
                candidate.x + candidate.w > b.x &&
                candidate.y < b.y + b.h &&
                candidate.y + candidate.h > b.y,
            )
          ) {
            chosen = candidate;
            break;
          }
        }
        labelBoxes.push(chosen);
        deviceLabels.push(() => {
          page.drawLine({
            start: at,
            end: { x: chosen.x + tw / 2, y: chosen.y + 3 },
            color: d.tint,
            thickness: 0.5,
          });
          page.drawRectangle({
            x: chosen.x,
            y: chosen.y - 2,
            width: tw,
            height: 12,
            color: rgb(1, 1, 1),
          });
          txt(code, chosen.x + 4, chosen.y + 1, 8, bold, d.tint);
        });
      });
      deviceLabels.forEach((draw) => draw());
      const scale = (1000 * 72) / 25.4 / ratio;
      // Nomi dei locali: codice piccolo + nome, superficie sotto. Il fondo
      // bianco copre solo il testo: niente targhette con bordo, ma il muro
      // sotto l'etichetta non attraversa le lettere.
      for (const { block, code, name, area, rotate, leader } of roomLabels) {
        if (leader)
          page.drawLine({
            start: leader.from,
            end: leader.to,
            color: muted,
            thickness: 0.4,
            dashArray: [2, 2],
          });
        page.drawRectangle({
          x: block.x - 2,
          y: block.y - 2,
          width: block.w + 4,
          height: block.h + 3,
          color: white,
          opacity: 0.88,
        });
        if (rotate) {
          page.drawText(`${code}  ${name}`, {
            x: block.x + block.w / 2 + 3.4,
            y: block.y + 2,
            size: 9.2,
            font: bold,
            color: navy,
            rotate: degrees(90),
          });
          if (area)
            page.drawText(area, {
              x: block.x + block.w / 2 - 6.6,
              y: block.y + 2,
              size: 7.8,
              font,
              color: muted,
              rotate: degrees(90),
            });
          continue;
        }
        const codeW = font.widthOfTextAtSize(code, 7.2);
        txt(code, block.x, block.y + (area ? 9 : 2), 7.2, font, faint);
        txt(
          name,
          block.x + codeW + 5,
          block.y + (area ? 8 : 1),
          9.6,
          bold,
          navy,
        );
        if (area) txt(area, block.x, block.y + 1, 7.8, font, muted);
      }
      txt(
        `Scala grafica 1:${n(scale, 1)} su A3 - stampa al 100%`,
        56,
        113,
        8.5,
        font,
        muted,
      );
      const bar = Math.min(5, Math.max(1, Math.floor(box.w / ratio / 4)));
      page.drawLine({
        start: { x: 56, y: 90 },
        end: { x: 56 + bar * ratio, y: 90 },
        thickness: 2,
        color: ink,
      });
      txt(`${bar} m`, 56, 73, 8.5);
      tracked("LEGENDA", 420, 112, 6.2, bold, faint, 1.1);
      const legend: [string, ReturnType<typeof rgb>, "line" | "square"][] = [
        ["Mandata", cyan, "line"],
        ["Ripresa", returnTone, "line"],
        ["Radiatore", blue, "square"],
        ["Macchina", rgb(0.55, 0.32, 0.68), "square"],
        ["Plenum mandata", rgb(0.3, 0.65, 0.72), "square"],
        ["Plenum ripresa", returnTone, "square"],
        ["Ventilconvettore", rgb(0.79, 0.45, 0.18), "square"],
      ];
      legend.forEach(([label, tint, kind], index) => {
        const lx = 420 + (index % 3) * 118,
          ly = 100 - Math.floor(index / 3) * 12;
        if (kind === "line")
          page.drawLine({
            start: { x: lx, y: ly + 3 },
            end: { x: lx + 16, y: ly + 3 },
            color: tint,
            thickness: 2,
          });
        else
          page.drawRectangle({
            x: lx,
            y: ly,
            width: 7,
            height: 7,
            // Il plenum è un corpo vuoto in pianta: lo stesso simbolo in legenda.
            color: label.startsWith("Plenum") ? white : tint,
            borderColor: label.startsWith("Plenum") ? tint : undefined,
            borderWidth: label.startsWith("Plenum") ? 0.9 : 0,
          });
        txt(label, lx + 24, ly, 7.8, font, ink);
      });
      txt(
        isSummary
          ? "Contorni degli ambienti, muri e apparecchi del progetto. Misure nelle tabelle."
          : "Numeri di bocchette e plenum nelle tabelle per ambiente. Grigio: contorni netti; arancione: geometria da richiudere; nero: muri.",
        420,
        62,
        7.5,
        font,
        muted,
      );
      const tbX = 1190.55 - 56 - 180,
        tbY = 756;
      // Intestazione da studio tecnico subito sotto il cartiglio, senza toccare
      // il piè di pagina del dossier.
      if (options.logoSvg) {
        drawBrandLogo(page, options.logoSvg, tbX, tbY - 26, 16);
        tracked(
          "STUDIO TECNICO STAIANO",
          tbX + 20,
          tbY - 18,
          5.6,
          bold,
          navy,
          1,
        );
        txt(
          "Impianti termoidraulici e climatizzazione",
          tbX + 20,
          tbY - 27,
          6.6,
          font,
          muted,
        );
      }
      page.drawRectangle({
        x: tbX,
        y: tbY,
        width: 180,
        height: 50,
        color: white,
        borderColor: lineStrong,
        borderWidth: 0.7,
      });
      [60, 120].forEach((offset) =>
        page.drawLine({
          start: { x: tbX + offset, y: tbY },
          end: { x: tbX + offset, y: tbY + 50 },
          color: lineStrong,
          thickness: 0.5,
        }),
      );
      tracked("TAVOLA", tbX + 10, tbY + 34, 5.8, bold, faint, 0.8);
      txt(
        `${String(p.floors.indexOf(floor) + 1).padStart(2, "0")} / ${String(p.floors.length).padStart(2, "0")}`,
        tbX + 10,
        tbY + 20,
        9,
        bold,
        navy,
      );
      tracked("SCALA", tbX + 70, tbY + 34, 5.8, bold, faint, 0.8);
      txt(`1:${n(scale, 1)}`, tbX + 70, tbY + 20, 9, bold, navy);
      tracked("FORMATO", tbX + 130, tbY + 34, 5.8, bold, faint, 0.8);
      txt("A3 · 100%", tbX + 130, tbY + 20, 9, bold, navy);
      if (isSummary) continue;
      newPage(`Legenda - ${floor.name}`);
      statCards([
        { label: "Ambienti del piano", value: String(rooms.length) },
        {
          label: "Superficie netta · m²",
          value: n(rooms.reduce((sum, room) => sum + room.netAreaM2, 0)),
        },
        {
          label: "Perimetro netto · m",
          value: n(rooms.reduce((sum, room) => sum + room.perimeterM, 0)),
        },
        {
          label: "Fabbisogno · kW",
          value: n(
            rooms.reduce((sum, room) => sum + room.designLoadW, 0) / 1000,
            2,
          ),
        },
      ]);
      table(
        ["Codice", "Ambiente", "Area netta", "Perimetro netto", "Carico kW"],
        rooms.map((r) => [
          `A${p.rooms.findIndex((v) => v.id === r.id) + 1}`,
          r.name || "Senza nome",
          r.geometryStatus === "unresolved"
            ? "Da ricalcolare"
            : `${n(r.netAreaM2)} m²`,
          r.geometryStatus === "unresolved"
            ? "Da ricalcolare"
            : `${n(r.perimeterM)} m`,
          r.geometryStatus === "unresolved"
            ? "—"
            : n(r.designLoadW / 1000, 3),
        ]),
        [0.12, 0.38, 0.2, 0.18, 0.12],
        undefined,
        true,
      );
      if (rooms.length) {
        heading("Superficie per ambiente");
        bars(
          rooms.map((room) => ({
            label: room.name || "Senza nome",
            value: room.netAreaM2,
          })),
          "m²",
          2,
        );
      }
      caption(
        "Codici degli ambienti usati nella planimetria e nelle schede ambiente.",
      );
    }
  };
  const invalid = data.checks.filter((c) => c.status === "invalid").length,
    warnings = data.checks.filter((c) => c.status === "warning").length;
  /** Marchio dell'agenzia: stessi tracciati dell'SVG della testata. */
  const drawBrandLogo = (
    target: PDFPage,
    svg: string,
    x: number,
    y: number,
    size: number,
  ) => {
    for (const match of svg.matchAll(
      /<path\b[^>]*fill="(#[0-9a-fA-F]{6})"[^>]*d="([^"]+)"/g,
    )) {
      const c = match[1];
      target.drawSvgPath(match[2], {
        x,
        y,
        scale: size / 646,
        color: rgb(
          parseInt(c.slice(1, 3), 16) / 255,
          parseInt(c.slice(3, 5), 16) / 255,
          parseInt(c.slice(5, 7), 16) / 255,
        ),
      });
    }
  };
  const drawCover = () => {
    coverPage = doc.addPage([width, height]);
    page = coverPage;
    txt("Staiano Point", 56, height - 40, 9, bold, navy);
    txt(
      variantLabel,
      width - 56 - font.widthOfTextAtSize(safe(variantLabel), 9),
      height - 40,
      9,
      font,
      muted,
    );
    const qrSize = 124,
      qrX = width - 56 - qrSize,
      qrY = height - 190;
    if (options.logoSvg)
      drawBrandLogo(page, options.logoSvg, 56, qrY + qrSize, qrSize);
    page.drawRectangle({
      x: qrX,
      y: qrY,
      width: qrSize,
      height: qrSize,
      color: white,
    });
    const moduleSize = qrSize / (qr.modules.size + 8);
    for (let row = 0; row < qr.modules.size; row++)
      for (let col = 0; col < qr.modules.size; col++)
        if (qr.modules.get(row, col))
          page.drawRectangle({
            x: qrX + (col + 4) * moduleSize,
            y: qrY + qrSize - (row + 5) * moduleSize,
            width: moduleSize,
            height: moduleSize,
            color: navy,
          });
    page.node.addAnnot(
      doc.context.register(
        doc.context.obj({
          Type: "Annot",
          Subtype: "Link",
          Rect: [qrX, qrY, qrX + qrSize, qrY + qrSize],
          Border: [0, 0, 0],
          A: { Type: "Action", S: "URI", URI: PDFString.of(guideUrl) },
        }),
      ),
    );
    txt(
      "Il tuo progetto e la guida al dossier",
      qrX - 30,
      qrY - 11,
      7.4,
      font,
      muted,
    );
    let titleSize = 30;
    while (
      titleSize > 14 &&
      wrap(p.name, width - 112, titleSize, bold).length * titleSize * 1.2 > 96
    )
      titleSize--;
    let cy = height - 260;
    for (const line of wrap(p.name, width - 112, titleSize, bold)) {
      txt(line, 56, cy, titleSize, bold, navy);
      cy -= titleSize * 1.2;
    }
    cy -= 4;
    txt(
      "Impianti termotecnici · configurazione e dimensionamento preliminare",
      56,
      cy,
      10,
      font,
      muted,
    );
    cy = height - 396;
    const updated = new Date(p.updatedAt),
      meta: [string, string, string, string][] = [
        [
          "ELABORATO IL",
          date.toLocaleDateString("it-IT"),
          isSummary ? "DOCUMENTO" : "CONTROLLI",
          isSummary
            ? "Riepilogo cliente"
            : `${invalid} ${invalid === 1 ? "errore" : "errori"} · ${warnings} ${warnings === 1 ? "avviso" : "avvisi"}`,
        ],
        [
          "PROGETTO AGGIORNATO",
          updated.toLocaleString("it-IT", {
            dateStyle: "short",
            timeStyle: "short",
          }),
          "IMPIANTI",
          `${p.hvacSystems.length} HVAC · ${p.radiators.length} radiatori · ${p.airTerminals.length} terminali`,
        ],
        ["CODICE PROGETTO", p.code, "SCHEMA PROGETTO", String(p.schemaVersion)],
      ],
      metaTop = cy - 30;
    meta.forEach(([leftLabel, leftValue, rightLabel, rightValue], index) => {
      const rowY = metaTop - index * 42;
      txt(leftLabel.charAt(0) + leftLabel.slice(1).toLowerCase(), 56, rowY, 7.5, font, muted);
      txt(leftValue, 56, rowY - 14, 9.5, font, ink);
      txt(rightLabel.charAt(0) + rightLabel.slice(1).toLowerCase(), 306, rowY, 7.5, font, muted);
      const tone =
        rightLabel === "CONTROLLI"
          ? invalid
            ? red
            : warnings
              ? amber
              : green
          : ink;
      if (rightValue)
        txt(
          rightValue,
          306,
          rowY - 14,
          9.5,
          rightLabel === "CONTROLLI" ? bold : font,
          tone,
        );
    });
    const stripTop = metaTop - 140;
    page.drawLine({
      start: { x: 56, y: stripTop + 20 },
      end: { x: width - 56, y: stripTop + 20 },
      color: lineStrong,
      thickness: 0.8,
    });
    const metrics: [string, string][] = [
      ["Ambienti", String(p.rooms.length)],
      ["Superficie netta · m²", n(data.totals.areaM2)],
      ["Volume netto · m³", n(data.totals.volumeM3)],
      ["Fabbisogno · kW", n(data.totals.loadW / 1000, 3)],
    ];
    metrics.forEach(([label, value], index) => {
      const cell = (width - 112) / metrics.length,
        centerX = 56 + cell * (index + 0.5);
      centered(value, centerX, stripTop - 12, 24, bold, navy);
      tracked(
        label,
        centerX - trackedWidth(label, 8, font, 0) / 2,
        stripTop - 31,
        8,
        font,
        muted,
        0,
      );
    });
    const scope =
      options.variant === "summary"
        ? "Ambienti · apparecchi scelti · distinta materiali · render 3D"
        : "Planimetrie A3 · schede ambiente · impianti e plenum · distinta materiali · controlli · provenienze";
    txt("Contenuto", 56, stripTop - 80, 8, bold, navy);
    txt(scope, 56, stripTop - 96, 8.5, font, muted);
    page.drawRectangle({
      x: 56,
      y: 54,
      width: width - 112,
      height: 54,
      color: paper2,
    });
    page.drawLine({
      start: { x: 56, y: 108 },
      end: { x: width - 56, y: 108 },
      color: navy,
      thickness: 1.4,
    });
    txt("Nota", 72, 94, 8, bold, navy);
    (isSummary
      ? [
          "Configurazione degli ambienti e degli impianti scelti.",
          "Render 3D e riepilogo dei materiali del progetto.",
        ]
      : [
          p.projectSettings.thermalMethod === "uni12831-beta"
            ? "Documento preliminare. Il dimensionamento UNI 12831 semplificato (beta) non sostituisce il calcolo"
            : `Documento preliminare. Il dimensionamento convenzionale (${n(p.projectSettings.coefficientWm3)} W/m³) non sostituisce il calcolo delle`,
          "delle dispersioni completo né il progetto esecutivo. Verificare dati, fonti e disponibilità commerciale prima dell'ordine.",
        ]
    ).forEach((line, index) => txt(line, 72, 80 - index * 12, 8, font, ink));
    txt("Generato dal configuratore Auris", 56, 24, 7, font, faint);
  };
  const btuLabel = (watts: number | null | undefined) =>
    watts ? ` · ${n(btuSize(watts), 0)} BTU` : "";
  /** Taglia della macchina canalizzata: catalogo, altrimenti quella salvata. */
  const machineSize = (systemId: string) => {
    const s = p.hvacSystems.find((system) => system.id === systemId);
    return btuLabel(
      s &&
        (hvacProductAtVersion(s.productId, s.catalogVersion)
          ?.coolingCapacityW ??
          s.capacityW),
    );
  };
  const unitSize = (d: { productId: string; catalogVersion: string }) =>
    btuLabel(
      hvacProductAtVersion(d.productId, d.catalogVersion)?.coolingCapacityW ??
        splitIndoorAtVersion(d.productId, d.catalogVersion)?.nominalCoolingW,
    );
  const plenumRows = isPlenums ? plenumSheets(p) : [];
  const plenumPortCount = (sheet: (typeof plenumRows)[number]) =>
    sheet.geometry?.ports.length ?? sheet.result.branches.length;
  // Sfilo: gli stacchi sono i branch reali (calculatePlenum esclude già la
  // diretta); niente default Ø/conteggio inventato per questi corpi.
  const directPlenumPortsText = (pl: Project["plenums"][number]) => {
    const result = pl.systemId
      ? calculatePlenum(p, pl.systemId, pl.use)
      : null;
    if (result?.status === "unavailable")
      return "sfilo · stacchi da verificare";
    const branches = result?.branches ?? [];
    if (!branches.length) return "sfilo · bocchetta diretta";
    const diameters = branches
      .map((b) => b.diameterMm)
      .filter((d): d is number => d != null);
    if (!diameters.length)
      return `${branches.length} stacchi · Ø da verificare + sfilo`;
    const grouped = new Map<number, number>();
    for (const d of diameters) grouped.set(d, (grouped.get(d) ?? 0) + 1);
    const parts = [...grouped].map(([d, c]) => `${c} × Ø ${n(d, 0)} mm`);
    const nullCount = branches.length - diameters.length;
    if (nullCount) parts.push(`${nullCount} Ø da verificare`);
    return `${parts.join(", ")} + sfilo`;
  };
  /** Copertina dedicata: la macchina e i due lati, non il progetto intero. */
  const drawPlenumsCover = () => {
    coverPage = doc.addPage([width, height]);
    page = coverPage;
    const frame = { x: 56, width: width - 112 };
    txt("AURIS", 56, height - 40, 9, bold, navy);
    txt(
      "Plenum mandata e ripresa",
      width - 56 - font.widthOfTextAtSize("Plenum mandata e ripresa", 9),
      height - 40,
      9,
      font,
      muted,
    );
    if (options.logoSvg)
      drawBrandLogo(page, options.logoSvg, 56, height - 62, 112);
    let cy = height - 228;
    let titleSize = 30;
    while (
      titleSize > 14 &&
      wrap(p.name, frame.width, titleSize, bold).length * titleSize * 1.2 > 72
    )
      titleSize--;
    for (const line of wrap(p.name, frame.width, titleSize, bold)) {
      txt(line, 56, cy, titleSize, bold, navy);
      cy -= titleSize * 1.2;
    }
    cy -= 4;
    txt("Plenum di mandata e ripresa su misura", 56, cy, 10.5, font, muted);
    cy = height - 324;
    const machineCount = new Set(plenumRows.map((sheet) => sheet.systemId)).size,
      supplyCount = plenumRows.filter((sheet) => sheet.use === "supply").length,
      returnCount = plenumRows.filter((sheet) => sheet.use === "return").length,
      branchCount = plenumRows.reduce(
        (sum, sheet) => sum + plenumPortCount(sheet),
        0,
      );
    y = cy - 40;
    statCards(
      [
        { label: "Macchine canalizzate", value: String(machineCount) },
        {
          label: "Plenum da fabbricare",
          value: String(plenumRows.length),
          note: `${supplyCount} mandata · ${returnCount} ripresa`,
        },
        { label: "Stacchi totali", value: String(branchCount), note: plenumRows.some((sheet) => sheet.directTerminal) ? `${plenumRows.filter((sheet) => sheet.directTerminal).length} ${plenumRows.filter((sheet) => sheet.directTerminal).length === 1 ? "bocchetta diretta" : "bocchette dirette"}` : undefined },
        { label: "Codice progetto", value: p.code },
      ],
      4,
      frame,
    );
    y -= 8;
    const updated = new Date(p.updatedAt);
    caption(
      `Elaborato il ${date.toLocaleDateString("it-IT")} · progetto aggiornato il ${updated.toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}`,
      8,
      frame,
    );
    // Copertina illustrata: la prima macchina con i suoi due corpi.
    const heroSystem = plenumRows[0]?.systemId,
      hero = heroSystem
        ? machineAssemblyDrawing(
            p,
            heroSystem,
            "isometric",
            [
              ...new Set(
                plenumRows
                  .filter((sheet) => sheet.systemId === heroSystem)
                  .map((sheet) => sheet.use),
              ),
            ],
          )
        : null;
    if (hero) {
      y -= 6;
      drawTechnical(
        hero,
        235,
        `${plenumRows[0].manufacturer} ${plenumRows[0].machineModel}`,
        frame,
      );
    }
    page.drawRectangle({
      x: 56,
      y: 54,
      width: frame.width,
      height: 46,
      color: paper2,
    });
    page.drawLine({
      start: { x: 56, y: 100 },
      end: { x: width - 56, y: 100 },
      color: navy,
      thickness: 1.4,
    });
    txt("Nota", 72, 84, 8, bold, navy);
    txt(
      "Quote di fabbricazione preliminari: verificare lamiera, isolamento e flangia prima della produzione.",
      72,
      70,
      8,
      font,
      ink,
    );
    txt("Generato dal configuratore Auris", 56, 24, 7, font, faint);
  };
  /** Documento di fabbricazione: solo plenum macchina, lati distinti e stacchi. */
  const drawPlenums = () => {
    newPage("Plenum delle macchine canalizzate");
    if (!plenumRows.length) {
      notice(
        "Nessuna macchina canalizzata",
        "Il progetto non contiene macchine canalizzate o ventilconvettori canalizzabili con un plenum da fabbricare.",
        "info",
      );
      return;
    }
    table(
      [
        "Macchina di riferimento",
        "Lato",
        "Corpo L × H × P mm",
        "Uscite",
        "Quota m",
      ],
      plenumRows.map((sheet) => [
        `${data.codes.get(sheet.systemId) ?? ""} · ${sheet.machineModel}`,
        sheet.use === "supply" ? "Mandata" : "Ripresa",
        sheet.body
          ? `${n(sheet.body.widthMm, 0)} × ${n(sheet.body.heightMm, 0)} × ${n(sheet.body.depthMm, 0)}`
          : "n.d.",
        `${plenumPortCount(sheet)} collari${sheet.directTerminal ? " + sfilo" : ""}`,
        sheet.elevationM === null ? "n.d." : n(sheet.elevationM),
      ]),
      [0.34, 0.12, 0.26, 0.13, 0.15],
    );
    const bodyText = (sheet: (typeof plenumRows)[number]) =>
        sheet.body
          ? `${n(sheet.body.widthMm, 0)} × ${n(sheet.body.heightMm, 0)} × ${n(sheet.body.depthMm, 0)}`
          : "n.d.",
      bySystem = new Map<string, typeof plenumRows>();
    for (const sheet of plenumRows) {
      const group = bySystem.get(sheet.systemId);
      if (group) group.push(sheet);
      else bySystem.set(sheet.systemId, [sheet]);
    }
    for (const [systemId, group] of bySystem) {
      const first = group[0],
        code = data.codes.get(systemId) ?? "",
        machineName = `${first.manufacturer} ${first.machineModel}`,
        uses = group.map((sheet) => sheet.use);
      newPage(`Macchina di riferimento · ${code} ${machineName}`);
      caption(
        `${first.machineKind === "fanCoil" ? "Ventilconvettore canalizzabile" : "Macchina canalizzata"} · codice ${code}${machineSize(first.systemId)}`,
        8.4,
      );
      statCards(
        group.map((sheet) => ({
          label: sheet.use === "supply" ? "Mandata · mm" : "Ripresa · mm",
          value: bodyText(sheet),
          note: `${plenumPortCount(sheet)} stacchi${sheet.directTerminal ? " · bocchetta diretta" : ""}${
            sheet.elevationM === null ? "" : ` · quota ${n(sheet.elevationM)} m`
          }`,
        })),
      );
      const assembly = machineAssemblyDrawing(p, systemId, "isometric", uses);
      if (assembly) {
        ensure(500);
        heading("Vista d'insieme · macchina e plenum");
        drawTechnical(
          assembly,
          452,
          machineName,
          { x: margin, width: usable },
          {
            plaque: [
              ["Macchina", machineName],
              ...group.map(
                (sheet): [string, string] => [
                  sheet.use === "supply" ? "Mandata" : "Ripresa",
                  bodyText(sheet),
                ],
              ),
            ],
          },
        );
        legend(
          [
            { label: "Macchina", color: rgb(0.93, 0.94, 0.945) },
            { label: "Plenum mandata", color: rgb(0.737, 0.847, 0.902) },
            { label: "Plenum ripresa", color: rgb(0.898, 0.824, 0.722) },
            ...(group.some((sheet) => sheet.directTerminal)
              ? [{ label: "Bocchetta diretta · sfilo", color: rgb(0.275, 0.337, 0.376) }]
              : []),
          ],
          [
            ["stacchi di mandata", "M"],
            ["stacchi di ripresa", "R"],
          ],
        );
        caption(
          "Vista esplosa: distacco grafico di 120 mm fra i corpi e la macchina, non una quota di montaggio.",
        );
      } else
        caption(
          "Vista d'insieme non disponibile: mancano ingombro macchina o attacchi quotati.",
        );
      for (const sheet of group) {
        const isSupply = sheet.use === "supply",
          label = isSupply ? "MANDATA" : "RIPRESA",
          geometry = sheet.geometry,
          inlet = geometry?.inlet ?? null,
          lateral =
            geometry?.ports.some(
              (port) => port.face === "left" || port.face === "right",
            ) ?? false,
          front = plenumTechnicalDrawing(p, systemId, "front", {
            use: sheet.use,
            label: `PLENUM ${label}`,
          });
        newPage(
          `Plenum di ${isSupply ? "mandata" : "ripresa"} · ${code} ${first.machineModel}`,
        );
        statCards([
          { label: "Corpo L × H × P mm", value: bodyText(sheet) },
          { label: "Stacchi", value: String(plenumPortCount(sheet)), note: sheet.directTerminal ? "più bocchetta diretta" : undefined },
          {
            label: "Quota",
            value:
              sheet.elevationM === null ? "n.d." : `${n(sheet.elevationM)} m`,
          },
          {
            label: "Raccordo macchina",
            value: inlet
              ? `${n(inlet.connectionWidthMm, 0)} × ${n(inlet.connectionHeightMm, 0)}`
              : "n.d.",
            note:
              inlet?.dimensionBasis === "flangeMountingSpan"
                ? "interasse flangia"
                : "apertura canale",
          },
        ]);
        if (front) {
          ensure(300);
          heading(
            `Vista frontale · plenum di ${isSupply ? "mandata" : "ripresa"}`,
          );
          drawTechnical(
            front,
            252,
            machineName,
            { x: margin, width: usable },
            {
              plaque: [
                ["Corpo", bodyText(sheet)],
                ["Stacchi", String(front.portCount)],
              ],
              dims: geometry?.bodyWidthMm && geometry.bodyHeightMm
                ? {
                    color: isSupply ? "#bcd8e6" : "#e5d2b8",
                    horizontal: geometry.bodyWidthMm,
                    vertical: geometry.bodyHeightMm,
                  }
                : undefined,
            },
          );
          legend([
            {
              label: "Corpo",
              color: isSupply
                ? rgb(0.737, 0.847, 0.902)
                : rgb(0.898, 0.824, 0.722),
            },
            { label: "Collari", color: rgb(0.87, 0.91, 0.925) },
          ]);
        } else
          caption(
            "Vista frontale non disponibile: mancano corpo, raccordo macchina o stacchi quotati.",
          );
        if (lateral) {
          // Senza macchina: il plenum occupa il foglio e le misure si leggono.
          const fromAbove = plenumTechnicalDrawing(p, systemId, "top", {
            use: sheet.use,
            label: `PLENUM ${label}`,
            machine: false,
          });
          if (fromAbove) {
            ensure(250);
            heading("Vista dall'alto · stacchi laterali");
            drawTechnical(
              fromAbove,
              230,
              machineName,
              { x: margin, width: usable },
              {
                dims: geometry?.bodyWidthMm && geometry.totalDepthMm
                  ? {
                      color: isSupply ? "#bcd8e6" : "#e5d2b8",
                      horizontal: geometry.bodyWidthMm,
                      vertical: geometry.totalDepthMm,
                    }
                  : undefined,
              },
            );
          }
        }
        if (sheet.directTerminal) {
          const terminal = sheet.directTerminal;
          const terminalCode = data.codes.get(terminal.id) ?? terminal.family;
          heading("Bocchetta diretta · sfilo");
          table(
            ["Bocchetta", "Posa", "Fronte L × P mm", "Collegamento"],
            [[
              `${terminalCode} · ${terminal.family}`,
              "Faccia inferiore del plenum",
              `${n(airTerminalFaceWidthMm(terminal), 0)} × ${n(terminal.heightMm, 0)}`,
              "Diretto · senza flessibile",
            ]],
            [0.26, 0.26, 0.21, 0.27],
          );
          caption("Lo sfilo è applicato al corpo: non viene conteggiato come stacco circolare.");
        }
        const ports = geometry?.ports ?? [];
        if (ports.length) {
          table(
            [
              "Stacco / faccia",
              "Ambiente / bocchette",
              "Ø / collare mm",
              "Portata m³/h",
              "Velocità",
            ],
            ports.map((port) => {
              const branch = port.branch,
                velocity =
                  branch.velocityMs ??
                  (branch.airflowM3h > 0
                    ? branch.airflowM3h /
                      3600 /
                      ((Math.PI * (port.diameterMm / 1000) ** 2) / 4)
                    : null),
                face =
                  port.face === "right"
                    ? "lato dx"
                    : port.face === "left"
                      ? "lato sx"
                      : port.face === "front"
                        ? "fronte"
                        : (port.face ?? "");
              return [
                face ? `${port.number} · ${face}` : String(port.number),
                branch.terminalIds.length
                  ? `${branch.roomName || "Ambiente"}; ${branch.terminalIds.map((id) => data.codes.get(id) ?? id).join(", ")}`
                  : "nessuna bocchetta collegata",
                `${n(port.diameterMm, 0)} / ${n(port.collarLengthMm, 0)}`,
                branch.airflowM3h > 0 ? n(branch.airflowM3h) : "—",
                velocity === null
                  ? "-"
                  : `${n(velocity)} m/s; ${velocity > sheet.result.settings.maxBranchVelocityMs ? "oltre criterio" : "entro criterio"}`,
              ];
            }),
            [0.14, 0.34, 0.17, 0.12, 0.23],
          );
        } else if (sheet.result.branches.length) {
          table(
            [
              "Stacco",
              "Ambiente / bocchette",
              "Ø mm",
              "Portata m³/h",
              "Velocità",
            ],
            sheet.result.branches.map((branch, index) => [
              String(index + 1),
              `${branch.roomName}; ${branch.terminalIds.map((id) => data.codes.get(id) ?? id).join(", ")}`,
              branch.diameterMm === null
                ? "da verificare"
                : n(branch.diameterMm, 0),
              n(branch.airflowM3h),
              branch.velocityMs === null
                ? "-"
                : `${n(branch.velocityMs)} m/s; ${branch.velocityMs > sheet.result.settings.maxBranchVelocityMs ? "oltre criterio" : "entro criterio"}`,
            ]),
            [0.15, 0.45, 0.16, 0.12, 0.12],
          );
        } else
          caption(
            sheet.directTerminal
              ? "Nessuno stacco circolare: la bocchetta è applicata direttamente al corpo."
              : "Nessuno stacco calcolato per questo lato: il corpo si quota sul solo raccordo macchina.",
          );
        caption(
          [
            `Mandata ${n(sheet.result.supplyAirflowM3h)} m³/h · ripresa ${n(sheet.result.returnAirflowM3h)} m³/h · macchina ${sheet.result.machineAirflowM3h === null ? "da verificare" : `${n(sheet.result.machineAirflowM3h)} m³/h`}`,
            sheet.placed
              ? ""
              : "Corpo proposto dal calcolo: confermare posizione e misure.",
          ]
            .filter(Boolean)
            .join(" · "),
        );
        if (inlet || sheet.result.issues.length)
          caption(
            [
              inlet ? inlet.drawingReference : "",
              ...sheet.result.issues.map((issue) => issue.message),
            ]
              .filter(Boolean)
              .join(" · "),
            7,
          );
      }
    }
  };
  /** Footer, numeri di pagina e salvataggio: comuni a dossier e plenum. */
  const finishDocument = () => {
    const pages = doc.getPages();
    pages.forEach((v, i) => {
      if (v === coverPage) return;
      page = v;
      const { width: pw } = v.getSize(),
        edge = pw > 700 ? 56 : 46;
      v.drawLine({
        start: { x: edge, y: 44 },
        end: { x: pw - edge, y: 44 },
        color: line,
        thickness: 0.6,
      });
      const center = `${variantLabel} · ${date.toLocaleDateString("it-IT")}`;
      const projectWidth =
        (pw - font.widthOfTextAtSize(safe(center), 7)) / 2 - edge - 14;
      let projectName = safe(p.name);
      if (font.widthOfTextAtSize(projectName, 7) > projectWidth) {
        while (
          projectName &&
          font.widthOfTextAtSize(projectName + "...", 7) > projectWidth
        )
          projectName = projectName.slice(0, -1);
        projectName += "...";
      }
      txt(projectName, edge, 28, 7, font, muted);
      const label = `${i + 1} / ${pages.length}`;
      txt(
        label,
        pw - edge - bold.widthOfTextAtSize(label, 7),
        28,
        7,
        bold,
        navy,
      );
      txt(
        center,
        (pw - font.widthOfTextAtSize(center, 7)) / 2,
        28,
        7,
        font,
        faint,
      );
    });
    if (coverPage) {
      page = coverPage;
      const count = `${pages.length} pagine`;
      txt(
        count,
        width - 56 - bold.widthOfTextAtSize(count, 7),
        24,
        7,
        bold,
        navy,
      );
    }
    return doc.save() as Promise<Uint8Array<ArrayBuffer>>;
  };
  if (isPlenums) {
    drawPlenumsCover();
    drawPlenums();
    return finishDocument();
  }
  drawCover();
  newPage("Sintesi del progetto");
  statCards([
    { label: "Ambienti", value: String(p.rooms.length) },
    {
      label: "Superficie netta · m²",
      value: n(data.totals.areaM2),
    },
    { label: "Volume netto · m³", value: n(data.totals.volumeM3) },
    {
      label: "Fabbisogno · kW",
      value: n(data.totals.loadW / 1000, 2),
      note: `${n(wattsToBtuh(data.totals.loadW), 0)} BTU/h`,
    },
  ]);
  caption(
    `Elaborato il ${date.toLocaleDateString("it-IT")} · ${
      p.projectSettings.thermalMethod === "uni12831-beta"
        ? "metodo UNI 12831 semplificato (beta)"
        : `coefficiente ${n(p.projectSettings.coefficientWm3)} W/m³`
    } · superfici e volumi netti interni${
      isSummary ? "" : " · metodo e limiti nella nota tecnica finale"
    }`,
  );
  if (!isSummary && data.provisionalRooms.length)
    notice(
      "Contorni aperti",
      `${data.provisionalRooms.length} ambienti con contorno aperto. I totali considerano solo gli ambienti chiusi; i dati precedenti degli ambienti aperti restano conservati per il recupero e non sono validabili.`,
      "error",
    );
  if (!isSummary) {
    txt("Stato dei controlli", margin, y - 4, 9, bold, navy);
    y -= 16;
    statusStrip(invalid, warnings);
    caption(
      invalid
        ? "Controlli non superati: il dettaglio è nella sezione Controlli del progetto."
        : "Nessun errore bloccante: il dettaglio è nella sezione Controlli del progetto.",
    );
  }
  if (options.variant === "summary") {
    // Customer tables retain catalog facts; diagnostic clauses stay in the complete dossier.
    const clientFacts = (value: string) =>
      value
        .split(/;\s*/)
        .filter(
          (clause) =>
            !/verific|orientativ|schematic|non (disponib|dichiarat|documentat|pubblicat|scelt|present)|da (collegare|completare|definire|riconfigurare)/i.test(
              clause,
            ),
        )
        .join("; ");
    heading("Ambienti e apparecchi scelti");
    if (p.rooms.length)
      table(
        ["Ambiente", "Misure interne m", "Netta m² / volume m³", "Carico kW"],
        p.rooms.map((room) => {
          const sides = roomMeasuredSides(p, room, "internal");
          return [
            room.conditioningExclusion
              ? `${room.name} — non climatizzato: ${room.conditioningExclusion.reason}`
              : room.name,
            room.geometryStatus === "unresolved"
              ? "—"
              : sides
                ? `${n(sides.width)} x ${n(sides.length)}; H ${n(room.heightM)}`
                : `Irregolare; H ${n(room.heightM)}`,
            room.geometryStatus === "unresolved"
              ? "—"
              : `${n(room.netAreaM2)} / ${n(room.volumeM3)}`,
            room.geometryStatus === "unresolved"
              ? "—"
              : n(room.designLoadW / 1000, 3),
          ];
        }),
        [0.3, 0.28, 0.25, 0.17],
      );
    else paragraph("Nessun ambiente inserito.", 9, muted);
    if (data.materials.length || data.accessories.length) {
      table(
        ["Descrizione / codici", "Quantità", "Dimensioni", "Caratteristiche"],
        [...data.materials, ...data.accessories].map((row) => [
          `${row.description.toLocaleUpperCase("it-IT")}; ${row.codes.join(", ")}${row.sku ? `; ${row.sku}` : ""}`,
          quantityText(row),
          clientFacts(row.dimensions ?? ""),
          clientFacts(row.details),
        ]),
        [0.28, 0.14, 0.19, 0.39],
        "Distinta materiali",
        true,
      );
    }
    for (const system of p.hydronicSystems ?? []) {
      const outdoor = system.outdoorUnit;
      const product = heatPumpProductAtVersion(
        system.productId,
        system.catalogVersion,
      );
      const point = product?.operatingPoints[system.operatingPointIndex];
      const capacity = point && heatPumpCapacity(point);
      heading(`Pompa di calore ${data.codes.get(system.id)} - ${system.name}`);
      statCards([
        {
          label: "Unità esterna",
          value: data.codes.get(outdoor.id) ?? "n.d.",
          note: `${p.floors.find((floor) => floor.id === outdoor.floorId)?.name} · quota ${n(outdoor.elevationM)} m`,
        },
        {
          label: "Punto operativo",
          value: point?.label ?? "n.d.",
        },
        {
          label: "Ventilconvettori",
          value: String(system.fanCoilIds.length),
          note:
            system.fanCoilIds.map((id) => data.codes.get(id) ?? id).join(", ") ||
            "nessuno",
        },
        {
          label: "Ambienti",
          value: String(system.roomIds.length),
          note: p.rooms
            .filter((room) => system.roomIds.includes(room.id))
            .map((room) => room.name)
            .join(", "),
        },
      ]);
      if (point && capacity)
        caption(
          `Potenze ${capacity.basis}: ${n(capacity.heatingW, 0)} W caldo / ${n(capacity.coolingW, 0)} W freddo. Condizioni caldo: ${point.heatingConditions}; freddo: ${point.coolingConditions}.`,
        );
    }
    const ductedSystems = p.hvacSystems.filter(
      (candidate) => candidate.type === "ducted",
    );
    // I dati degli impianti assenti non compaiono nel riepilogo.
    if (ductedSystems.length) {
      newPage("Bilanci e plenum dedicati");
      heading("Metri richiesti / installati e capacita reale");
      if (data.linearBalances.length)
        table(
          [
            "Sistema / funzione / modello",
            "Richiesti / installati m",
            "Portata richiesta / disponibile",
          ],
          data.linearBalances.map((balance) => [
            `${data.codes.get(balance.systemId)} ${balance.use === "supply" ? "mandata" : "ripresa"}; ${balance.familyCode}${balance.mixedModels ? "; modelli misti" : ""}`,
            `${n(balance.requiredM)} / ${n(balance.installedM)}`,
            `${n(balance.airflowM3h)} / ${n(balance.availableAirflowM3h)} m³/h`,
          ]),
          [0.38, 0.27, 0.35],
          undefined,
          true,
        );
      else
        caption(
          "Nessun bilancio lineare disponibile per i sistemi canalizzati configurati.",
        );
    }
    const separate = p.plenums.filter((pl) => pl.attachmentId !== undefined);
    if (separate.length) {
      heading("Plenum collegati");
      table(
        ["Plenum / elemento", "Dimensioni L x H x P", "Stacchi / quota"],
        separate.map((pl) => [
          `${data.codes.get(pl.id)} - ${pl.use === "supply" ? "mandata" : "ripresa"}; ${pl.attachmentId ? (data.codes.get(pl.attachmentId) ?? "elemento") : "da collegare"}`,
          `${n(pl.widthMm)} x ${n(pl.heightMm)} x ${n(pl.depthMm)} mm`,
          pl.directTerminalId
            ? `${directPlenumPortsText(pl)}; ${n(pl.elevationM ?? 0)} m`
            : `${pl.portCount ?? 1} x diam. ${pl.portDiameterMm ?? 160} mm; ${n(pl.elevationM ?? 0)} m`,
        ]),
        [0.38, 0.34, 0.28],
        undefined,
        true,
      );
    }
    for (const system of ductedSystems.filter(
      (s) => !separate.some((pl) => pl.systemId === s.id),
    )) {
      const plenum = calculateSupplyPlenum(p, system.id);
      const machineName = `${data.codes.get(system.id)} · ${system.manufacturer} ${plenum.machineModel ?? system.productId}`;
      const placed = p.plenums.find(
        (candidate) =>
          candidate.systemId === system.id && candidate.use === "supply",
      );
      const geometry = placed
        ? placedPlenumGeometry(p, placed)
        : plenum.machineGeometry;
      ensure(110);
      heading(
        `${data.codes.get(system.id)} - plenum ${placed ? data.codes.get(placed.id) : "proposto"}`,
      );
      caption(
        `${plenum.branches.length} attacchi richiesti / ${geometry?.ports.length ?? 0} disegnabili${placed ? "" : " · plenum proposto"}`,
        8.4,
      );
      statCards([
        {
          label: "Corpo L × H × P mm",
          value: placed
            ? `${n(placed.widthMm, 0)} × ${n(placed.heightMm, 0)} × ${n(placed.depthMm, 0)}`
            : "proposto",
        },
        {
          label: "Quota",
          value: placed ? `${n(placed.elevationM ?? 0)} m` : "n.d.",
        },
        {
          label: "Luce raccordo mm",
          value:
            geometry?.inlet?.clearOpeningWidthMm != null &&
            geometry.inlet.clearOpeningHeightMm != null
              ? `${n(geometry.inlet.clearOpeningWidthMm, 0)} × ${n(geometry.inlet.clearOpeningHeightMm, 0)}`
              : "non pubblicata",
        },
      ]);
      const front = plenumTechnicalDrawing(p, system.id, "front"),
        isometric = plenumTechnicalDrawing(p, system.id, "isometric");
      if (front && isometric) {
        ensure(250);
        heading("Viste del plenum");
        const top = y,
          half = (usable - 20) / 2;
        centered(
          "Vista frontale - tutti gli attacchi",
          margin + half / 2,
          top - 5,
          8.2,
          bold,
          navy,
        );
        centered(
          "Vista 3D isometrica del plenum",
          margin + half + 20 + half / 2,
          top - 5,
          8.2,
          bold,
          navy,
        );
        y = top - 22;
        drawTechnical(front, 170, machineName, { x: margin, width: half });
        const bottom = y;
        y = top - 22;
        drawTechnical(isometric, 170, machineName, {
          x: margin + half + 20,
          width: half,
        });
        y = Math.min(y, bottom);
      }
      ensure(110);
      table(
        ["Attacco / bocchette", "Ø nominale mm", "Portata m³/h"],
        plenum.branches.map((branch, index) => [
          `${index + 1} - ${branch.terminalIds.map((id) => data.codes.get(id) ?? id).join(", ")}`,
          branch.diameterMm === null ? "—" : n(branch.diameterMm),
          n(branch.airflowM3h),
        ]),
        [0.45, 0.3, 0.25],
      );
      const returnPlenum = p.plenums.find(
        (candidate) =>
          candidate.systemId === system.id && candidate.use === "return",
      );
      if (returnPlenum) {
        const returned = calculatePlenum(p, system.id, "return");
        ensure(48);
        paragraph(
          `Plenum di ripresa ${data.codes.get(returnPlenum.id)}: ${returned.branches.length} stacchi, corpo ${n(returnPlenum.widthMm)} × ${n(returnPlenum.heightMm)} × ${n(returnPlenum.depthMm)} mm.`,
          9,
        );
      }
    }
    drawFloorPlans();
  } else {
    heading("Riepilogo ambienti");
    if (p.rooms.length)
      table(
        [
          "Codice / stanza / piano",
          "Netta m²",
          "H m",
          "Volume m³",
          "Q kW / BTU/h",
        ],
        p.rooms.map((r, i) => [
          `A${i + 1} - ${r.name || "Senza nome"}\n${p.floors.find((f) => f.id === r.floorId)?.name}`,
          r.geometryStatus === "unresolved" ? "Da ricalcolare" : n(r.netAreaM2),
          n(r.heightM),
          r.geometryStatus === "unresolved" ? "Da ricalcolare" : n(r.volumeM3),
          r.geometryStatus === "unresolved"
            ? "NON VALIDABILE"
            : r.conditioningExclusion
              ? "Escluso"
              : `${n(r.designLoadW / 1000, 3)} / ${n(wattsToBtuh(r.designLoadW), 0)}`,
        ]),
        [0.38, 0.13, 0.1, 0.17, 0.22],
      );
    else paragraph("Nessun ambiente inserito.", 9, muted);
    if (p.rooms.length) {
      heading("Fabbisogno per ambiente");
      bars(
        p.rooms
          .filter((room) => room.geometryStatus !== "unresolved")
          .map((room) => ({
            label: room.name || "Senza nome",
            value: room.designLoadW / 1000,
          })),
        "kW",
        2,
      );
    }
    drawFloorPlans();
    for (const [index, r] of p.rooms.entries()) {
      newPage(`A${index + 1} - ${r.name || "Senza nome"}`);
      if (r.geometryStatus === "unresolved")
        notice(
          "Contorno aperto",
          "Dimensioni, volume e carico sotto sono quelli dell'ultima configurazione chiusa. Non sono dati attuali validabili. Richiudere il contorno e riconfigurare gli apparecchi prima di usare il dossier.",
          "error",
        );
      caption(
        `Piano ${p.floors.find((f) => f.id === r.floorId)?.name} · impianto ${{ none: "da definire", radiator: "radiatori", ducted: "canalizzato", split: "split", vrv: "VRV/VRF", fanCoil: "ventilconvettori", floorHeating: "pavimento radiante" }[r.systemType]}`,
                8.4,
      );
      if (r.conditioningExclusion)
        paragraph(
          `AMBIENTE NON CLIMATIZZATO — ${r.conditioningExclusion.reason}. Escluso dal fabbisogno da dimensionare; geometria e apparecchi conservati.`,
          11,
        );
      statCards([
        { label: "Superficie netta · m²", value: n(r.netAreaM2) },
        { label: "Volume netto · m³", value: n(r.volumeM3) },
        {
          label: r.roof ? "Gronda · m" : "Altezza · m",
          value: n(r.heightM),
          note: `perimetro ${n(r.perimeterM)} m`,
        },
        {
          label: "Fabbisogno · kW",
          value: r.conditioningExclusion
            ? "0"
            : n(r.designLoadW / 1000, 3),
          note: r.conditioningExclusion
            ? "ambiente non climatizzato"
            : `${n(wattsToBtuh(r.designLoadW), 0)} BTU/h`,
        },
      ]);
      if (r.roof)
        caption(
          `Tetto a due falde: gronda ${n(r.heightM)} m, colmo ${n(r.roof.ridgeHeightM)} m.`,
        );
      if (r.ceilingBands?.length)
        caption(
          `Controsoffitto a livelli: ${r.ceilingBands.map((b) => `${b.name} a ${n(b.elevationM)} m`).join("; ")}.`,
        );
      if (r.geometryStatus === "unresolved")
        caption("Carico precedente - NON VALIDABILE: richiudere il contorno.");
      else
        caption(
          r.conditioningExclusion
            ? "Carico 0 W per esclusione esplicita dell'operatore."
            : `Q = ${n(r.volumeM3, 2)} m³ × ${n(p.projectSettings.coefficientWm3)} W/m³ = ${n(r.designLoadW, 2)} W`,
        );
      {
        // Planimetria della stanza e render sulla stessa pagina, senza pagine separate.
        const bh = 150;
        const render = (options.renderImages ?? []).find(
          (item) => item.roomId === r.id,
        );
        const image = render ? await embedRender(render) : null;
        if (render) placedRenders.add(render);
        // Due righe: pianta a tutta larghezza, poi il render sotto.
        const rh = image
            ? Math.min(210, (usable * image.height) / image.width)
            : 0,
          rw = image ? (rh * image.width) / image.height : 0,
          bw = usable,
          total = bh + (image ? rh + 12 : 0);
        ensure(total + 34);
        const top = y;
        heading("Planimetria e render");
        const boxTop = y;
        const floorWalls = p.walls.filter((w) => w.floorId === r.floorId),
          floorRooms = p.rooms.filter((room) => room.floorId === r.floorId);
        const half = (usable - 14) / 2;
        for (const bx of [margin, margin + half + 14])
          page.drawRectangle({
            x: bx,
            y: boxTop - bh,
            width: half,
            height: bh,
            borderColor: lineStrong,
            borderWidth: 0.5,
          });
        // Disegna muri e stanze dentro un riquadro; la stanza corrente è evidenziata.
        const drawPlan = (
          bx: number,
          byTop: number,
          w: number,
          h: number,
          pts: Point[],
          pad: number,
          rooms: typeof floorRooms,
          lineScale: number,
        ) => {
          const x0 = Math.min(...pts.map((v) => v.x)) - pad,
            x1 = Math.max(...pts.map((v) => v.x)) + pad,
            y0 = Math.min(...pts.map((v) => v.y)) - pad,
            y1 = Math.max(...pts.map((v) => v.y)) + pad,
            sc = Math.min(w / (x1 - x0), h / (y1 - y0)),
            ox = bx + (w - (x1 - x0) * sc) / 2,
            oy = byTop - (h - (y1 - y0) * sc) / 2;
          const at = (v: Point) => ({
            x: ox + (v.x - x0) * sc,
            y: oy - (v.y - y0) * sc,
          });
          for (const room of [...rooms].sort(
            (u, v) => Number(u.id === r.id) - Number(v.id === r.id),
          )) {
            const outline =
              room.polygon
                .map((v, i) => {
                  const q = at(v);
                  return `${i ? "L" : "M"} ${q.x} ${841.89 - q.y}`;
                })
                .join(" ") + " Z";
            page.drawSvgPath(outline, {
              x: 0,
              y: 841.89,
              color: room.id === r.id ? rgb(0.78, 0.87, 0.97) : pale,
              borderColor: room.id === r.id ? blue : lineStrong,
              borderWidth: room.id === r.id ? 1.2 : 0.4,
            });
          }
          for (const wall of floorWalls) {
            // Taglia il muro al riquadro (Liang-Barsky): niente tratti fuori cornice.
            const dx = wall.end.x - wall.start.x,
              dy = wall.end.y - wall.start.y;
            let t0 = 0,
              t1 = 1;
            for (const [pp, qq] of [
              [-dx, wall.start.x - x0],
              [dx, x1 - wall.start.x],
              [-dy, wall.start.y - y0],
              [dy, y1 - wall.start.y],
            ] as const) {
              if (pp === 0) {
                if (qq < 0) t1 = -1;
              } else if (pp < 0) t0 = Math.max(t0, qq / pp);
              else t1 = Math.min(t1, qq / pp);
            }
            if (t0 >= t1) continue;
            page.drawLine({
              start: at({ x: wall.start.x + dx * t0, y: wall.start.y + dy * t0 }),
              end: at({ x: wall.start.x + dx * t1, y: wall.start.y + dy * t1 }),
              thickness: Math.min(lineScale * 2.5, Math.max(lineScale, wall.thickness * sc)),
              color: ink,
            });
          }
        };
        // Due riquadri affiancati: pianta della stanza e posizione nel piano.
        drawPlan(margin + 6, boxTop - 16, half - 12, bh - 22, r.polygon, 0.4, [r], 1);
        drawPlan(
          margin + half + 20,
          boxTop - 16,
          half - 12,
          bh - 22,
          [
            ...floorWalls.flatMap((w) => [w.start, w.end]),
            ...floorRooms.flatMap((room) => room.polygon),
          ],
          0.2,
          floorRooms,
          0.8,
        );
        txt("Ambiente", margin + 6, boxTop - 10, 6.5, font, muted);
        txt("Posizione nel piano", margin + half + 20, boxTop - 10, 6.5, font, muted);
        if (image)
          page.drawImage(image, {
            x: margin + (usable - rw) / 2,
            y: boxTop - bh - 12 - rh,
            width: rw,
            height: rh,
          });
        y = Math.min(top, boxTop) - total - 12;
        caption(
          "Pianta dell'ambiente; a destra la posizione nel piano, con l'ambiente evidenziato in azzurro. Nero: muri. Render orientativo, finiture illustrative.",
          7.5,
        );
      }
      const rad = p.radiators.filter((d) => d.roomId === r.id);
      if (rad.length) {
        heading("Radiatori");
        table(
          ["Codice / modello", "Elementi / DT", "L x H x P mm", "Potenza W"],
          rad.map((d) => [
            `${data.codes.get(d.id)} - ${d.manufacturer} ${d.family} (${d.productId})`,
            `${d.elements} / ${n(d.deltaTK)} K`,
            `${n(d.widthMm)} x ${n(d.heightMm)} x ${n(d.depthMm)}`,
            n(d.outputW),
          ]),
          [0.42, 0.17, 0.25, 0.16],
        );
        caption(
          `Potenza totale radiatori: ${n(rad.reduce((sum, d) => sum + d.outputW, 0))} W · resa al DT configurato · catalogo in Provenienze e versioni.`,
        );
      }
      const allocation =
        r.geometryStatus === "closed" ? ductedRoomAllocation(p, r.id) : null;
      if (allocation)
        caption(
          `Ripartizione canalizzato ${data.codes.get(allocation.system.id)}: ${n(allocation.airflowM3h)} m³/h sui ${n(allocation.system.airflowM3h!)} m³/h della macchina · punti mandata ${r.supplyPoints}, ripresa ${r.returnPoints}.`,
        );
      const air = p.airTerminals.filter((d) => d.roomId === r.id);
      if (air.length) {
        heading("Terminali aria");
        table(
          [
            "Codice / famiglia / posa",
            "Misura mm / quota m",
            "Q richiesto / disponibile",
            "Rumore / Pa",
          ],
          air.map((d) => [
            `${data.codes.get(d.id)} - ${d.family} ${d.use === "supply" ? "mandata" : "ripresa"}; ${d.mounting === "ceiling" ? "soffitto" : d.mounting === "wall" ? "parete" : "da riconfigurare"}; punto ${d.pointIndex === null ? "da riconfigurare" : d.pointIndex + 1}`,
            `${n(d.widthMm)} x ${n(d.heightMm)} x ${d.depthMm === null ? "n.d." : n(d.depthMm)}; quota ${d.elevationM === null ? "non disponibile" : n(d.elevationM) + " m"}`,
            `${n(d.requiredAirflowM3h)} / ${n(d.availableAirflowM3h)} m³/h${d.theoreticalLengthM === null ? "" : `; teorica ${n(d.theoreticalLengthM, 3)} m`}`,
            `${d.noiseLabel || (d.noiseDbA === null ? "non pubblicato" : n(d.noiseDbA))} dB(A); ${d.pressureDropPa === null ? "n.d." : n(d.pressureDropPa)} Pa`,
          ]),
          [0.31, 0.28, 0.24, 0.17],
        );
        caption(
          "Rumore di catalogo al punto operativo scelto; limite 37 dB(A) sulla sola mandata. Non è una verifica acustica in ambiente.",
        );
      }
      const units = p.hvacSystems.flatMap((s) =>
        s.fanCoilId
          ? []
          : s.indoorUnits
              .filter((d) => d.roomId === r.id)
              .map((d) => ({ s, d })),
      );
      if (units.length) {
        heading("Unità interne split e macchine canalizzate");
        table(
          ["Codice / sistema", "Modello", "L x H x P mm", "Compatibilità"],
          units.map(({ s, d }) => [
            `${data.codes.get(d.id)} / ${data.codes.get(s.id)}`,
            (hvacProductAtVersion(d.productId, d.catalogVersion)?.indoorModel ??
              splitIndoorAtVersion(d.productId, d.catalogVersion)?.model ??
              d.productId) + unitSize(d),
            `${n(d.widthMm)} x ${n(d.heightMm)} x ${n(d.depthMm)}`,
            s.compatibilityStatus === "verified"
              ? "verificata"
              : "NON VERIFICATA",
          ]),
          [0.2, 0.35, 0.25, 0.2],
        );
      }
      const fanCoils = (p.fanCoils ?? []).filter(
        (unit) => unit.roomId === r.id,
      );
      if (fanCoils.length) {
        heading("Ventilconvettori e comandi originali");
        table(
          [
            "Codice / modello / posa",
            "Ingombro / quota",
            "Punto operativo / potenze",
            "Comando / scheda",
          ],
          fanCoils.map((unit) => {
            const product = fanCoilProductAtVersion(
              unit.productId,
              unit.catalogVersion,
            );
            const point = product && fanCoilMaximumPoint(product).point;
            const control = unit.controllerId
              ? fanCoilControlAtVersion(unit.controllerId, unit.catalogVersion)
              : null;
            const expected =
              product && control ? controllerBoardFor(product, control) : null;
            return [
              `${data.codes.get(unit.id)} - ${product ? `${product.manufacturer} ${product.family} ${unit.sizePending ? "taglia da scegliere" : product.model}; ${product.pipes} tubi` : unit.productId}; ${unit.mounting === "wall" ? "parete" : "soffitto"}`,
              `${n(unit.widthMm)} x ${n(unit.heightMm)} x ${n(unit.depthMm)} mm; quota ${n(unit.elevationM)} m`,
              unit.sizePending
                ? "Taglia da scegliere dopo il collegamento delle bocchette"
                : point
                  ? `${point.label}; freddo ${n(point.coolingW)} W / caldo ${n(point.heatingW)} W; ${point.noiseDbA === null ? "rumore n.d." : `${n(point.noiseDbA)} dB(A)`}`
                  : "Dati storici non verificabili",
              unit.controllerId
                ? `${control ? `${control.manufacturer} ${control.series} ${control.model}` : unit.controllerId}; ${unit.controllerBoard ?? "scheda non scelta"}; ${expected && expected === unit.controllerBoard ? "documentato" : "DA VERIFICARE"}`
                : "Non scelto",
            ];
          }),
          [0.3, 0.2, 0.28, 0.22],
        );
        for (const unit of fanCoils) {
          const product = fanCoilProductAtVersion(
            unit.productId,
            unit.catalogVersion,
          );
          const point = product && fanCoilMaximumPoint(product).point;
          if (point && !unit.sizePending)
            caption(
              `${data.codes.get(unit.id)} - freddo: ${point.coolingConditions}; caldo: ${point.heatingConditions}; rumore: ${point.noiseConditions}.`,
            );
        }
      }
      if (!rad.length && !air.length && !units.length && !fanCoils.length)
        caption("Nessun apparecchio associato a questo ambiente.", 8.4);
    }
    newPage("Calcoli e bocchette");
    if (data.linearBalances.length) {
      heading("Metri lineari richiesti / installati");
      table(
        [
          "Sistema / funzione",
          "Richiesti m",
          "Installati m",
          "Margine m",
          "Esito",
        ],
        data.linearBalances.map((b) => [
          `${data.codes.get(b.systemId)} ${b.use === "supply" ? "mandata" : "ripresa"} (${b.familyCode})`,
          n(b.requiredM),
          n(b.installedM),
          `${b.marginM >= 0 ? "+" : ""}${n(b.marginM)}`,
          b.status === "deficit" ? "WARNING" : "sufficiente",
        ]),
        [0.39, 0.18, 0.18, 0.12, 0.13],
      );
      for (const b of data.linearBalances.filter((b) => b.mixedModels))
        caption(
          `${data.codes.get(b.systemId)} · modelli misti: capacità ${n(b.availableAirflowM3h)} / ${n(b.airflowM3h)} m³/h, equivalente installato ${n(b.equivalentInstalledM)} m.`,
        );
    }
    for (const system of p.hvacSystems.filter((s) => s.linearPlan)) {
      heading(`Proposta di ripartizione - ${data.codes.get(system.id)}`);
      caption(
        `Stato ${system.linearPlan!.status} · riparto proporzionale al carico, distinto dalle bocchette installate.`,
      );
      table(
        ["Stanza", "Funzione", "Metri suggeriti", "Portata m³/h"],
        system.linearPlan!.distribution.map((r) => [
          p.rooms.find((room) => room.id === r.roomId)?.name ??
            "Ambiente precedente",
          r.use === "supply" ? "Mandata" : "Ripresa",
          n(r.suggestedM),
          n(r.airflowM3h),
        ]),
        [0.4, 0.18, 0.2, 0.22],
      );
    }
    if (p.airTerminals.length) {
      heading("Bocchette scelte");
      table(
        [
          "Pezzo / stanza / modello",
          "Lunghezza / posa",
          "Stile / colore / finitura",
          "Posizione / collegamento",
        ],
        p.airTerminals.map((t) => [
          `${data.codes.get(t.id)} - ${p.rooms.find((r) => r.id === t.roomId)?.name}; ${t.family} / ${t.productId}`,
          `${n(t.widthMm, 0)} mm; ${t.mounting === "wall" ? "parete" : t.mounting === "ceiling" ? "soffitto" : "da verificare"}; ${t.decisionOrigin}`,
          `${t.style || "non scelto"}; ${t.color || "non scelto"}; ${t.finish || "non scelta"}${t.productCode ? `; codice ${t.productCode}` : ""}`,
          `quota ${t.elevationM === null ? "n.d." : n(t.elevationM)} m; ${n((t.rotation * 180) / Math.PI, 0)} gradi; ${t.plenumId ? data.codes.get(t.plenumId) : "plenum non collegato"}`,
        ]),
        [0.31, 0.2, 0.24, 0.25],
      );
    }
    heading("Quote interne utili");
    if (p.rooms.length)
      table(
        ["Ambiente", "Larghezza interna", "Lunghezza interna"],
        p.rooms.map((r) => {
          const sides = roomMeasuredSides(p, r, "internal");
          return [
            r.name,
            sides ? `${n(sides.width)} m` : "Contorno irregolare",
            sides
              ? `${n(sides.length)} m`
              : `Perimetro netto ${n(r.perimeterM)} m`,
          ];
        }),
        [0.4, 0.3, 0.3],
      );
    else paragraph("Nessun ambiente inserito.", 9, muted);
    // Senza sistemi configurati la pagina non viene creata: nessun dato inventato.
    // Le distribuzioni aerauliche dei ventilconvettori sono documentate nella
    // scheda dell'unità e nelle pagine plenum: nessun doppio conteggio.
    const scheduledSystems = p.hvacSystems.filter((s) => !s.fanCoilId);
    if (scheduledSystems.length) newPage("Sistemi HVAC");
    for (const s of scheduledSystems) {
      const product = hvacProductAtVersion(s.productId, s.catalogVersion),
        combination =
          s.type === "split"
            ? splitCombinationAtVersion(s.productId, s.catalogVersion)
            : null,
        vrvOutdoor =
          s.type === "vrv"
            ? vrvOutdoorAtVersion(s.productId, s.catalogVersion)
            : null,
        indoorModels =
          s.type === "vrv"
            ? s.indoorUnits
                .map(
                  (d) =>
                    vrvIndoorAtVersion(d.productId, d.catalogVersion)?.model ??
                    d.productId,
                )
                .join(" + ")
            : combination
              ? s.indoorUnits
                  .map(
                    (d) =>
                      splitIndoorAtVersion(d.productId, d.catalogVersion)
                        ?.model ?? d.productId,
                  )
                  .join(" + ")
              : (product?.indoorModel ?? s.productId),
        outdoorModel =
          product?.outdoorModel ??
          vrvOutdoor?.model ??
          combination?.outdoorModel ??
          "non verificabile",
        rawLoad = p.rooms
          .filter((r) => s.roomIds.includes(r.id))
          .reduce((sum, r) => sum + r.designLoadW, 0),
        // Più macchine sugli stessi ambienti: in scheda il carico per macchina.
        load =
          s.type === "ducted"
            ? rawLoad /
              machineLoadDivisor(p, s.roomIds, s.plannedMachines, s.id)
            : rawLoad;
      heading(
        `${data.codes.get(s.id)} - ${s.manufacturer} ${
          s.type === "ducted"
            ? "canalizzato"
            : s.type === "vrv"
              ? "VRV/VRF"
              : "split"
        }`,
      );
      paragraph(
        `Unità interna: ${indoorModels}; unità esterna: ${outdoorModel}. Stanze servite: ${p.rooms
          .filter((r) => s.roomIds.includes(r.id))
          .map((r) => r.name || r.id)
          .join(", ")}.`,
      );
      table(
        [
          "Q richiesto kW",
          "Freddo kW",
          "Caldo kW",
          "Portata m³/h",
          "Pressione statica Pa",
        ],
        [
          [
            n(load / 1000, 3),
            s.capacityW === null ? "Non dichiarata" : n(s.capacityW / 1000, 3),
            (vrvOutdoor?.heatingW ??
            product?.heatingCapacityW ??
            combination?.heatingCapacityW)
              ? n(
                  (vrvOutdoor?.heatingW ??
                    product?.heatingCapacityW ??
                    combination?.heatingCapacityW)! / 1000,
                  3,
                )
              : "n.d.",
            s.airflowM3h ? n(s.airflowM3h) : "n.d.",
            product?.staticPressurePa === null ||
            product?.staticPressurePa === undefined
              ? "n.d."
              : n(product.staticPressurePa),
          ],
        ],
        [0.2, 0.18, 0.18, 0.21, 0.23],
      );
      paragraph(
        `Abbinamento: ${s.compatibilityStatus === "verified" ? "verificato su dati di catalogo" : "NON VERIFICATO"}. Versione ${s.catalogVersion}. ${
          vrvOutdoor
            ? `Unità esterna ${vrvOutdoor.model}: ${vrvOutdoor.dimensionNote}`
            : (product?.technicalNotes ??
              combination?.notes ??
              "Dati storici di catalogo non disponibili: verificare il sistema prima dell'ordine.")
        }`,
        9,
      );
      if (vrvOutdoor) {
        const connected = s.indoorUnits.reduce(
          (sum, d) =>
            sum +
            (vrvIndoorAtVersion(d.productId, d.catalogVersion)
              ?.nominalCoolingW ?? 0),
          0,
        );
        paragraph(
          `VRV/VRF: rapporto di connessione ${((connected / vrvOutdoor.coolingW) * 100).toFixed(0)}% entro ${vrvOutdoor.minConnectionRatio}–${vrvOutdoor.maxConnectionRatio}%. Capacità nominale collegata ${(connected / 1000).toFixed(2)} kW. Le capacità per ambiente sono nominali; non si dichiara una capacità simultanea a carico parziale.`,
          9,
          muted,
        );
        table(
          [
            "Unità / ambiente",
            "Carico stanza kW",
            "Freddo nominale kW",
            "Caldo nominale kW",
          ],
          s.indoorUnits.map((d) => {
            const indoor = vrvIndoorAtVersion(d.productId, d.catalogVersion);
            return [
              `${data.codes.get(d.id)} - ${p.rooms.find((r) => r.id === d.roomId)?.name ?? d.roomId}`,
              n(
                (p.rooms.find((r) => r.id === d.roomId)?.designLoadW ?? 0) /
                  1000,
                3,
              ),
              indoor ? n(indoor.nominalCoolingW / 1000, 3) : "n.d.",
              indoor ? n(indoor.nominalHeatingW / 1000, 3) : "n.d.",
            ];
          }),
          [0.4, 0.2, 0.2, 0.2],
        );
      } else if (combination) {
        paragraph(
          `Combinazione ${combination.mode}; mercato fonte ${combination.region}. I codici e suffissi originali devono essere verificati per il mercato italiano prima dell'ordine.`,
          9,
          muted,
        );
        table(
          [
            "Unità / ambiente",
            "Carico stanza kW",
            "Freddo allocato kW",
            "Caldo allocato kW",
          ],
          s.indoorUnits.map((d, i) => [
            `${data.codes.get(d.id)} - ${p.rooms.find((r) => r.id === d.roomId)?.name ?? d.roomId}`,
            n(
              (p.rooms.find((r) => r.id === d.roomId)?.designLoadW ?? 0) / 1000,
              3,
            ),
            combination.indoorCoolingW[i] == null
              ? "n.d."
              : n(combination.indoorCoolingW[i] / 1000, 3),
            combination.indoorHeatingW[i] == null
              ? "n.d."
              : n(combination.indoorHeatingW[i] / 1000, 3),
          ]),
          [0.4, 0.2, 0.2, 0.2],
        );
      }
    }
    if (p.hydronicSystems?.length) {
      newPage("Pompe di calore e collegamenti idronici");
      for (const system of p.hydronicSystems) {
        const product = heatPumpProductAtVersion(
          system.productId,
          system.catalogVersion,
        );
        const point = product?.operatingPoints[system.operatingPointIndex];
        const capacity = point && heatPumpCapacity(point);
        heading(`${data.codes.get(system.id)} - ${system.name}`);
        caption(
          product
            ? `${product.manufacturer} ${product.family} ${product.model} · versione ${system.catalogVersion} · potenze da catalogo`
            : `Modello ${system.productId}; revisione ${system.catalogVersion} non disponibile.`,
          8.4,
        );
        table(
          [
            "Punto operativo",
            "Caldo / freddo",
            "Condizioni dichiarate",
            "COP / EER dichiarati",
          ],
          [
            [
              point?.label ?? "Non verificabile",
              capacity
                ? `${n(capacity.heatingW)} / ${n(capacity.coolingW)} W; potenze ${capacity.basis}`
                : "Non dichiarati",
              point
                ? `Caldo: ${point.heatingConditions}; freddo: ${point.coolingConditions}`
                : "Non documentate",
              point
                ? `${point.cop === null ? "n.d." : n(point.cop)} / ${point.eer === null ? "n.d." : n(point.eer)}`
                : "n.d.",
            ],
          ],
          [0.2, 0.2, 0.45, 0.15],
        );
        const outdoor = system.outdoorUnit;
        statCards([
          {
            label: "Unità esterna",
            value: data.codes.get(outdoor.id) ?? "n.d.",
            note: `${p.floors.find((floor) => floor.id === outdoor.floorId)?.name} · quota ${n(outdoor.elevationM)} m`,
          },
          {
            label: "Ingombro · mm",
            value: `${n(outdoor.widthMm, 0)} × ${n(outdoor.heightMm, 0)} × ${n(outdoor.depthMm, 0)}`,
          },
          {
            label: "Ambienti",
            value: String(system.roomIds.length),
            note: p.rooms
              .filter((room) => system.roomIds.includes(room.id))
              .map((room) => room.name)
              .join(", "),
          },
          {
            label: "Ventilconvettori",
            value: String(system.fanCoilIds.length),
            note:
              system.fanCoilIds
                .map((id) => data.codes.get(id) ?? id)
                .join(", ") || "nessuno",
          },
        ]);
        caption(
          "Il collegamento identifica gli apparecchi del circuito. Temperature acqua, portata, accumuli e perdite di carico restano da verificare.",
        );
      }
    }
    newPage("Distinta materiali - senza prezzi");
    table(
      [
        "Descrizione",
        "Codice / articolo",
        "Quantità",
        "Dimensioni",
        "Caratteristiche",
        "Locali",
      ],
      [...data.materials, ...data.accessories].map((m) => [
        m.description.toLocaleUpperCase("it-IT"),
        `${m.codes.join(", ")}${m.sku ? `
${m.sku}` : ""}`,
        quantityText(m),
        m.dimensions ?? "",
        m.details,
        m.locales.join(", "),
      ]),
      [0.26, 0.13, 0.1, 0.16, 0.23, 0.12],
      undefined,
      true,
    );
    caption(
      "Comprende gli apparecchi configurati e, per ogni radiatore, staffe, valvola, detentore e kit copritubo dalle finiture scelte: quantità in elementi, batterie fra parentesi. I codici degli accessori vanno verificati sul listino del produttore; attacchi, plenum, tubazioni e lavorazioni sono del progetto esecutivo.",
    );
    newPage("Controlli del progetto");
    const passedChecks = data.checks.filter((c) => c.status === "valid"),
      openChecks = data.checks.filter((c) => c.status !== "valid");
    statCards([
      { label: "Verifiche eseguite", value: String(data.checks.length) },
      { label: "Superate", value: String(passedChecks.length) },
      { label: "Avvisi", value: String(warnings) },
      { label: "Errori", value: String(invalid) },
    ]);
    const errors = openChecks.filter((c) => c.status === "invalid"),
      warningsByCode = new Map<string, string[]>();
    for (const check of openChecks)
      if (check.status === "warning") {
        const list = warningsByCode.get(check.code);
        if (list) list.push(check.message);
        else warningsByCode.set(check.code, [check.message]);
      }
    if (errors.length) {
      heading("Errori");
      table(
        ["Esito", "Codice", "Verifica"],
        errors.map((c) => ["ERRORE", c.code, c.message]),
        [0.11, 0.22, 0.67],
        undefined,
        true,
      );
    } else caption("Nessun errore bloccante.");
    if (warningsByCode.size) {
      heading("Avvisi");
      table(
        ["Esito", "Codice", "N.", "Messaggio"],
        [...warningsByCode].map(([code, messages]) => [
          "AVVISO",
          code,
          String(messages.length),
          messages[0],
        ]),
        [0.11, 0.2, 0.06, 0.63],
        undefined,
        true,
      );
    }
    if (data.unresolved.length)
      caption(
        `Provenienze storiche mancanti: ${data.unresolved.join(" · ")}`,
        7.2,
      );
    newPage("Provenienze e versioni");
    caption(
      `Progetto ${p.id} · schema ${p.schemaVersion} · versioni registrate: ${
        Object.entries(p.catalogVersions)
          .map(([k, v]) => `${k} ${v}`)
          .join(" · ") || "nessuna"
      }`,
      7.4,
    );
    if (data.dataQuality.length) {
      // Stesso stato per più terminali: una riga per gruppo, non una per pezzo.
      const qualityGroups = new Map<string, string[]>();
      for (const quality of data.dataQuality) {
        const key = `${quality.performance}\u001f${quality.geometry}\u001f${quality.price}`,
          codes = qualityGroups.get(key);
        if (codes) codes.push(quality.code);
        else qualityGroups.set(key, [quality.code]);
      }
      heading("Stato dei dati dei terminali");
      table(
        ["Terminali", "Prestazioni", "Geometria", "Prezzo"],
        [...qualityGroups].map(([key, codes]) => {
          const [performance, geometry, price] = key.split("\u001f");
          return [codes.join(", "), performance, geometry, price];
        }),
        [0.18, 0.26, 0.3, 0.26],
        undefined,
        true,
      );
    }
    if (data.sources.length) {
      heading("Documenti di catalogo");
      table(
        ["Produttore / tipo", "Revisione", "Pag.", "Acquisita"],
        data.sources.map((source) => [
          `${source.manufacturer} · ${source.sourceType}`,
          source.documentRevision ?? "non indicata",
          source.page === null || source.page === undefined
            ? "—"
            : String(source.page),
          source.retrievedAt ?? "non registrata",
        ]),
        [0.4, 0.26, 0.1, 0.24],
      );
      heading("Impronte e documenti");
      data.sources.forEach((source, index) => {
        caption(`${index + 1}. ${source.sourceUrl}`, 6.6);
        caption(`SHA-256 ${source.sha256}`, 6.4);
      });
    } else
      caption(
        "Nessun apparecchio con fonte tecnica risolta nella versione corrente del progetto.",
      );
    if (p.hvacSystems.some((system) => system.type === "ducted")) {
      heading("Criteri di confronto degli stacchi");
      for (const source of PLENUM_SOURCES)
        caption(`${source.title} · ${source.url}`, 7);
    }
    if (p.sourceFilesMetadata.length) {
      heading("File di planimetria importati");
      table(
        ["File", "Formato / dimensione", "Importazione"],
        p.sourceFilesMetadata.map((s) => [
          s.filename,
          `${s.sourceType}; ${s.sizeBytes} byte`,
          s.importedAt,
        ]),
        [0.42, 0.28, 0.3],
      );
    }
    const separatePlenums = p.plenums.filter(
      (pl) => pl.attachmentId !== undefined,
    );
    if (separatePlenums.length) {
      newPage("Plenum collegati");
      table(
        ["Elemento", "Collegato a", "Dimensioni (mm)", "Stacchi / quota"],
        separatePlenums.map((pl) => [
          `${data.codes.get(pl.id)} - ${pl.model ?? "Plenum"}`,
          `${pl.use === "supply" ? "Mandata" : "Ripresa"}; ${pl.attachmentId ? (data.codes.get(pl.attachmentId) ?? "elemento") : "da collegare"}`,
          `${n(pl.widthMm)} x ${n(pl.heightMm)} x ${n(pl.depthMm)}`,
          pl.directTerminalId
            ? `${directPlenumPortsText(pl)}; quota ${n(pl.elevationM ?? 0)} m`
            : `${pl.portCount ?? 1} x diam. ${pl.portDiameterMm ?? 160} mm; quota ${n(pl.elevationM ?? 0)} m`,
        ]),
        [0.25, 0.25, 0.25, 0.25],
      );
    }
    for (const system of p.hvacSystems.filter(
      (s) =>
        s.type === "ducted" &&
        !separatePlenums.some((pl) => pl.systemId === s.id),
    )) {
      const plenum = calculateSupplyPlenum(p, system.id);
      const machineName = `${data.codes.get(system.id)} · ${system.manufacturer} ${plenum.machineModel ?? system.productId}`;
      newPage(
        `Plenum mandata - ${data.codes.get(system.id) ?? ""} ${
          system.name ||
          p.rooms
            .filter((r) => system.roomIds.includes(r.id))
            .map((r) => r.name)
            .join(", ")
        }`,
      );
      paragraph(
        `Macchina: ${machineName}. ${plenum.branches.length} stacchi di mandata; ripresa separata: ${plenum.returnTerminalCount} bocchette. Stato: ${plenum.status === "ready" ? "dati mandata e ripresa completi" : "configurazione da completare"}.`,
      );
      const placed = p.plenums.find(
        (pl) => pl.systemId === system.id && pl.use === "supply",
      );
      const actualGeometry = placed
        ? placedPlenumGeometry(p, placed)
        : plenum.machineGeometry;
      const machine = system.indoorUnits[0];
      paragraph(
        placed
          ? `Plenum ${data.codes.get(placed.id)} - ${placed.model ?? "su misura"}; dimensioni scelte ${n(placed.widthMm, 0)} x ${n(placed.heightMm, 0)} x ${n(placed.depthMm, 0)} mm. Quota ${n(placed.elevationM ?? 0)} m, orientamento ${n((placed.rotation * 180) / Math.PI, 0)} gradi. Macchina dedicata ${data.codes.get(system.id)}${machine ? "" : "; posizione macchina da inserire"}.`
          : "Plenum non ancora posizionato: vista della proposta geometrica, da confermare dall'operatore.",
        9,
      );
      if (actualGeometry?.inlet) {
        const inlet = actualGeometry.inlet;
        paragraph(
          `Raccordo macchina ${n(inlet.connectionWidthMm, 0)} x ${n(inlet.connectionHeightMm, 0)} mm (${inlet.dimensionBasis === "flangeMountingSpan" ? "interasse montaggio flangia" : "apertura canale"}); luce interna ${inlet.clearOpeningWidthMm === null || inlet.clearOpeningHeightMm === null ? "non pubblicata: da verificare" : `${n(inlet.clearOpeningWidthMm, 0)} x ${n(inlet.clearOpeningHeightMm, 0)} mm`}. Transizione ${actualGeometry.transitionDepthMm === null ? "n.d." : n(actualGeometry.transitionDepthMm, 0)} mm; corpo ${actualGeometry.boxDepthMm === null ? "n.d." : n(actualGeometry.boxDepthMm, 0)} mm; collari ${n(actualGeometry.settings.collarLengthMm, 0)} mm. Quote di fabbricazione proposte; spessore lamiera e isolamento non dichiarati.`,
          9,
        );
        paragraph(
          `Riferimento attacco: ${inlet.drawingReference}. ${inlet.conditions}${inlet.sourceMetadata ? ` Fonte: ${inlet.sourceMetadata.sourceUrl}; pagina ${inlet.sourceMetadata.page ?? "n.d."}.` : " Quote inserite dall'operatore."}`,
          8,
          muted,
        );
        table(
          ["Attacco", "Bocchette collegate", "Diametro / collare mm"],
          actualGeometry.ports.map((port) => [
            `${port.number}${port.face === "right" ? " · lato dx" : port.face === "left" ? " · lato sx" : ""}`,
            port.branch.terminalIds
              .map((id) => data.codes.get(id) ?? id)
              .join(", "),
            `${n(port.diameterMm, 0)} / ${n(port.collarLengthMm, 0)}`,
          ]),
          [0.15, 0.55, 0.3],
        );
        paragraph(
          "Diametri nominali; diametro interno effettivo da confermare sul componente ordinato.",
          8,
          muted,
        );
      }
      for (const view of ["isometric", "top", "front"] as const) {
        const drawing = plenumTechnicalDrawing(p, system.id, view, {
          // Dall'alto la macchina schiaccia il plenum: resta solo il corpo.
          machine: view !== "top",
        });
        if (!drawing) {
          if (view === "isometric")
            paragraph(
              "Vista 3D plenum non disponibile: mancano dimensioni o attacchi verificati. Nessuna geometria sostitutiva inventata.",
              10,
              muted,
            );
          continue;
        }
        const blockHeight = view === "isometric" ? 230 : 170;
        ensure(blockHeight + 65, `Plenum - viste tecniche · ${machineName}`);
        heading(
          view === "isometric"
            ? "Vista 3D isometrica del plenum"
            : view === "front"
              ? "Vista frontale - tutti gli attacchi"
              : "Vista tecnica dall'alto",
        );
        drawTechnical(drawing, blockHeight, machineName);
        paragraph(
          `${drawing.portCount} attacchi disegnati / ${plenum.branches.length} richiesti. Numerazione corrispondente alla legenda e al modello 3D; attacchi senza dati non ricevono diametri inventati.`,
          9,
          muted,
        );
      }
      paragraph(
        `Criterio di confronto: velocita ${n(plenum.settings.maxBranchVelocityMs)} m/s; Q/3600 = v x pi x D²/4. Numero e diametri degli stacchi provengono dagli attacchi documentati della bocchetta o del suo plenum: una bocchetta puo avere piu stacchi. I diametri originali non vengono aumentati automaticamente; il minimo teorico serve alla verifica della velocita.`,
        9,
        muted,
      );
      if (plenum.branches.length) {
        for (let offset = 0; offset < plenum.branches.length; offset += 12) {
          const diagramBranches = plenum.branches.slice(offset, offset + 12);
          const columns = Math.min(4, diagramBranches.length);
          const rows = Math.ceil(diagramBranches.length / columns);
          const machineWidth = usable * 0.4;
          const machineLines = wrap(machineName, machineWidth - 20, 8.2, bold);
          const barHeight = Math.max(38, machineLines.length * 11 + 14);
          const blockHeight = barHeight + 30 + rows * 92;
          ensure(blockHeight, "Plenum - schema stacchi");
          const graphTop = y;
          page.drawRectangle({
            x: margin,
            y: graphTop - barHeight,
            width: machineWidth,
            height: barHeight,
            color: pale,
            borderColor: blue,
            borderWidth: 0.6,
          });
          machineLines.forEach((text, index) =>
            centered(
              text,
              margin + machineWidth / 2,
              graphTop -
                barHeight / 2 +
                (machineLines.length - 1) * 5.5 -
                3 -
                index * 11,
              8.2,
              bold,
              blue,
            ),
          );
          page.drawLine({
            start: {
              x: margin + machineWidth + 8,
              y: graphTop - barHeight / 2,
            },
            end: {
              x: margin + machineWidth + 28,
              y: graphTop - barHeight / 2,
            },
            color: cyan,
            thickness: 1.5,
          });
          page.drawRectangle({
            x: margin + machineWidth + 36,
            y: graphTop - barHeight,
            width: usable - machineWidth - 36,
            height: barHeight,
            color: pale,
            borderColor: cyan,
            borderWidth: 0.6,
          });
          centered(
            actualGeometry?.bodyWidthMm
              ? `PLENUM ${actualGeometry.bodyWidthMm}x${actualGeometry.bodyHeightMm}x${actualGeometry.totalDepthMm} mm`
              : "ATTACCO DA SPECIFICARE",
            margin + (usable + machineWidth + 36) / 2,
            graphTop - barHeight / 2 - 3,
            9,
            bold,
            blue,
          );
          const scale =
            24 / Math.max(63, ...plenum.branches.map((b) => b.diameterMm ?? 0));
          diagramBranches.forEach((branch, i) => {
            const x = margin + (usable / columns) * ((i % columns) + 0.5);
            const yy = graphTop - barHeight - 36 - Math.floor(i / columns) * 92;
            const radius =
              branch.diameterMm === null ? 14 : branch.diameterMm * scale;
            page.drawCircle({
              x,
              y: yy,
              size: radius,
              color: pale,
              borderColor: branch.verified ? cyan : muted,
              borderWidth: 1,
            });
            centered(String(offset + i + 1), x, yy - 3, 9, bold, blue);
            centered(
              branch.diameterMm === null
                ? "Ø da verificare"
                : `Ø ${branch.diameterMm} mm`,
              x,
              yy - 39,
              9,
              bold,
            );
            centered(
              `${n(branch.airflowM3h)} m³/h`,
              x,
              yy - 53,
              8,
              font,
              muted,
            );
            centered(
              branch.roomName.length > 22
                ? branch.roomName.slice(0, 21) + "…"
                : branch.roomName,
              x,
              yy - 67,
              8,
              font,
              muted,
            );
          });
          y -= blockHeight;
          paragraph(
            "Cerchi proporzionali ai diametri nominali. Corpo e transizione quotati sul raccordo macchina documentato. Verificare luce libera, flangia e percorsi prima della fabbricazione.",
            8,
            muted,
          );
        }
        table(
          [
            "Stacco / ambiente / bocchette",
            "Portata",
            "Ø nominale / teorico mm",
            "Velocita / esito",
          ],
          plenum.branches.map((b, i) => [
            `${i + 1}. ${b.roomName}; ${b.terminalIds.map((id) => data.codes.get(id) ?? id).join(", ")}; ${b.terminalModels.join(" / ")}`,
            `${n(b.airflowM3h)} m³/h`,
            b.diameterMm === null
              ? "Da verificare"
              : `${b.diameterMm} / ${b.minimumDiameterMm === null ? "n.d." : n(b.minimumDiameterMm, 0)}`,
            b.velocityMs === null
              ? "-"
              : `${n(b.velocityMs)} m/s; ${b.velocityMs > plenum.settings.maxBranchVelocityMs ? "oltre criterio" : "entro criterio"}`,
          ]),
          [0.4, 0.2, 0.2, 0.2],
        );
      }
      caption(
        [
          `Mandata ${n(plenum.supplyAirflowM3h)} m³/h · ripresa ${n(plenum.returnAirflowM3h)} m³/h · macchina ${plenum.machineAirflowM3h === null ? "da verificare" : `${n(plenum.machineAirflowM3h)} m³/h`}`,
          ...plenum.issues.map((issue) => issue.message),
        ].join(" · "),
      );
    }
    if (p.ducts?.length) {
      newPage("Canalizzazione collegata - percorsi di progetto");
      caption(
        "Percorsi geometrici del progetto: perdite di carico, pezzi speciali, sostegni e verifica esecutiva non si deducono dalla lunghezza.",
      );
      table(
        ["Canale / sistema", "Collegamenti", "Sezione", "Lunghezza / origine"],
        p.ducts.map((d) => {
          const length = ductLength(
            ductRoute(p, d),
            d.kind === "flexible" ? (d.diameterMm ?? 160) : undefined,
            d.flexibleProductId,
          );
          return [
            data.codes.get(d.id) ?? d.id,
            `${data.codes.get(d.systemId)} / ${data.codes.get(d.plenumId)} -> ${d.terminalId ? data.codes.get(d.terminalId) : "macchina"}`,
            d.shape === "circle"
              ? `Ø ${n(d.diameterMm ?? 0)} mm`
              : `${n(d.widthMm ?? 0)} x ${n(d.heightMm ?? 0)} mm`,
            `${length === null ? "Da correggere" : `${n(length)} m`} / ${d.decisionOrigin}`,
          ];
        }),
        [0.18, 0.34, 0.2, 0.28],
      );
      // Metri stimati di flessibile per ambiente servito, separando mandata e
      // ripresa: è la somma dei rami che arrivano alle bocchette della stanza.
      const flexibleByRoom = flexibleDuctMetersByRoom(p);
      if (flexibleByRoom.length) {
        heading("Tubi flessibili per ambiente");
        caption(
          "Lunghezza stimata lungo il percorso, mandata e ripresa; esclusi sfridi, sostegni e raccordi.",
        );
        table(
          ["Ambiente", "Mandata (m)", "Ripresa (m)", "Totale (m)"],
          flexibleByRoom.map((entry) => [
            entry.name,
            n(entry.supplyM),
            n(entry.returnM),
            n(entry.supplyM + entry.returnM),
          ]),
          [0.4, 0.2, 0.2, 0.2],
        );
      }
    }
    heading("Nota tecnica");
    caption(technicalNoteFor(p), 7.6);
  }
  if ((options.includePrices ?? !isSummary) && p.airTerminals.length) {
    const bill = calculateEcoclimaBom(p);
    const currency = (cents: number) => `${n(cents / 100, 2)} EUR`;
    newPage("Listino materiali Ecoclima");
    caption(
      `Revisione ${bill.revision ?? "non indicata"} · prezzi originali di listino, senza sconti · IVA da confermare sulla fonte`,
      8.4,
    );
    table(
      ["Articolo / modello", "Dimensioni", "Quantità", "Listino", "Importo"],
      bill.lines.map((line) => [
        `${line.label.toLocaleUpperCase("it-IT")}${line.sku ? ` (${line.sku})` : ""}${line.reason ? ` - ${line.reason}` : ""}`,
        line.dimensions ?? "Da verificare",
        line.quantity === null ? "Da verificare" : String(line.quantity),
        line.unitPriceCents === null
          ? "Da quotare"
          : currency(line.unitPriceCents),
        line.extendedPriceCents === null
          ? "Da completare"
          : currency(line.extendedPriceCents),
      ]),
      [0.42, 0.18, 0.1, 0.15, 0.15],
      undefined,
      true,
    );
    if (bill.complete && bill.totalCents !== null)
      statCards([{ label: "Totale listino", value: currency(bill.totalCents) }], 4);
    else
      statCards(
        [
          {
            label: "Subtotale con prezzo",
            value: currency(bill.knownSubtotalCents),
          },
          {
            label: "Voci da completare",
            value: String(bill.missingLineCount),
          },
        ],
        4,
      );
    for (const source of [
      ...new Map(
        bill.lines
          .filter((line) => line.sourceMetadata)
          .map((line) => [
            line.sourceMetadata!.sourceUrl,
            line.sourceMetadata!,
          ]),
      ).values(),
    ])
      caption(
        `Fonte listino: ${source.sourceUrl} · ${source.retrievedAt ?? "acquisizione non registrata"}`,
        6.8,
      );
  }
  for (const panorama of options.renderImages ?? []) {
    if (placedRenders.has(panorama)) continue;
    const image = await embedRender(panorama);
    const landscapeWidth = 841.89,
      landscapeHeight = 595.28;
    page = doc.addPage([landscapeWidth, landscapeHeight]);
    page.drawRectangle({
      x: 0,
      y: landscapeHeight - 22,
      width: landscapeWidth,
      height: 22,
      color: band,
    });
    tracked("AURIS", 42, landscapeHeight - 15, 6.6, bold, bandText, 1.1);
    const viewRight = "VISUALIZZAZIONE";
    tracked(
      viewRight,
      landscapeWidth - 42 - trackedWidth(viewRight, 6.6, bold, 1.1),
      landscapeHeight - 15,
      6.6,
      bold,
      navText,
      1.1,
    );
    const titleLines = wrap(panorama.title, landscapeWidth - 84, 18, bold);
    titleLines.forEach((line, index) =>
      txt(line, 42, landscapeHeight - 74 - index * 21, 18, bold, navy),
    );
    const imageMaxWidth = landscapeWidth - 84,
      imageMaxHeight = 405 - Math.max(0, titleLines.length - 2) * 22;
    const scale = Math.min(
      imageMaxWidth / image.width,
      imageMaxHeight / image.height,
    );
    const imageWidth = image.width * scale,
      imageHeight = image.height * scale;
    page.drawImage(image, {
      x: (landscapeWidth - imageWidth) / 2,
      y: 76 + (imageMaxHeight - imageHeight) / 2,
      width: imageWidth,
      height: imageHeight,
    });
    txt(
      isSummary
        ? "Render degli ambienti e degli impianti del progetto."
        : "Render della geometria di progetto. Finiture illustrative; muri e soffitti in sezione.",
      42,
      61,
      8,
      font,
      muted,
    );
    if (!isSummary)
      txt(
        "Visualizzazione orientativa: non sostituisce verifiche, quote e progetto esecutivo.",
        42,
        49,
        8,
        font,
        muted,
      );
  }
  return finishDocument();
}
