import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { ecoclimaDiffuserModel, ecoclimaGrilleUrl } from "./ecoclima-diffuser-models";

const publicFile = (url: string) => existsSync(`public${url}`);

/** Famiglie senza modello 3D: il viewer usa il corpo generico con i dettagli frontali. */
const withoutModel = /^(EGE|EVALI|EMV-(?!PFS$|BVS$|S$|J$|350$).+)$/;

test("ogni variante del catalogo Ecoclima ha il GLB che il viewer carica", () => {
  const missing: string[] = [];
  for (const family of airTerminalCatalog.families) {
    const code = family.familyCode;
    for (const variant of family.variants) {
      const diffuser = ecoclimaDiffuserModel(code), grille = ecoclimaGrilleUrl(code, variant.id);
      const urls = diffuser ? [`/models/ecoclima/diffusers/${diffuser}.glb`]
        : grille ? [grille]
        : code === "EDLS" ? [`/models/ecoclima/edls-${variant.slotWidthMm === 30 ? 30 : 20}-${variant.slotCount}.glb`]
        : /^EDFLB?(NA)?-\d+$/.test(code) ?[`/models/ecoclima/edfl-realistic-${variant.slotCount}.glb`]
        : [];
      if (!urls.length && !withoutModel.test(code)) missing.push(`${code}: nessun percorso 3D`);
      missing.push(...urls.filter((url) => !publicFile(url)).map((url) => `${variant.id}: ${url}`));
    }
  }
  expect(missing).toEqual([]);
});

test("variante EGA6 di un catalogo vecchio (560x560) ricade sul GLB vicino esistente", () => {
  // Il progetto utente salvava ecoclima-ega6-560x560: nessun GLB per quella
  // misura (il catalogo corrente non la prevede), ma il fallback non deve 404.
  // Per sola area vincerebbe 600x500/500x600 (aspect 1.2, fuori gate 1.15):
  // lo score area+aspect entro il gate sceglie il quadrato 600x600.
  const url = ecoclimaGrilleUrl("EGA6", "ecoclima-ega6-560x560");
  expect(url).not.toBeNull();
  expect(url).toContain("600x600");
  expect(url).not.toContain("600x500");
  expect(url).not.toContain("500x600");
  expect(publicFile(url!)).toBe(true);
});

test("id noto del catalogo corrente: URL esatto della variante", () => {
  const knownId = airTerminalCatalog.families
    .find((family) => family.familyCode === "EGA6")!.variants[0].id;
  expect(ecoclimaGrilleUrl("EGA6", knownId)).toBe(
    `/models/ecoclima/ega6/${knownId}.glb`,
  );
});

test("id legacy senza misura o famiglia ignota: null, niente URL inventati", () => {
  // Es. EAMV-V salvato senza suffisso -WxH: nessun bersaglio dimensionale.
  expect(ecoclimaGrilleUrl("EAMV-V", "ecoclima-eamv-v")).toBeNull();
  expect(ecoclimaGrilleUrl("EGXYZ", "ecoclima-egxyz-600x600")).toBeNull();
});

test("target fuori aspect da ogni candidato EGA6: null oltre il gate 1.15", () => {
  // 100x1000 (aspect 0.1) è oltre 1.15 da ogni variante EGA6 esistente.
  expect(ecoclimaGrilleUrl("EGA6", "ecoclima-ega6-100x1000")).toBeNull();
});
