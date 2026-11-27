// Intl.NumberFormat costa decine di microsecondi: nella pianta le etichette
// lo chiamano a ogni render, quindi si riusa per numero di cifre.
const numberFormats = new Map<number, Intl.NumberFormat>();
export const formatNumber = (value: number, digits = 2) => {
  let format = numberFormats.get(digits);
  if (!format) {
    format = new Intl.NumberFormat("it-IT", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
    numberFormats.set(digits, format);
  }
  return format.format(value);
};
export function numberFromForm(value: FormDataEntryValue | null): number {
  return Number(String(value ?? "").replace(",", "."));
}
