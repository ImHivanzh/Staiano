import { useState } from "react";
import {
  acousticUpperBound,
  type AirTerminalSolution,
} from "@/domain/air-terminals/size";
import { terminalPointStacchi } from "@/domain/air-terminals/commercial-bom";
import styles from "./RoomAirTerminals.module.css";

export function SizeButtons({
  label,
  values,
  value,
  onChange,
  recommended,
  unit = "mm",
  note,
}: {
  label: string;
  values: number[];
  value: number | null;
  onChange: (value: number) => void;
  recommended?: number | null;
  unit?: "mm" | "feritoie";
  /** Riga piccola sotto la misura, es. gli stacchi del plenum. */
  note?: (value: number) => string | undefined;
}) {
  return (
    <div className={styles.sizeChoices} role="group" aria-label={label}>
      <span className={styles.sizeLabel}>{label}</span>
      <div className={styles.sizeButtons}>
        {values.map((size) => {
          const text = `${size} ${unit === "feritoie" && size === 1 ? "feritoia" : unit}`;
          const extra = note?.(size);
          return (
            <button
              key={size}
              type="button"
              aria-label={extra ? `${text} · ${extra}` : text}
              aria-pressed={value === size}
              data-recommended={recommended === size ? "true" : undefined}
              onClick={() => onChange(size)}
            >
              {text}
              {extra && <small className={styles.sizeFlow}>{extra}</small>}
              {recommended === size && (
                <span className={styles.sizeBadge}>Consigliata</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const openingLabel = (code: string) =>
  /^D\d$/.test(code) ? `Apertura ${code}` : code;

/** Livelli di rumore presenti fra le soluzioni, dal più silenzioso. */
export function terminalNoiseLevels(solutions: AirTerminalSolution[]): number[] {
  return [
    ...new Set(
      solutions
        .map((item) => acousticUpperBound(item.operatingPoint))
        .filter((value): value is number => value !== null),
    ),
  ].sort((a, b) => a - b);
}

/**
 * Predefinito per famiglia: EDSC a 30 dB(A), lineari EDLS a 37 dB(A) — la riga
 * di progetto del catalogo. Altrove il più silenzioso fra 32 e 39 dB(A).
 */
export function defaultTerminalNoise(
  levels: number[],
  familyCode?: string,
): number | null {
  const familyLevel = familyCode?.startsWith("EDSC")
    ? 30
    : familyCode === "EDLS"
      ? 37
      : null;
  if (familyLevel !== null && levels.includes(familyLevel)) return familyLevel;
  return levels.find((value) => value >= 32 && value <= 39) ?? levels[0] ?? null;
}

/**
 * A parità di rumore l'apertura di progetto è D0 (EDSC-C/EDSC-Q): la taglia
 * resta la più piccola disponibile a quel livello, mai D1…D7 di default.
 */
export function preferredTerminalSolution(
  solutions: AirTerminalSolution[],
  noise: number | null,
): AirTerminalSolution | undefined {
  const atNoise =
    noise === null
      ? solutions
      : solutions.filter(
          (item) => acousticUpperBound(item.operatingPoint) === noise,
        );
  return (
    atNoise.find((item) => item.operatingPoint.settingCode === "D0") ??
    atNoise[0] ??
    solutions[0]
  );
}

export function TerminalSolutionChoices({
  solutions,
  value,
  onChange,
  recommended,
  linear,
  circular = false,
  familyCode,
  mounting,
  noise,
  onNoiseChange,
}: {
  solutions: AirTerminalSolution[];
  value: AirTerminalSolution;
  onChange: (index: number) => void;
  recommended?: AirTerminalSolution;
  linear: boolean;
  circular?: boolean;
  /** Famiglia del catalogo: decide il rumore predefinito (EDSC 30, EDLS 37). */
  familyCode?: string;
  /** Posa scelta: il plenum a parete e a soffitto può avere altri stacchi. */
  mounting?: "wall" | "ceiling";
  /** Rumore scelto dal pannello: i consigli e le misure seguono questo valore. */
  noise?: number | null;
  onNoiseChange?: (value: number) => void;
}) {
  const noiseValues = terminalNoiseLevels(solutions);
  const [ownNoise, setOwnNoise] = useState<number | null>(null);
  const requestedNoise = noise === undefined ? ownNoise : noise;
  const activeNoise =
    requestedNoise !== null && noiseValues.includes(requestedNoise)
      ? requestedNoise
      : defaultTerminalNoise(noiseValues, familyCode);
  const setNoise = onNoiseChange ?? setOwnNoise;
  // A parità di rumore restano le taglie disponibili a quel livello.
  const choices = linear
    ? solutions.filter(
        (item) =>
          activeNoise === null ||
          acousticUpperBound(item.operatingPoint) === activeNoise,
      )
    : solutions.filter(
        (item, index) =>
          solutions.findIndex(
            (other) => other.variant.id === item.variant.id,
          ) === index,
      );
  const atNoise = (variantId: string) => {
    const candidates = solutions.filter(
      (item) =>
        item.variant.id === variantId &&
        (activeNoise === null ||
          acousticUpperBound(item.operatingPoint) === activeNoise),
    );
    return (
      candidates.find((item) => item.operatingPoint.settingCode === "D0") ??
      candidates[0]
    );
  };
  // Punti della taglia scelta divisi per apertura (EDSC-C: D0…D7), senza mescolare le portate.
  const openingGroups: { code: string; items: AirTerminalSolution[] }[] = [];
  for (const item of solutions) {
    if (item.variant.id !== value.variant.id) continue;
    const code = item.operatingPoint.settingCode ?? "";
    const group = openingGroups.find((entry) => entry.code === code);
    if (group) group.items.push(item);
    else openingGroups.push({ code, items: [item] });
  }
  const rectangular =
    !linear &&
    !circular &&
    choices.every((item) => item.variant.widthMm && item.variant.heightMm) &&
    choices.some((item) => item.variant.widthMm !== item.variant.heightMm);
  const button = (item: AirTerminalSolution) => {
    const shown = linear ? item : (atNoise(item.variant.id) ?? item);
    const text = linear
      ? `${shown.variant.slotCount ?? 1} ${(shown.variant.slotCount ?? 1) === 1 ? "feritoia" : "feritoie"} · ${shown.variant.slotWidthMm ?? "—"} mm · ${shown.operatingPoint.airflowPerMeterM3h} m³/h per metro · ${shown.operatingPoint.noiseLabel} dB(A)`
      : item.variant.nominalDiameterMm || circular
        ? `Ø ${item.variant.nominalDiameterMm ?? item.variant.widthMm ?? item.variant.heightMm ?? "—"} mm`
        : item.variant.widthMm && item.variant.heightMm
          ? `${item.variant.widthMm} × ${item.variant.heightMm} mm`
          : item.variant.id;
    const selected = linear
      ? item === value
      : item.variant.id === value.variant.id;
    const advised = linear
      ? item === recommended
      : item.variant.id === recommended?.variant.id;
    const stacchi = familyCode
      ? terminalPointStacchi(familyCode, shown, mounting)?.label
      : undefined;
    return (
      <button
        type="button"
        aria-label={[
          text,
          rectangular ? `${shown.operatingPoint.airflowM3h} m³/h` : null,
          stacchi,
        ]
          .filter(Boolean)
          .join(" · ")}
        aria-pressed={selected}
        data-recommended={advised ? "true" : undefined}
        onClick={() => onChange(solutions.indexOf(linear ? item : shown))}
      >
        {text}
        {rectangular && (
          <small className={styles.sizeFlow}>
            {shown.operatingPoint.airflowM3h} m³/h
          </small>
        )}
        {stacchi && <small className={styles.sizeFlow}>{stacchi}</small>}
        {advised && <span className={styles.sizeBadge}>Consigliata</span>}
      </button>
    );
  };
  // EDSC-C: in evidenza solo D0; le altre aperture si aprono da «Altre aperture».
  // Il gruppo del punto scelto resta visibile, altrimenti la selezione sparirebbe.
  const primaryGroup =
    openingGroups.find((group) => group.code === "D0") ?? openingGroups[0];
  const selectedGroup = openingGroups.find((group) =>
    group.items.includes(value),
  );
  const visibleGroups = openingGroups.filter(
    (group) => group === primaryGroup || group === selectedGroup,
  );
  const otherGroups = openingGroups.filter(
    (group) => !visibleGroups.includes(group),
  );
  const openingGroup = ({ code, items }: (typeof openingGroups)[number]) => (
    <div
      key={code}
      className={styles.sizeChoices}
      role="group"
      aria-label={code ? openingLabel(code) : "Prestazioni"}
    >
      {code && <span className={styles.sizeLabel}>{openingLabel(code)}</span>}
      <div className={styles.sizeButtons}>
        {items.map((item) => (
          <button
            type="button"
            key={item.variant.operatingPoints.indexOf(item.operatingPoint)}
            aria-pressed={item === value}
            onClick={() => onChange(solutions.indexOf(item))}
          >
            {item.operatingPoint.airflowM3h} m³/h ·{" "}
            {item.operatingPoint.noiseLabel} dB(A)
          </button>
        ))}
      </div>
    </div>
  );
  const widths = [
    ...new Set(choices.map((item) => item.variant.widthMm!)),
  ].sort((a, b) => a - b);
  const heights = [
    ...new Set(choices.map((item) => item.variant.heightMm!)),
  ].sort((a, b) => a - b);
  return (
    <div
      className={styles.sizeChoices}
      role="group"
      aria-label="Soluzione terminale"
    >
      {noise === undefined && noiseValues.length > 1 && (
        <label className={styles.sizeNoise}>
          <span>Rumore massimo</span>
          <select
            aria-label="Rumore massimo della lista taglie"
            value={activeNoise ?? ""}
            onChange={(event) => {
              const level = Number(event.target.value);
              setNoise(level);
              // La lista lineare mostra un solo livello: la taglia segue.
              if (!linear) return;
              const index = solutions.findIndex(
                (item) =>
                  acousticUpperBound(item.operatingPoint) === level,
              );
              if (index >= 0) onChange(index);
            }}
          >
            {noiseValues.map((value) => (
              <option key={value} value={value}>
                {value} dB(A)
              </option>
            ))}
          </select>
        </label>
      )}
      {rectangular ? (
        <div className={styles.sizeTable}>
          <table>
            <caption>
              Taglie nominali · larghezza × altezza (mm) · portata (m³/h)
              {activeNoise !== null ? ` a ${activeNoise} dB(A)` : ""}
            </caption>
            <thead>
              <tr>
                <th scope="col">H / L</th>
                {widths.map((width) => (
                  <th key={width} scope="col">
                    {width}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {heights.map((height) => (
                <tr key={height}>
                  <th scope="row">{height}</th>
                  {widths.map((width) => {
                    const item = choices.find(
                      (choice) =>
                        choice.variant.widthMm === width &&
                        choice.variant.heightMm === height,
                    );
                    const shown = item && atNoise(item.variant.id);
                    return (
                      <td key={width}>{shown ? button(shown) : "—"}</td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={styles.sizeButtons}>
          {choices.map((item) => (
            <div
              key={`${item.variant.id}-${item.variant.operatingPoints.indexOf(item.operatingPoint)}`}
            >
              {button(item)}
            </div>
          ))}
        </div>
      )}
      {!linear && (
        <div role="group" aria-label="Prestazioni della taglia">
          {visibleGroups.map(openingGroup)}
          {otherGroups.length > 0 && (
            <details className={styles.sizeChoices}>
              <summary>Altre aperture</summary>
              {otherGroups.map(openingGroup)}
            </details>
          )}
        </div>
      )}
    </div>
  );
}
