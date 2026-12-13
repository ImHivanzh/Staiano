import { RAL9016 } from "./use-surface-materials";

export type LinearTerminalFinish = {
  /** Colore del profilo (materiale Profile del modello). */
  profileColor: string;
  /** Metallo naturale EDFL senza colore: riflette, non va tinto. */
  natural: boolean;
  /** EDLS a scomparsa scura (default di piazzamento chiaro sconfitto). */
  edlsDark: boolean;
  /** Deflettore schiarito: solo se bianco e non EDLS scuro. */
  deflectorWhite: boolean;
  /** Colore dei deflettori: segue la finitura del profilo; null = materiale GLB. */
  deflectorColor: string | null;
  /** Flangia cartongesso in tinta intonaco: solo EDLS, mai EDFL. */
  gypsumPlaster: boolean;
};

/**
 * Finitura dei lineari Ecoclima (EDLS/EDFL) nel render: funzione pura,
 * testata senza GLB. Scheda Ecoclima EDLS/EDLSB rev.03-2025: EDLS (profileCode
 * EDLS*) telaio e deflettori neri RAL9005, EDLSB (profileCode EDLSB*) bianchi
 * RAL9016; un esadecimale esplicito dell'utente vince sempre. Senza
 * profileCode resta il comportamento storico: EDLS a scomparsa scura a
 * prescindere dal default chiaro RAL9016 di piazzamento.
 */
export function linearTerminalFinish({
  family,
  color,
  whiteModel,
  profileCode,
}: {
  family: "edls" | "edfl";
  color: string;
  whiteModel: boolean;
  profileCode?: string | null;
}): LinearTerminalFinish {
  const hex = /^#[0-9a-f]{6}$/i.test(color);
  const white =
    whiteModel || color === "RAL9016" || color.toLowerCase() === "#ffffff";
  const natural = !white && !color && family === "edfl";
  const edlsWhiteProfile =
    family === "edls" && /^EDLSB/i.test(profileCode ?? "");
  // Precedenza: esadecimale > RAL9005 esplicito > default da profileCode.
  // (RAL9016 esplicito resta sotto il look a scomparsa EDLS: è anche il
  // default di piazzamento, indistinguibile da una scelta esplicita.)
  const edlsDark =
    family === "edls" &&
    !hex &&
    (color === "RAL9005" || !edlsWhiteProfile);
  const profileColor = hex
    ? color
    : color === "RAL9005" || edlsDark
      ? "#171819"
      : edlsWhiteProfile
        ? RAL9016
        : white
          ? RAL9016
          : "#aeb7b9";
  return {
    profileColor,
    natural,
    edlsDark,
    deflectorWhite: (white || edlsWhiteProfile) && !edlsDark,
    deflectorColor: natural ? null : profileColor,
    gypsumPlaster: family === "edls",
  };
}
