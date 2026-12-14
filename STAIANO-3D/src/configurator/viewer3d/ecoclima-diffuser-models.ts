import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";

/** Ecoclima terminals that have a Blender model (scripts/blender/ecoclima-diffusers.py, ecoclima-grilles.py). */
const families = {
  "edrc-round": ["EDRC", "EDRCS", "EDRCS THERM"],
  "edrc-square": ["EDRC-PQR", "EDRCS-PQR", "EDRCS-PQR THERM"],
  "edrf-round": ["EDRF", "EDRFB"],
  "edrf-square": ["EDRFQ", "EDRFQB"],
  "edra-round": ["EDRA"],
  "edra-square": ["EDRA-PQ"],
  "edcs-round": ["EDCS"],
  "edcs-square": ["EDCS-PQ"],
  "edqv-square": ["EDQV", "EDQV-PQ"],
  "edu-round": ["EDU", "EDU-M", "EDUB", "EDU-F", "EDU-S", "EDU-SM", "EDU-LFS"],
  "ede-square": ["EDE1", "EDE1R", "EDE2", "EDE2S", "EDE5", "EDE-FB"],
  "ede2-square": ["EDE2R"],
  "valve-round": ["EVVMC", "EVVRC"],
  "valve-abs": ["EVPMC"],
  "valve-inox": ["EAM-VRFN"],
  "edcf-round": ["EDCF"],
  "edcc-round": ["EDCC"],
  "edqf-square": ["EDQF1", "EDQF3"],
  "edqc-square": ["EDQC1"],
  "edea-round": ["EDEA-SD"],
  "edqm-square": ["EDQMQ"],
  "edqm-round": ["EDQMC"],
  "edfds-round": ["EDFDS"],
  "edsc-round": ["EDSC-C", "EDSC-CC"],
  "edsc-square": ["EDSC-Q"],
  "eadd-square": ["EADD"],
  "emv-pfs-round": ["EMV-PFS"],
  "evvair-round": ["EVVAIR-C"],
  "evvair-square": ["EVVAIR-Q"],
  "evvbor-round": ["EVVBOR"],
  "emv-bvs-round": ["EMV-BVS"],
  "evrea-square": ["EVREA"],
} as const;

export type EcoclimaDiffuserModel = keyof typeof families;
export const ecoclimaDiffuserModels = Object.keys(families) as EcoclimaDiffuserModel[];
export const ecoclimaDiffuserFamilies = Object.values(families).flat();

export function ecoclimaDiffuserModel(familyCode: string) {
  return ecoclimaDiffuserModels.find((model) => (families[model] as readonly string[]).includes(familyCode)) ?? null;
}

/** Families with a per-variant GLB (public/models/ecoclima/diffusers/<productId>.glb,
 * scripts/blender/ecoclima-diffusers.py): collar/opening/depth at catalog quotes. */
export const ecoclimaDiffuserVariantFamilies: readonly string[] = [
  "EDRA", "EDRA-PQ", "EDCS", "EDCS-PQ", "EDRC", "EDRCS", "EDRC-PQR", "EDRCS-PQR",
  "EDE1", "EDE1R", "EDE2", "EDE2R", "EDE2S", "EDE5",
];

/** Archetype GLB face bbox (mm) per model, from the generator constants: only the
 * aspect feeds the anisotropy gate, and every archetype is square-bbox. */
const archetypeFaceMm: Record<EcoclimaDiffuserModel, number> = {
  "edrc-round": 393, "edrc-square": 597, "edrf-round": 171, "edrf-square": 225,
  "edra-round": 250, "edra-square": 595, "edcs-round": 250, "edcs-square": 595,
  "edqv-square": 300, "edu-round": 139, "ede-square": 295, "ede2-square": 295,
  "valve-round": 200, "valve-abs": 200, "valve-inox": 200,
  "edcf-round": 300, "edcc-round": 300, "edqf-square": 300, "edqc-square": 300,
  "edea-round": 300, "edqm-square": 300, "edqm-round": 228, "edfds-round": 200,
  "edsc-round": 300, "edsc-square": 300, "eadd-square": 300,
  "emv-pfs-round": 240, "evvair-round": 228, "evvair-square": 230,
  "evvbor-round": 165, "emv-bvs-round": 160, "evrea-square": 185,
};

/** Face aspect mismatch between the placed item and a model bbox: 1 = proportional. */
export const ecoclimaDiffuserAnisotropy = (wMm: number, hMm: number, modelWmm: number, modelHmm: number) => {
  const item = wMm / hMm,
    model = modelWmm / modelHmm;
  return Math.max(item / model, model / item);
};

/** Diffuser GLB for a catalog variant: per-variant file when the family has one, else the
 * archetype — but only while the placed face stays proportional to the model (<= 1.15);
 * beyond that the caller falls back to the parametric sketch instead of a stretched GLB. */
export function ecoclimaDiffuserUrl(familyCode: string, productId: string, widthMm: number, heightMm: number) {
  const model = ecoclimaDiffuserModel(familyCode);
  if (!model || !(widthMm > 0) || !(heightMm > 0)) return null;
  const face = archetypeFaceMm[model];
  if (ecoclimaDiffuserAnisotropy(widthMm, heightMm, face, face) > 1.15) return null;
  return ecoclimaDiffuserVariantFamilies.includes(familyCode)
    ? `/models/ecoclima/diffusers/${productId}.glb`
    : `/models/ecoclima/diffusers/${model}.glb`;
}

/** Rectangular grilles and linear slot diffusers (scripts/blender/ecoclima-grilles.py): pitch of blades, bars, slats and holes is real, so each catalog variant has its own file, named after its id. */
export const ecoclimaGrilleFamilies = [
  "EBA", "EBV", "EBCV", "EBIA", "EBL", "EBLF", "EBLR", "EBLS", "EBL3",
  "EGA", "EGA6", "EGA1-4", "EGA50", "EGA50-3F", "EGA50-3S", "EGZ50", "EGZ100", "ETA", "EGS", "EDC1", "EDC2", "EDC3", "EDC4", "EDC5", "EDC6",
  "EAG", "EAL", "EAG-AL", "EAG-INOX", "EGQ", "EGQR", "EGQIF", "EGQ1-4", "EGQ-PUSH", "EGQR-PUSH", "EGF", "EGF-PUSH", "EGFR", "EGFR-PUSH", "EGFF", "EAGF", "EGA-ONE", "EGFC",
  "EDMP-P", "EDMP-C", "EDMF-S", "EDLH", "EDLSV", "EBP", "EBP-T",
  "EMV-S", "EMV-J", "EMV-350", "EAMV-V", "EDFLB-FL",
];
const grilleDims = (id: string) => {
  const match = /-(\d+)x(\d+)$/.exec(id);
  return match ? [Number(match[1]), Number(match[2])] as const : null;
};

export const ecoclimaGrilleUrl = (familyCode: string, productId: string) => {
  if (!ecoclimaGrilleFamilies.includes(familyCode)) return null;
  const url = (id: string) => `/models/ecoclima/${familyCode.toLowerCase()}/${id}.glb`;
  // Varianti del catalogo corrente: il GLB esiste (terminal-models-coverage).
  const known = airTerminalCatalog.families
    .find((family) => family.familyCode === familyCode)?.variants.map((variant) => variant.id) ?? [];
  if (known.includes(productId)) return url(productId);
  // Progetto salvato con una variante di un catalogo vecchio (es. EGA6 560x560,
  // mai generata): il viewer scala il GLB sulla faccia esatta, quindi il vicino
  // della stessa famiglia è visivamente equivalente. Scelta per area+aspect
  // (score log) tra i candidati entro il gate di anisotropia 1.15 dei diffusori;
  // senza misura target o candidati entro il gate: null, il caller cade sul
  // parametrico invece di un URL inventato che farebbe 404.
  const target = grilleDims(productId);
  if (!target) return null;
  const targetArea = target[0] * target[1];
  const targetAspect = target[0] / target[1];
  const score = (dims: readonly [number, number]) =>
    Math.abs(Math.log(targetArea / (dims[0] * dims[1]))) +
    Math.abs(Math.log(targetAspect / (dims[0] / dims[1])));
  const nearest = known
    .map((id) => ({ id, dims: grilleDims(id) }))
    .filter((entry) => entry.dims && ecoclimaDiffuserAnisotropy(target[0], target[1], entry.dims[0], entry.dims[1]) <= 1.15)
    .sort((a, b) => score(a.dims!) - score(b.dims!))[0];
  return nearest ? url(nearest.id) : null;
};

/** EAMV-V: the hood protrudes L1 (catalog originalDimensionsMm) beyond the frame plane; the viewer
 * shifts the model so the frame plane stays on the wall. Every other terminal: no offset. */
export const ecoclimaFrontOffsetMm = (familyCode: string, dimensions?: Readonly<Record<string, number>>) =>
  familyCode === "EAMV-V" ? dimensions?.L1 ?? 0 : 0;

/** Grilles delivered in white lacquer; the others are bare aluminium or steel. */
const lacquered = ["EBLF", "EBLR", "EBL3", "EGA", "EGA1-4", "EGS", "EAG", "EAL", "EAG-AL", "EGQ", "EGQR", "EGQIF", "EGQ1-4", "EGQ-PUSH", "EGQR-PUSH", "EGFR", "EGFF", "EAGF", "EGA-ONE", "EGFC", "EDMP-P", "EDMP-C", "EDMF-S", "EMV-S", "EMV-350", "EAMV-V", "EDFLB-FL", ...["EDC1", "EDC2", "EDC3", "EDC4", "EDC5", "EDC6"]];
export const ecoclimaGrilleIsNatural = (familyCode: string) => !lacquered.includes(familyCode);

/** Bare-metal terminals: no tint unless the project sets a colour. */
export const ecoclimaNaturalModels: readonly string[] = ["edu-round", "valve-inox"];

/** Custom-size gate for GLB terminals built at catalog quotes (EDLS/EDFL linears, EBL/EGF
 * grilles): beyond 1 mm on a gated axis the caller falls back to the parametric sketch
 * instead of stretching the model. Linear length along the run is free (the section is
 * extruded along it, commercial lengths vary); depth is gated only when the catalog
 * publishes a body depth and the item sets its own. */
export const terminalGlbDimensionsMatch = (dims: {
  linear: boolean;
  faceWidthMm: number;
  heightMm: number;
  depthMm?: number | null;
  variantFaceWidthMm?: number | null;
  variantFaceHeightMm?: number | null;
  variantDepthMm?: number | null;
}) =>
  (dims.variantFaceHeightMm == null || Math.abs(dims.heightMm - dims.variantFaceHeightMm) <= 1) &&
  (dims.linear || dims.variantFaceWidthMm == null || Math.abs(dims.faceWidthMm - dims.variantFaceWidthMm) <= 1) &&
  (dims.variantDepthMm == null || dims.depthMm == null || Math.abs(dims.depthMm - dims.variantDepthMm) <= 1);
