import { z } from "zod";

// Dati dichiarati Conto Termico 3.0 (fonti produttore/GSE in
// catalog-data/energy-recovery/conto-termico-*.json): blocco opzionale per
// entità di catalogo. Assente/null = nessun dato dichiarato; i valori non
// vanno derivati qui (le derivazioni SCOP<>ηs restano nel dominio CT con flag).
const declared = z.number().finite().positive().nullable().optional();

export const contoTermicoSourceSchema = z.enum(["gree", "daikin", "gse"]);

/** PdC aria/acqua: valori per classe applicativa BT (W35) / MT (W55), Prated separati. */
export const heatPumpContoTermicoSchema = z.object({
  pratedKw: declared,
  pratedKwW35: declared,
  pratedKwW55: declared,
  scopW35: declared,
  scopW55: declared,
  etaSW35Percent: declared,
  etaSW55Percent: declared,
  seer: declared,
  gwp: declared,
  refrigerant: z.string().nullable().optional(),
  source: contoTermicoSourceSchema,
});

/** Aria/aria (split combo/outdoor, VRV, canalizzati ducted): unico SCOP/ηs dichiarato. */
export const airAirContoTermicoSchema = z.object({
  pratedKw: declared,
  scop: declared,
  etaSPercent: declared,
  gwp: declared,
  source: contoTermicoSourceSchema,
});

export type HeatPumpContoTermico = z.infer<typeof heatPumpContoTermicoSchema>;
export type AirAirContoTermico = z.infer<typeof airAirContoTermicoSchema>;
export type ContoTermicoDataSource = z.infer<typeof contoTermicoSourceSchema>;
