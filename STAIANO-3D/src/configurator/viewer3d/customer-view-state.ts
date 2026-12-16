import { create } from "zustand";
import { z } from "zod";

/** Sole della scena: ora solare, giorno dell'anno, latitudine e rotazione del nord. */
export const sunSettingsSchema = z.object({
  hour: z.number().min(0).max(24),
  dayOfYear: z.number().min(1).max(365),
  latitude: z.number().min(-66).max(66),
  northDeg: z.number().min(0).max(360),
});

/** Fase F4 condivisa PC↔TV: anteprima (look, niente tracer) o render completo. */
export type PhotoStage = "preview" | "render";

/**
 * Il tracer è montato? Legacy coerente: `stage` assente (payload senza
 * fase) vale "render" ovunque — è anche il default dello schema, quindi
 * un payload vecchio con photo=true allinea tutti al comportamento
 * storico (render subito), PC e TV. `readOnly` resta in firma per i
 * chiamanti ma non influenza più la derivazione.
 */
export function photoMounted(
  photo: boolean,
  stage: PhotoStage | undefined,
  // Legacy coerente: readOnly non influenza più la derivazione (firma invariata).
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  readOnly: boolean,
): boolean {
  if (!photo) return false;
  return (stage ?? "render") === "render";
}

/** Stato della proiezione sulla TV: lo stesso valore vale per il PC e per la Vista Cliente. */
export const customerViewSchema = z.object({
  systemOn: z.boolean(),
  comfort: z.enum(["cool", "heat"]),
  tour: z.boolean(),
  explain: z.boolean(),
  /** Radiografia: pareti e controsoffitti trasparenti, impianto evidenziato. */
  xray: z.boolean().default(false),
  /** null = luce studio fissa, come prima della funzione. */
  light: sunSettingsSchema.nullable().default(null),
  /** F4: path tracing progressivo sull'inquadratura corrente. */
  photo: z.boolean().default(false),
  /**
   * Fase F4 propagata (Esc dal render = preview anche sulla TV).
   * Default "render": un payload vecchio con photo=true resta il
   * comportamento odierno (tracer subito).
   */
  photoStage: z.enum(["preview", "render"]).default("render"),
  /** Luci interne dei locali (tasto L): condivise PC↔TV come il sole. */
  interiorLights: z.boolean().default(true),
  /** Forza delle luci interne, scelta dal pannello del render. */
  interiorLevel: z.enum(["soft", "normal", "bright"]).default("normal"),
});
export type CustomerViewValues = z.infer<typeof customerViewSchema>;
/** `social` (orbita automatica in 9:16) e `recording` (registrazione del video) valgono solo sulla TV: non passano al PC. */
export type CustomerViewState = CustomerViewValues & {
  social: boolean;
  recording: boolean;
  /** Video con didascalie e invito finale (altrimenti solo immagini, logo e nome del negozio). */
  captions: boolean;
  /** Avanzamento della creazione del video, da 0 a 1. */
  progress: number;
};
// Transitorio: non sporca né salva il progetto.
export const useCustomerView = create<CustomerViewState>(() => ({
  systemOn: false,
  comfort: "cool",
  tour: false,
  explain: false,
  xray: false,
  light: null,
  photo: false,
  photoStage: "render",
  interiorLights: true,
  interiorLevel: "normal",
  social: false,
  recording: false,
  captions: true,
  progress: 0,
}));
export const customerViewValues = (): CustomerViewValues => {
  const {
    systemOn,
    comfort,
    tour,
    explain,
    xray,
    light,
    photo,
    photoStage,
    interiorLights,
    interiorLevel,
  } = useCustomerView.getState();
  return {
    systemOn,
    comfort,
    tour,
    explain,
    xray,
    light,
    photo,
    photoStage,
    interiorLights,
    interiorLevel,
  };
};
