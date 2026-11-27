# Audit tecnico delle schede Daikin, Mitsubishi Electric, Gree, Olimpia Splendid e Innova

**Data:** 27 novembre 2026  
**Ambito:** voci dei cinque produttori usate da `catalog-data/generated/splits.json`, `vrv.json`, `heat-pumps.json`, `fan-coils.json`, `hvac.json` e `split-series-presentation.json`, caricate dagli schemi in `src/domain/catalogs/`.  
**Fonti primarie:** 32 documenti citati dai cataloghi (PDF, HTML, estratti), `catalog-data/sources-manifest.json`, verifica puntuale sulle pagine ufficiali dei produttori.  
**Esito in una riga:** i dati split, ventilconvettori e canalizzabili sono fedeli alle schede; restano tre difetti sistematici alti (18 VRV e 21 pompe di calore con larghezza/altezza invertite, 11 VRV con rapporti di connessione appiattiti), nove valori di mandata massima errati e alcune lacune di copertura. Nessun documento citato è assente.

Non ho modificato cataloghi, codice o dati e non ho eseguito commit.

---

## 1. Sintesi e conteggi

| Voce | Conteggio |
|---|---:|
| Produttori esaminati | 5 |
| Documenti distinti citati | 32 (Daikin 8, Mitsubishi Electric 7, Gree 9, Olimpia Splendid 1, Innova 7) |
| Voci di catalogo esaminate | 2.860, più 13 schede di presentazione |
| — split | 123 interne, 104 esterne, 2.472 combinazioni |
| — VRV | 18 esterne, 7 interne |
| — pompe di calore | 50 (Daikin 32, Gree 18) |
| — ventilconvettori | 65 (Innova 43, Olimpia Splendid 22) |
| — canalizzabili | 21 (Daikin 7, Mitsubishi Electric 7, Gree 7) |
| Quote confrontate (3 per unità) | 1.164 |
| Capacità/prestazioni confrontate | circa 1.330 |
| Condizioni, etichette e note confrontate | circa 300 |
| Combinazioni verificate a campione | 30 righe su 2.472 (Daikin MXM, Mitsubishi MXZ, Gree Free Match) |
| Difformità alte | 3 difetti sistematici, 50 record (18 VRV + 11 rapporti VRV + 21 pompe di calore) |
| Difformità medie | 6 |
| Difformità basse | 9 |
| Valori numerici errati in split, ventilconvettori e canalizzabili | **0** |
| Dati mancanti con fonte ufficiale | 1.158 rapporti di connessione, 133 massimi Gree, 86 punti Innova, 20 profondità di incasso |
| Documenti citati mancanti | 0 |
| Campi non reperiti | 5 (elencati al §5.5) |

**Conclusione.** Il catalogo split è il più solido: nessuna quota o capacità errata, comprese le taglie Daikin FTXM42A/FTXM50A che la cella unificata di pagina 51 del catalogo 2025 rende ambigue (la tabella ufficiale FTXM-A conferma 804 mm per 42/50 e 997 mm per 60/71, quindi i valori dell'app sono corretti). I problemi gravi sono concentrati su VRV e pompe di calore Daikin: inversione larghezza/altezza, rapporti di connessione VRV non letti per taglia e due affermazioni di temperatura di mandata sbagliate. Le lacune restanti sono di copertura e di tracciabilità delle fonti, non di valore.

**Priorità pratica.** Le tre correzioni che cambiano disegno o dimensionamento sono VRV quote, VRV rapporti e pompe di calore Daikin quote. Le altre riguardano schede informative o copertura. Ventilconvettori Olimpia/Innova e canalizzabili non hanno errori numerici: le loro lacune sono di copertura (punti Innova, varianti Olimpia) e di foto.

---

## 2. Inventario dei documenti e delle voci che li citano

Le pagine sono quelle **stampate** nel PDF. Tutti i documenti elencati sono presenti in `catalog-data/sources` e il manifest è allineato (`node scripts/catalog-sources.mjs check` → 672 documenti).

| Produttore | Documento | File locale | Pagine | Revisione / data | Voci che lo citano |
|---|---|---|---:|---|---|
| Daikin | Catalogo Residenziale 2025 | `sources/hvac/daikin-residential-2025.pdf` | 300 | `202501 … 20250429` (aprile 2025) | 31 interne e 39 esterne split, 25 VRV, 32 pompe di calore, 7 canalizzabili, 5 presentazioni |
| Daikin | Leaflet Perfera 2025 | `sources/splits/daikin-perfera-2025.pdf` | 6 | file `20250319` | 7 esterne RXM |
| Daikin | Tabelle di Combinazione 2025 | `sources/splits/daikin-combinations.pdf` | 52 | file `20251117` | 1.025 combinazioni multi |
| Daikin | Disegni FBA-A(9) e FBA-A | `sources/daikin/fba*.pdf` | 1 ciascuno | 3D094988B, 3D094918B, 3D094983B, 3D094915B, 3D094914B | 7 canalizzabili FBA |
| Mitsubishi Electric | MSZ-AY brochure Italia | `sources/mitsubishi-electric/MSZ_AY_ITA_web-f93a90f5.pdf` | 20 | I-2508282 (2025) | 6 interne VGKP, 5 mono, 1 presentazione |
| Mitsubishi Electric | Residential Product Catalogue 2025 (UK) | `sources/mitsubishi-electric/5518-871c8dcd.pdf` | 84 | V8, 2025 | 21 interne, 17 esterne, 17 combinazioni mono |
| Mitsubishi Electric | MXZ Combination Chart | `sources/mitsubishi-electric/1050-61d4cc7f.pdf` | 58 | library document 1050 | 1.224 combinazioni MXZ |
| Mitsubishi Electric | Scheda MXZ-F | `sources/splits/mitsubishi-mxz-sheet-2024.pdf` | 2 | 19/11/2024 | 8 esterne MXZ |
| Mitsubishi Electric | Scheda PEAD-M JA2 | `sources/mitsubishi-electric/scheda_tecnica_5027-dda8969e.pdf` | 2 | pagina 41–42 listino | 7 canalizzabili PEAD-M |
| Mitsubishi Electric | Disegni PEAD-M | `sources/mitsubishi-electric/4173-10bbd3cb.pdf` | 2 | maggio 2024 | 7 raccordi di mandata |
| Mitsubishi Electric | Guida pratica DX ottobre 2025 | `sources/splits/mitsubishi-dx-2025.pdf` | 132 | ottobre 2025, pagina 16 | fonte secondaria dei 1.224 MXZ |
| Gree | Brochure PULAR 2026 | `sources/gree/Brochure_PULAR_2026_web-4115411e.pdf` | 16 | 03/2026 | 4 interne, 4 esterne, 4 mono |
| Gree | Catalogo residenziale 2026 | `sources/gree/Brochure_RESIDENZIALE_Gree_2026_web-fab85621.pdf` | 60 | 2026 | 8 interne Clivia/Airy, 8 esterne, 8 mono, 4 presentazioni |
| Gree | Scheda Free Match 2026 | `sources/gree/Free_Match_UE_scheda_prodotto_2026-dcedf849.pdf` | 18 | 2026 | 133 combinazioni multi, 7 esterne |
| Gree | Brochure VERSATI V 2025 | `sources/gree/GREE_Brochure_VersatiV_2025-d7d4778e.pdf` | 24 | 2025 | 10 pompe di calore |
| Gree | Service Manual VERSATI III Split | `sources/gree/Service_20Manual_20for_20VERSATI_20R32_20SPLIT-781db69b.pdf` | 126 | technical data p. 9 | 4 pompe di calore |
| Gree | Service Manual VERSATI III All In One | `sources/gree/service_20manual_20for_20versati_20split_20all_20in_20one-5451e894.pdf` | 120 | technical data p. 9 | 4 pompe di calore |
| Gree | Service Manual Free Match 14–28K | `sources/splits/gree-free-match-service-14-28.pdf` | 71 | rev01 | 5 esterne GWHD |
| Gree | U-Match VI Technical Sales Guide | `sources/gree/U-Match_6_technical_sales_guide-6ac1d6dc.pdf` | 129 | edizione U-Match VI | 7 canalizzabili |
| Gree | IM U-Match Duct | `sources/gree/IM_U-Match-Duct-b2c16307.pdf` | 68 | 2025 | 7 raccordi di mandata |
| Olimpia Splendid | Catalogo Bi2 gennaio 2026 | `sources/olimpia-splendid/IT_Bi2-a6376706.pdf` | 50 | gennaio 2026 | 22 ventilconvettori |
| Innova | Catalogo AirLeaf 2026 | `sources/fan-coils/innova-airleaf-2026.pdf` | 48 | file `260515170522` (maggio 2026) | 43 ventilconvettori, 3 comandi |
| Innova | Manuale AirLeaf a vista | `sources/fan-coils/innova-airleaf-visible-manual-2026.pdf` | 50 | N421097A Rev.06 03-2026 | 10 installazioni a soffitto |
| Innova | Manuale AirLeaf incasso | `sources/fan-coils/innova-airleaf-concealed-manual-2026.pdf` | 48 | N421098A Rev.07 03-2026 | 10 installazioni a soffitto, profondità incasso |
| Innova | Manuale comandi AirLeaf RS | `sources/innova/N420927A_…pdf` | 80 | Rev.10 | 3 comandi M7 |
| Innova | Pagine prodotto Filomuro, Filomuro XL, Filomuro Incasso | `sources/innova/*.html` | — | acquisite 27/10/2026 | 8 ventilconvettori |

**Documenti presenti ma non citati.** Le cartelle contengono anche altri file (per esempio `sources/hvac/daikin-fba*.pdf`, duplicati byte-identici dei disegni Daikin, `sources/fan-coils/olimpia-bi2.pages.json` e le pagine HTML AirLeaf SL/SLI/SLS, presenti ma non citate dai cataloghi correnti). Non sono usati dai cataloghi e non sono stati conteggiati. Il manifest generale ha 672 documenti: i 32 di questo audit sono quelli effettivamente richiamati dai cinque produttori.

**URL di origine dei documenti principali** (dal manifest, verificati il 27/11/2026).

- Daikin, Catalogo Residenziale 2025: <https://www.daikin.it/content/dam/DACI-Internet/Download/catalogo-generale-2025/202501%20Catalogo%20Residenziale%2020250429.pdf>
- Daikin, Leaflet Perfera 2025: <https://www.daikin.it/content/dam/DACI-Internet/Download/residenziale/20250319%20Leaflet%20Perfera%202025.pdf>
- Daikin, Tabelle di Combinazione 2025: <https://www.daikin.it/content/dam/DACI-Internet/Download/residenziale/20251117%20Tabelle%20di%20Combinazione%202025_%2017-11.pdf>
- Daikin, disegni FBA: base `https://www.daikin.es/content/dam/MDM/TechnicalDrawings/SkyAir/` con `FBA-A(9)/fba71a9_dim_3d094915b_en.pdf`, `FBA-A(9)/fba35a9_dim_3d094988b_en.pdf`, `FBA-A(9)/fba50a9_dim_3d094918b_en.pdf`, `FBA-A(9)/fba60a9_dim_3d094983b_en.pdf`, `FBA-A/EN/fba100-140a_dim_3d094914b_en.pdf`
- Mitsubishi Electric, MSZ-AY Italia: <https://climatizzazione.mitsubishielectric.it/sites/default/files/2025-08/MSZ_AY_ITA_web.pdf>
- Mitsubishi Electric, catalogo UK V8: <https://library.mitsubishielectric.co.uk/pdf/download_full/5518>
- Mitsubishi Electric, MXZ Combination Chart: <https://library.mitsubishielectric.co.uk/pdf/download_full/1050>
- Mitsubishi Electric, scheda MXZ-F: <https://climatizzazione.mitsubishielectric.it/sites/default/files/2024-11/Scheda%20tecnica%20MXZ-F%20-%20191124.pdf>
- Mitsubishi Electric, scheda PEAD-M 5027: <https://climatizzazione.mitsubishielectric.it/sites/default/files/documents/import/scheda_tecnica_5027.pdf>
- Mitsubishi Electric, disegni PEAD-M 4173: <https://library.mitsubishielectric.co.uk/pdf/download_full/4173>
- Mitsubishi Electric, Guida pratica DX ottobre 2025: <https://climatizzazione.mitsubishielectric.it/sites/default/files/2025-10/Guida%20Pratica%20DX%20-%20WEB%20-%20Ottobre%202025.pdf>
- Gree, Brochure PULAR 2026: <https://service.argoonline.it/area_riservata/WebDocTec/gree.argoclima.com/Brochure_PULAR_2026_web.pdf>
- Gree, Catalogo residenziale 2026: <https://service.argoonline.it/area_riservata/WebDocTec/gree.argoclima.com/Brochure_RESIDENZIALE_Gree_2026_web.pdf>
- Gree, Scheda Free Match 2026: <https://service.argoonline.it/area_riservata/WebDocTec/Documents/SCP/Free_Match_UE_scheda_prodotto_2026.pdf>
- Gree, Brochure VERSATI V 2025: <https://service.argoonline.it/area_riservata/WebDocTec/Documents/SCP/GREE_Brochure_VersatiV_2025.pdf>
- Gree, Service Manual VERSATI III Split: <https://service.argoonline.it/area_riservata/WebDocTec/Documents/SER/Service%20Manual%20for%20VERSATI%20R32%20SPLIT.pdf>
- Gree, Service Manual VERSATI III All In One: <https://service.argoonline.it/area_riservata/WebDocTec/Documents/SER/service%20manual%20for%20versati%20split%20all%20in%20one.pdf>
- Gree, Service Manual Free Match 14–28K: <https://service.argoonline.it/area_riservata/WebDocTec/Documents/SER/service%20manual%20for%20new%20free%20match%2014-28K_rev01.pdf>
- Gree, U-Match VI Technical Sales Guide: <https://gree-bulgaria.com/manuals/service/U-Match_6_technical_sales_guide.pdf>
- Gree, IM U-Match Duct: <https://gree.gr/wp-content/uploads/2025/07/IM_U-Match-Duct.pdf>
- Olimpia Splendid, Catalogo Bi2: <https://www.olimpiasplendid.it/Downloadfile/IT_Bi2>
- Innova, Catalogo AirLeaf 2026: <https://rep.innova.it/downloads/cataloghi/INNOVA_CATALOGO%20AIRLEAF_2026_260515170522.pdf>
- Innova, manuale AirLeaf a vista: <https://rep.innova.it/downloads/manuali/n421097a_manuale_dinstallazione_airleaf_a_vista_rev__05_it.pdf>
- Innova, manuale AirLeaf incasso: <https://rep.innova.it/downloads/manuali/n421098a_manuale_dinstallazione_airleaf_incasso_rev_06_-_it.pdf>
- Innova, manuale comandi RS: <https://rep.innova.it/downloads/manuali/N420927A_Manuale%20installazione%20Comandi%20AirLeaf_NEW%20RS_Rev.10_%20IT.pdf>
- Innova, pagine HTML Filomuro: <https://www.innova.it/prodotti/fancoils/filomuro/filomuro/>, <https://www.innova.it/prodotti/fancoils/filomuro/filomuro-xl/>, <https://www.innova.it/prodotti/fancoils/filomuro/filomuro-incasso/>

---

## 3. Metodo e copertura

### 3.1 Campi confrontati

Solo i campi presenti negli schemi:

- **split** (`split-schema.ts`): `model`, `family`, `sizeClass`, `nominalCoolingW`, `nominalHeatingW`, `widthMm`, `heightMm`, `depthMm`, `mounting`, `shape`, `notes`, `sourceMetadata`; per le combinazioni `coolingCapacityW`, `heatingCapacityW`, `maxCoolingCapacityW`, `maxHeatingCapacityW`, `indoorCoolingW`, `indoorHeatingW`, `min/maxIndoorUnits`, `maxConnectedCapacityW`, `approved`, `notes`, `sourceMetadata`.
- **VRV** (`vrv-schema.ts`): `model`, `family`, `coolingW`, `heatingW`, `maxHeatingW`, `minConnectionRatio`, `maxConnectionRatio`, `widthMm`, `heightMm`, `depthMm`, `features`, `sourceMetadata`.
- **pompe di calore** (`heat-pump-schema.ts`): `model`, `family`, `widthMm`, `heightMm`, `depthMm`, `features`, `operatingPoints` (`heatingW`, `coolingW`, `cop`, `eer`, `heatingConditions`, `coolingConditions`, `heatingWaterSupplyC`, `coolingWaterSupplyC`, `heatingOutdoorC`, `coolingOutdoorC`), `sourceMetadata`.
- **ventilconvettori** (`fan-coil-schema.ts`): `model`, `family`, `pipes`, `widthMm`, `heightMm`, `depthMm`, `recessDepthMm`, `mountings`, `features`, `operatingPoints` (`coolingW`, `heatingW`, `airflowM3h`, `noiseDbA`, condizioni), `ceilingInstallation`, `sourceMetadata`.
- **canalizzabili** (`hvac-schema.ts`): `indoorModel`, `outdoorModel`, `coolingCapacityW`, `heatingCapacityW`, `airflowOptions`, `defaultAirflowIndex`, `staticPressurePa`, `staticPressureOptionsPa`, `widthMm`, `heightMm`, `depthMm`, `dischargeConnection`, `sourceMetadata`.

Non sono stati confrontati come “valori dell'app” i campi che lo schema non possiede: EER/SEER/SCOP per split e VRV, portata aria e rumore per split, peso, refrigerante, diametri e lunghezze tubazioni, alimentazione, assorbimento elettrico, attacchi idraulici. Sono elencati al §5.4 come dati pubblicati ma non modellati.

### 3.2 Convenzione sulle dimensioni

L'app usa `widthMm × heightMm × depthMm` (L × H × P). Le schede usano convenzioni diverse:

- catalogo Daikin residenziale: **H × L × P**;
- catalogo Mitsubishi UK: **W × D × H**;
- brochure Gree: **H × L × P** (Pular) oppure **W × D × H** (U-Match);
- Olimpia e Innova: **L × H × P**.

La conversione è stata verificata per ogni voce. È qui che nascono i tre difetti sistematici: VRV e tre famiglie di pompe di calore Daikin conservano l'ordine della scheda (H × L) nei campi `widthMm`/`heightMm`, mentre le altre famiglie sono state convertite correttamente.

### 3.3 Estrazione e verifica

- Testo e tabelle estratti con **PyMuPDF** e **pdfplumber**; per le celle unite (Daikin p51, Mitsubishi p3–10, Olimpia p12/20/22/24) sono state renderizzate le pagine a 150–170 dpi e lette come immagine.
- Per i PDF enormi (Daikin 300 pp, Mitsubishi 84/58 pp, Gree 120/126/129 pp) sono state estratte solo le pagine citate e le pagine immediatamente adiacenti; non sono stati letti integralmente.
- I valori sono stati normalizzati: kW → W (×1000), virgola decimale, punti delle migliaia.
- Le fonti online sono state usate solo per confermare o integrare i dati mancanti, non per sostituire la scheda citata.

---

## 4. Difformità

### 4.1 Gravità alta

#### A. VRV Daikin: larghezza e altezza invertite (18 modelli)

La scheda riporta **Altezza × Larghezza × Profondità**. L'app mette l'altezza in `widthMm` e la larghezza in `heightMm`. Il difetto è sistematico su tutte le 18 unità esterne VRV.

| Famiglia | Modelli | App (L×H×P) | Scheda (L×H×P) | Pagina / URL |
|---|---|---|---|---|
| VRV IV S Compact | RXYSCQ4TV1, RXYSCQ5TV1, RXYSCQ6TV1 | 823×940×460 | **940×823×460** | Catalogo 2025 p. 107; [tabella ufficiale RXYSCQ-TV1](https://www.daikin.it/it_IT/cerca-prodotto/product.table.html/RXYSCQ-TV1.html) |
| VRV IV S | RXYSQ4TV9, RXYSQ5TV9, RXYSQ6TV9, RXYSQ4TY9, RXYSQ5TY9, RXYSQ6TY9 | 1345×900×320 | **900×1345×320** | Catalogo 2025 p. 108; [tabella ufficiale RXYSQ-TY1](https://www.daikin.it/it_IT/cerca-prodotto/product.table.html/RXYSQ-TY1.html) |
| VRV IV S | RXYSQ8TY1 | 1430×940×320 | **940×1430×320** | Catalogo 2025 p. 108 |
| VRV IV S | RXYSQ10TY1, RXYSQ12TY1 | 1615×940×460 | **940×1615×460** | Catalogo 2025 p. 108 |
| VRV 5 S | RXYSA4AV1, RXYSA5AV1, RXYSA6AV1, RXYSA4AY1, RXYSA5AY1, RXYSA6AY1 | 869×1100×460 | **1100×869×460** | Catalogo 2025 p. 111 |

**Impatto.** `hvacOutdoorDimensions()` restituisce direttamente questi valori; la pianta e il modello 3D VRV risultano ruotati di 90° nel piano e con altezza sbagliata. La `dimensionNote` dell'app dice “Ingombro unità esterna L×H×P”, quindi anche la nota è incoerente con la scheda.

#### B. VRV Daikin: rapporti di connessione appiattiti a 50–130% (11 modelli)

La scheda riporta un intervallo per taglia. L'app usa 50/130 per tutte le 18 unità: è corretto solo per le taglie 4 HP. Gli altri 11 modelli hanno un intervallo diverso.

| Modelli | App min/max | Scheda min/max | Pagina |
|---|---|---|---|
| RXYSCQ5TV1 | 50 / 130 | **62,5 / 162,5** | p. 107 |
| RXYSCQ6TV1 | 50 / 130 | **70 / 182** | p. 107 |
| RXYSQ5TV9, RXYSQ5TY9 | 50 / 130 | **62,5 / 162,5** | p. 108 |
| RXYSQ6TV9, RXYSQ6TY9 | 50 / 130 | **70 / 182** | p. 108 |
| RXYSQ8TY1 | 50 / 130 | **100 / 260** | p. 108 |
| RXYSQ10TY1 | 50 / 130 | **125 / 325** | p. 108 |
| RXYSQ12TY1 | 50 / 130 | **150 / 390** | p. 108 |
| RXYSA5AV1, RXYSA5AY1 | 50 / 130 | **62,5 / 162,5** | p. 111 |
| RXYSA6AV1, RXYSA6AY1 | 50 / 130 | **70 / 182** | p. 111 |

**Impatto.** `sizeVrvSystems()` usa `minConnectionRatio`/`maxConnectionRatio` per accettare o scartare una soluzione: con 50–130 rifiuta sistemi validi delle taglie 5–12 HP (fino a 390% per la 12 HP) e accetta sistemi sotto il minimo delle taglie 8–12 HP. È un errore funzionale, non solo descrittivo. La nota app “Rapporto di connessione ammesso 50–130%” generalizza una nota di pagina che nella scheda vale per le unità RA, non per il sistema VRV.

#### C. Pompe di calore Daikin: larghezza e altezza invertite (21 modelli)

Le schede riportano **Altezza × Larghezza × Profondità**; l'app le copia nell'ordine sbagliato. Le famiglie EBLA sono corrette, le altre no.

| Famiglia | Modelli | App (L×H×P) | Scheda (L×H×P) | Pagina / URL |
|---|---|---|---|---|
| Altherma 3 R / ERGA | ERGA04EV, ERGA06EVH, ERGA08EVH7 | 740×884×387 | **884×740×387** (scheda 2026: 388) | Catalogo 2025 p. 137; [tabella ufficiale ERGA-EV](https://www.daikin.it/it_IT/cerca-prodotto/product.table.html/ERGA-EV.html) |
| Altherma 3 R / ERLA | ERLA11DV3, ERLA11DW1, ERLA14DV3, ERLA14DW1, ERLA16DV37, ERLA16DW17 | 870×1100×460 | **1100×870×460** | Catalogo 2025 p. 141; [catalogo ERLA-D](https://www.daikin.eu/content/dam/document-library/catalogues/heat/air-to-water-heat-pump-low-temperature/erla11-16dv/Daikin%20Altherma%203%20R_ERLA-D%20series_Product%20catalogue_ECPIT21-738_Italian.pdf) |
| Altherma 3 R MT / ERRA | ERRA08EV3, ERRA08EW1, ERRA10EV3, ERRA10EW1, ERRA12EV3, ERRA12EW1 | 1003×1270×533 | **1270×1003×533** | Catalogo 2025 p. 166 |
| Altherma 3 H HT / EPRA | EPRA14DV37, EPRA14DW17, EPRA16DV37, EPRA16DW17, EPRA18DV37, EPRA18DW17 | 1003×1270×533 | **1270×1003×533** | Catalogo 2025 p. 174 |

**Impatto.** `hydronic/placement.ts` e `heatPumpModelUrl()` usano `widthMm`/`heightMm`; l'unità viene disegnata con il lato lungo verticale e il lato corto orizzontale. Inoltre `heatPumpModelUrl()` sceglie il GLB con `widthMm`: i nomi degli asset (`daikin-altherma-3r-740`, `-870`, `-1003`) sono in realtà **altezze**. Il codice funziona oggi solo perché i dati sono invertiti: correggere le quote senza correggere il selettore romperà la selezione del modello 3D. È il rischio di regressione principale (§7).

### 4.2 Gravità media

#### D. Temperature di mandata massima sbagliate nelle feature

| Prodotti | Campo | App | Scheda | Pagina |
|---|---|---|---|---|
| EBLA04EV3, EBLA06EV3, EBLA08EV3 | `features`: “Mandata fino a 60 °C” | 60 °C | **65 °C** | Catalogo p. 190; [catalogo EBLA 4–8 kW](https://www.daikin.it/content/dam/DACI-Internet/Download/Riscaldamento/Catalogo%20Altherma%203M%20_EBLA-E.pdf) |
| ERLA11DV3/DW1, ERLA14DV3/DW1, ERLA16DV37/DW17 | `features`: “Mandata fino a 65 °C” | 65 °C | **60 °C** | Catalogo p. 141; [catalogo ERLA-D](https://www.daikin.eu/content/dam/document-library/catalogues/heat/air-to-water-heat-pump-low-temperature/erla11-16dv/Daikin%20Altherma%203%20R_ERLA-D%20series_Product%20catalogue_ECPIT21-738_Italian.pdf) |

Sono 9 prodotti. Le due affermazioni sono invertite rispetto alle schede: EBLA04–08 arriva a 65 °C (l'app dice 60), ERLA11–16 a 60 °C (l'app dice 65); EBLA09–16 è già corretta a 60 °C. Il dato non è modellato come campo numerico, ma è visibile nella scheda prodotto dell'app.

#### E. ERLA: pagina citata sbagliata (6 prodotti)

Tutti gli ERLA11/14/16 citano `sourceMetadata.page = 160`. La pagina 160 del Catalogo Residenziale 2025 è l'introduzione all'Altherma 3 R MT e non contiene né le capacità né le quote ERLA. I dati usati dall'app stanno su:

- **p. 128** — tabella di sintesi delle capacità (12,44/13,38/15,96 kW; 17,44/17,95/17,95 kW);
- **p. 141** — COP/EER, dimensioni 870×1100×460, peso, carica;
- **p. 142/146/150** — stesse quote per le configurazioni Compact/BIV/Integrated.

La citazione corretta è almeno p. 141 (o p. 128 + p. 141 come fonte secondaria). Il valore `documentRevision` resta corretto.

#### F. Mitsubishi Electric: combinazioni mono che citano una pagina “MULTI-SPLIT ONLY”

I sei mono `MSZ-LN25/35/50VG2` e `MSZ-EF25/35/50VGK` citano le pagine 49 e 51 del catalogo UK V8. In quelle pagine le unità esterne `MUZ-LN25/35/50VG2` e `MUZ-EF25/35/50VG` sono esplicitamente marcate **“MULTI-SPLIT ONLY”**. Le combinazioni mono sono invece vendute in Italia: la pagina ufficiale [MSZ-LN](https://climatizzazione.mitsubishielectric.it/it/prodotti-soluzioni/soluzioni-casa/climatizzatori-daria/climatizzatori-daria-monosplit/msz-ln) elenca `MSZ-LN25/35/50VG2 + MUZ-LN25/35/50VG2`, e la pagina [MSZ-EF](https://climatizzazione.mitsubishielectric.it/it/prodotti-soluzioni/soluzioni-casa/climatizzatori-daria/climatizzatori-daria-monosplit/msz-ef) elenca `MSZ-EF25/35/42/50VGK + MUZ-EF25/35/42/50VG`.

Il dato è quindi corretto per il mercato italiano, ma **la fonte citata non lo supporta**. Va sostituita con la scheda tecnica italiana o con la pagina prodotto; il campo `region` è nullo e non chiarisce che si sta usando il listino UK.

#### G. `maxConnectedCapacityW` assente su 1.158 combinazioni multi

| Produttore | Combinazioni multi | Con `maxConnectedCapacityW` |
|---|---:|---:|
| Daikin | 1.025 | 0 |
| Gree | 133 | 0 |
| Mitsubishi Electric | 1.224 | 1.224 |

`size.ts` e `validate.ts` eseguono il controllo della capacità connessa solo se il campo non è nullo. Per Daikin e Gree il controllo è quindi **disattivato**. Per Daikin la tabella di combinazione non pubblica un massimo per riga; la nota del catalogo (p. 107/108/111) indica 50–130% per le unità RA, non un valore per sistema. Per Gree la scheda Free Match pubblica invece la capacità massima totale per combinazione (p. 9–18): il dato è disponibile e non è stato importato.

#### H. Gree Free Match: fonte termica non citata

Le 133 combinazioni Gree citano solo la pagina della tabella di **raffrescamento** (p. 9, 11, 13, 15, 17). I valori di `heatingCapacityW` e `indoorHeatingW` provengono dalle pagine pari (p. 10, 12, 14, 16, 18), che non sono citate e non compaiono in `secondarySourceMetadata` (vuoto). La tracciabilità del dato termico è incompleta; il valore numerico è corretto nel campione verificato.

#### I. Gree Versati III All In One: modello e ingombro rappresentati in modo ambiguo

Le 4 voci “All In One” hanno:

- `model` = `GRS-CQ4.0Pd/NhH-E(O) + ER010N1770` (modello esterno + codice del modulo interno);
- `widthMm/heightMm/depthMm` = ingombro dell'**unità esterna** (975×702×396 o 982×787×427);
- `dimensionNote` = “Modulo interno 600×1756×600 mm, da progettare separatamente”.

Il modello ufficiale All In One è `GRS-CQ4.0PdG/NhH-E` (unità interna con accumulo) e il modulo interno è 600×600×1756 mm. La voce non è numericamente sbagliata, ma il nome del prodotto e l'ingombro rappresentato non coincidono: chi legge la scheda può credere che l'All In One sia largo 975 mm. Va quantomeno rinominata come “unità esterna del sistema All In One”, oppure va rappresentato il modulo interno.

### 4.3 Gravità bassa

| # | Prodotto / campo | App | Scheda | Fonte | Nota |
|---|---|---|---|---|---|
| 1 | ERGA04/06/08, profondità | 387 mm | 388 mm | Tabella ufficiale ERGA-EV (2026) | Il catalogo 2025 riporta 387; è uno scostamento di revisione, 1 mm |
| 2 | ERGA04/06/08, `family` | “Altherma 3 R” | “Altherma Compact R32 EHSX-E + ERGA-EV(H)” | Catalogo p. 137 | Il nome famiglia corretto è Altherma Compact R32; ERLA è Altherma 3 R |
| 3 | Gree VERSATI V 6/8, `features` | manca “Monofase 230 V / 50 Hz” | 230/1/50 | Brochure p. 8/10 | Presente solo su 10–16; aggiunta facoltativa |
| 4 | Innova AirLeaf incasso, `documentRevision` | “N421098A Rev.06 03-2026” | **Rev.07 03-2026** | PDF p. 1 | Il file è Rev.07; l'URL del manifest è ancora `rev_06` |
| 5 | Mitsubishi MSZ-AY VGKP / VGK | 6 + 6 interne e 5 + 5 mono identiche | due codici regionali | Brochure IT + catalogo UK | Duplicazione utile solo se il `region` viene popolato |
| 6 | Gree Pular / Pular New | due voci tier 1 con le stesse feature | una linea Pular | Presentazione | Duplicazione di presentazione |
| 7 | Daikin Comfora, feature Wi-Fi | “Wi-Fi incluso/integrato secondo revisione” | “Wi-Fi integrato” | Catalogo p. 54 | Formula generica, non un valore errato |
| 8 | Olimpia SLI 200–800, nome modello | “SLI 200” | “SLI 200 DC” | Catalogo p. 22 | Il suffisso DC è omesso |
| 9 | Artefatti floating point | es. `2029.9999999999998` W | 2.030 W | Catalogo Innova p. 40 | Non visibili in UI: `formatNumber` arrotonda; nessun impatto |

### 4.4 Scelte documentate, non difformità

- **Olimpia Bi2 Air / Smart, profondità 150 mm.** La scheda riporta `129 | 150` (SL / SLR). L'app sceglie 150 mm per la versione non radiante e lo dichiara in `dimensionNote`: “rappresentato ingombro cautelativo di 150 mm”. È una sovrastima documentata di 21 mm, non un errore nascosto. Se si vuole il dato esatto della versione SL, il valore è 129 mm (p. 12/20).
- **Gree Versati III Split, ingombro 975×702×396.** La voce rappresenta l'unità esterna e riporta in nota il modulo interno 460×860×318. È coerente, anche se il nome modello include il codice interno.
- **Mitsubishi MSZ-LN60 mono.** Il catalogo UK p. 49 lo tratta come monosplit; la pagina italiana MSZ-LN elenca solo 25/35/50. Il dato è corretto per il Regno Unito, ma la disponibilità italiana non è verificata (§6.3).
- **Profondità di incasso Olimpia 142 mm.** `recessDepthMm` è popolato per SLI/SLIR 200–1600. Il catalogo p. 23 dichiara una cassaforma da 14,2 cm per la sezione slim (1100–1600); per le 200–800 il dato è coerente con il manuale di installazione citato nel precedente audit, non con una tabella del catalogo. Il corpo è 126/150 mm per le 200–800 e 198 mm per le 1100–1600: la lettura “142 mm nel muro + pannello a filo” resta da confermare sul manuale.

---

## 5. Dati mancanti con fonte ufficiale

### 5.1 Campi dello schema non popolati

| Campo | Voci | Fonte ufficiale | Pagina / tabella | Valore disponibile |
|---|---|---:|---|---|
| `maxConnectedCapacityW` | 1.025 Daikin + 133 Gree | Daikin 2025; Gree Free Match 2026 | Daikin p. 107–111 (nota 50–130% RA); Gree p. 9–18 (capacità massima totale) | Daikin: solo limite generale, **non trovato** per combinazione; Gree: massimo totale pubblicato (es. 14K 9+9: 5,00 kW raffrescamento, 5,40 kW riscaldamento) |
| `maxCoolingCapacityW` / `maxHeatingCapacityW` | 133 Gree Free Match | Gree Free Match 2026 | p. 9–18 | Min/Nom/Max per unità e totale; l'app ha solo il nominale |
| Punti operativi Innova | 43 prodotti, 2 punti mancanti ciascuno | Catalogo AirLeaf 2026 | p. 40–43 | Portata e rumore medi/minimi pubblicati (es. SL 200: 90 m³/h e 33 dB(A) medi, 49 m³/h e 24 dB(A) minimi); le potenze medie/minime non sono pubblicate, quindi non vanno inventate |
| `recessDepthMm` | 20 Innova SLI/RSI/SLSI | Manuale incasso 2026; catalogo | p. 24 / p. 42–43 | 142 mm incasso tradizionale; 162 mm RASOMURO per SLI/RSI; il codice `fanCoilRecessDepthMm()` li applica già, il campo resta vuoto |
| `productPhoto` | 24 ventilconvettori (RSI, SLSI, SLI/SLIR Olimpia) | — | — | Foto non reperita per la versione da incasso; nessun valore tecnico |

### 5.2 Modelli pubblicati ma assenti in catalogo

| Produttore / famiglia | Modelli assenti | Fonte | Pagina | Nota |
|---|---|---|---|---|
| Daikin Altherma 3 R / ERLA | classi 3, 4, 6, 8, 9, 10 kW | Catalogo 2025 p. 128 | p. 128 | La tabella di sintesi pubblica solo una colonna per gruppo; i dati completi sono nel catalogo ERLA-D, non acquisito |
| Daikin Stylish | CTXA15CW/CB/CS | Catalogo 2025 p. 47 | p. 47 | Taglia 15 solo multisplit; l'app ha CTXM15A per Perfera ma non CTXA15 |
| Mitsubishi MSZ-EF | MSZ-EF42VGK | Sito Italia MSZ-EF | tabella monosplit | Presente in Italia con MUZ-EF42VG; il catalogo UK non lo elenca |
| Mitsubishi MSZ-HR | MSZ-HR42VF | Sito Italia MSZ-HR | tabella monosplit | Presente in Italia con MUZ-HR42VF; il catalogo UK non lo elenca |
| Gree Pular | 7K | Brochure Pular 2026 p. 10 | p. 10 | La brochure cita 7K ma non pubblica la tabella tecnica; **non trovato** un dato utilizzabile |
| Olimpia Bi2 | SL AIR/SMART 1100/1400/1600, SLR radiante, SLW wall, CST cassette | Catalogo Bi2 p. 5–7 | p. 5–7, 14, 20, 24 | L'app copre 22 voci su un catalogo molto più ampio |

### 5.3 Copertura delle combinazioni

| Produttore | Combinazioni in app | Unità interne usate | Unità interne compatibili pubblicate ma non combinate |
|---|---:|---|---|
| Daikin | 1.025 multi | solo FTXM/CTXM (Perfera) | Stylish FTXA, Emura FTXJ, Comfora FTXP, Sensira FTXF; la tabella p. 7 cita esplicitamente FTXA42C |
| Mitsubishi Electric | 1.224 multi | solo MSZ-AY VGK | MSZ-LN, MSZ-EF, MSZ-AP, MSZ-HR, MSZ-BT, MFZ, SLZ, SEZ, PEAD, PCA, SFZ (chart p. 2) |
| Gree | 133 multi | solo Pular | Clivia, Airy, Cosmo (scheda Free Match, colonne “Airy/Clivia/Cosmo”) |

Questa è la lacuna funzionale più visibile: un progettista non può combinare una Stylish, una Emura, una Clivia o una MSZ-LN con un multisplit, anche se le tabelle ufficiali lo consentono.

### 5.4 Dati pubblicati ma non modellati

Non sono errori, ma vanno dichiarati perché l'audit non li ha potuti confrontare:

- **split**: EER/SEER/SCOP, portata aria, pressione e potenza sonora, peso, refrigerante e carica, diametri/lunghezze/dislivello tubazioni, alimentazione, assorbimento.
- **VRV**: EER/SEER/SCOP, peso, potenza sonora, carica, diametri e lunghezze, alimentazione, corrente, numero massimo di unità interne.
- **pompe di calore**: assorbimento elettrico, SCOP/ηs, peso, rumore, refrigerante, attacchi idraulici, prevalenza.
- **ventilconvettori**: potenza sonora, portata acqua, perdita di carico, contenuto acqua, attacchi, potenza assorbita.
- **canalizzabili**: prevalenza statica massima, rumore, potenza assorbita, attacchi frigoriferi, peso.

### 5.5 Dati non trovati

| Dato | Fonti controllate | Esito |
|---|---|---|
| Massimo di capacità connessa per singola combinazione Daikin MXM | Catalogo 2025 p. 107–111; tabelle di combinazione p. 5–31 | **Non trovato** un valore per riga; la nota 50–130% è generale |
| Dati tecnici Gree Pular 7K | Brochure Pular 2026 p. 10–15 | **Non trovato**: la taglia è nominata ma non tabellata |
| Cassaforma Olimpia SLI 1100–1600 | Catalogo Bi2 p. 23–24 | **Non trovato** un valore distinto: il catalogo dichiara 14,2 cm nella sezione slim, ma il corpo è 198 mm; l'app usa 142 mm per tutte le taglie. La quota va verificata sul manuale di installazione |
| Profondità incasso Innova Filomuro SWI | Pagina HTML Filomuro Incasso | **Non trovato**: la pagina dà solo 128 mm di corpo, non la cassaforma |
| Disponibilità italiana MSZ-LN60VG2 | Sito Italia MSZ-LN; catalogo UK p. 49 | **Non trovato** nel listino Italia; il dato UK è valido ma regionale |

---

## 6. Documenti assenti o non verificabili

### 6.1 Documenti citati

Nessuno dei 32 documenti citati è assente. Tutti gli SHA-256 sono presenti in `catalog-data/sources` e il manifest è allineato (672 documenti). La verifica `node scripts/catalog-sources.mjs check` restituisce “manifest aggiornato”.

### 6.2 Documenti utili non presenti

| Documento | Perché servirebbe | Stato |
|---|---|---|
| Olimpia Splendid — manuale di installazione Bi2 | Quote di cassaforma/pannello per SLI 1100–1600 e conferma delle distanze di rispetto | Assente dalla cartella `olimpia-splendid` |
| Innova — manuale di installazione Filomuro / Filomuro Incasso | Profondità cassaforma SWI e quote di posa | Assente; sono presenti solo le pagine HTML |
| Daikin — catalogo prodotto ERLA-D (11–16 kW) e catalogo ERLA 3–10 kW | Quote, COP/EER e curve della famiglia ERLA | Non acquisito; i dati 11–16 sono stati presi dal catalogo residenziale p. 141, le taglie 3–10 mancano |
| Mitsubishi Electric — schede tecniche italiane MSZ-LN / MSZ-EF / MSZ-HR | Conferma delle combinazioni mono italiane e delle taglie 42 | Non acquisite; usate le pagine web ufficiali |

### 6.3 Non verificabile

- **MSZ-LN60VG2 in Italia.** Il catalogo UK lo tratta come monosplit; la pagina italiana MSZ-LN non lo elenca. Non è possibile affermare che sia a listino Italia senza il listino 2026.
- **Olimpia SLI 1100–1600, cassaforma 142 mm.** Il catalogo p. 23 dice “cassaforma di soli 14,2 cm” nella sezione slim, ma il corpo è 198 mm; la lettura “142 mm nel muro + pannello” è plausibile ma non esplicitata. Il dato va verificato sul manuale.
- **RASOMURO Innova 162 mm.** Il valore è applicato dal codice `fanCoilRecessDepthMm()` ma non compare nei documenti citati; è coerente con il manuale cassaforma RASOMURO indicato nel precedente audit, non con il solo catalogo AirLeaf.
- **Massimo di connessione per combinazione Daikin.** Le tabelle non lo pubblicano; non è stato inventato. Per Mitsubishi il massimo è per modello (colonna “Capacità max” del chart 1050) ed è già in app.

### 6.4 Nota sul manifest

`sources-manifest.json` deduplica per SHA-256 e conserva **una sola pagina per documento** (l'ultima incontrata). Non è un indice completo delle pagine citate: per esempio il catalogo Daikin è registrato a p. 117, ma i cataloghi lo citano a p. 47, 49, 51, 54, 55, 57, 90, 107, 108, 111, 137, 141, 160, 166, 174, 190, 193. Non è un difetto, ma il manifest non va usato per ricostruire la pagina di una voce.

**Il manifest non copre le fonti secondarie.** `scripts/catalog-sources.mjs` raccoglie solo le chiavi `sourceMetadata`; le 1.224 combinazioni Mitsubishi hanno due `secondarySourceMetadata`, tra cui la *Guida pratica DX ottobre 2025* (p. 16). Il file è presente in `sources/splits/mitsubishi-dx-2025.pdf`, ma non compare in `sources-manifest.json`: su una postazione nuova non viene elencato da `catalog:sources:missing` né verificato da `compila.bat`. Non è un errore di dato, ma una lacuna di tracciabilità: dei 32 documenti citati, 31 sono nel manifest e 1 (la Guida DX) è solo secondario.

---

## 7. Rischi di regressione per chi correggerà i dati

1. **`heatPumpModelUrl()` usa `widthMm` per Altherma 3 R / 3 H HT.** I GLB si chiamano `daikin-altherma-3r-740`, `-870`, `-1003`, che sono le **altezze** reali. Con i dati attuali (invertiti) il selettore pesca il modello giusto per caso. Se si correggono `widthMm`/`heightMm` senza cambiare il selettore, le pompe ERGA/ERLA/ERRA/EPRA perderanno il modello 3D o ne useranno uno sbagliato. Prima del fix dati va cambiato il criterio (usare `heightMm` o una chiave dedicata).
2. **`sizeVrvSystems()` usa i rapporti di connessione.** Correggere 50–130 in 62,5–162,5 / 70–182 / 100–260 / 125–325 / 150–390 cambia l'insieme delle soluzioni VRV proposte. È il comportamento desiderato, ma i test di sizing VRV vanno aggiornati.
3. **`size.ts` e `validate.ts` saltano il controllo di capacità connessa se `maxConnectedCapacityW` è null.** Popolare il campo per Daikin/Gree attiva un nuovo filtro; le combinazioni oggi “sempre valide” potrebbero sparire. Va fatto con un test dedicato.
4. **`hvacOutdoorDimensions()` restituisce le quote VRV senza conversione.** La correzione va fatta nei dati, non nel renderer, altrimenti si rompono anche split e pompe di calore.
5. **`dimensionNote` VRV e pompe di calore dice “L×H×P” ma i valori sono H×L.** Se si correggono solo i numeri, la nota diventa finalmente vera; se si corregge solo la nota, i numeri restano sbagliati. Vanno corretti insieme.

---

## 8. Raccomandazioni in ordine di priorità

1. **VRV, quote e rapporti (alta).** Correggere `widthMm`/`heightMm` per i 18 modelli e `minConnectionRatio`/`maxConnectionRatio` per gli 11 modelli indicati. Aggiornare la nota “L×H×P” e i test di sizing.
2. **Pompe di calore Daikin, quote (alta).** Correggere ERGA, ERLA, ERRA, EPRA. Prima di toccare i dati, correggere `heatPumpModelUrl()`.
3. **Temperature di mandata (media).** 65 °C per EBLA04–08, 60 °C per ERLA11–16.
4. **Citazione ERLA (media).** Sostituire p. 160 con p. 141 (quote/COP) e p. 128 (sintesi capacità), o aggiungere la seconda fonte.
5. **Combinazioni mono Mitsubishi (media).** Sostituire la fonte UK con la scheda italiana per LN25/35/50 ed EF25/35/50; popolare `region`.
6. **`maxConnectedCapacityW` (media).** Popolare Gree dalle pagine 9–18; per Daikin documentare che il valore per combinazione non è pubblicato e mantenere il controllo disattivato con una nota esplicita.
7. **Punti Innova (media).** Aggiungere portata e rumore medi/minimi per i 43 prodotti; non inventare potenze medie/minime.
8. **Copertura combinazioni (media).** Importare almeno le combinazioni MXZ con MSZ-LN/EF/HR e le combinazioni Daikin con FTXA/FTXJ/FTXP/FTXF, se il prodotto lo richiede.
9. **Copertura modelli (bassa).** EF42, HR42, ERLA 3–10, CTXA15, Pular 7K, varianti Olimpia SLR/SLW/CST e taglie 1100–1600.
10. **Pulizia (bassa).** Revisione Innova Rev.07, duplicati VGKP/VGK e Pular/Pular New, famiglia ERGA, profondità ERGA 388, nomi SLI “DC”, foto mancanti.

---

## 9. Appendice — elenco completo delle correzioni VRV e pompe di calore

### 9.1 VRV: quote corrette

| Modello | App L×H×P | Corretto L×H×P | Pagina |
|---|---|---|---|
| RXYSCQ4TV1 | 823×940×460 | 940×823×460 | 107 |
| RXYSCQ5TV1 | 823×940×460 | 940×823×460 | 107 |
| RXYSCQ6TV1 | 823×940×460 | 940×823×460 | 107 |
| RXYSQ4TV9 | 1345×900×320 | 900×1345×320 | 108 |
| RXYSQ5TV9 | 1345×900×320 | 900×1345×320 | 108 |
| RXYSQ6TV9 | 1345×900×320 | 900×1345×320 | 108 |
| RXYSQ4TY9 | 1345×900×320 | 900×1345×320 | 108 |
| RXYSQ5TY9 | 1345×900×320 | 900×1345×320 | 108 |
| RXYSQ6TY9 | 1345×900×320 | 900×1345×320 | 108 |
| RXYSQ8TY1 | 1430×940×320 | 940×1430×320 | 108 |
| RXYSQ10TY1 | 1615×940×460 | 940×1615×460 | 108 |
| RXYSQ12TY1 | 1615×940×460 | 940×1615×460 | 108 |
| RXYSA4AV1 | 869×1100×460 | 1100×869×460 | 111 |
| RXYSA5AV1 | 869×1100×460 | 1100×869×460 | 111 |
| RXYSA6AV1 | 869×1100×460 | 1100×869×460 | 111 |
| RXYSA4AY1 | 869×1100×460 | 1100×869×460 | 111 |
| RXYSA5AY1 | 869×1100×460 | 1100×869×460 | 111 |
| RXYSA6AY1 | 869×1100×460 | 1100×869×460 | 111 |

### 9.2 VRV: rapporti corretti

| Modello | App min/max | Corretto min/max | Pagina |
|---|---|---|---|
| RXYSCQ4TV1 | 50 / 130 | 50 / 130 (corretto) | 107 |
| RXYSCQ5TV1 | 50 / 130 | 62,5 / 162,5 | 107 |
| RXYSCQ6TV1 | 50 / 130 | 70 / 182 | 107 |
| RXYSQ4TV9 | 50 / 130 | 50 / 130 (corretto) | 108 |
| RXYSQ5TV9 | 50 / 130 | 62,5 / 162,5 | 108 |
| RXYSQ6TV9 | 50 / 130 | 70 / 182 | 108 |
| RXYSQ4TY9 | 50 / 130 | 50 / 130 (corretto) | 108 |
| RXYSQ5TY9 | 50 / 130 | 62,5 / 162,5 | 108 |
| RXYSQ6TY9 | 50 / 130 | 70 / 182 | 108 |
| RXYSQ8TY1 | 50 / 130 | 100 / 260 | 108 |
| RXYSQ10TY1 | 50 / 130 | 125 / 325 | 108 |
| RXYSQ12TY1 | 50 / 130 | 150 / 390 | 108 |
| RXYSA4AV1 | 50 / 130 | 50 / 130 (corretto) | 111 |
| RXYSA5AV1 | 50 / 130 | 62,5 / 162,5 | 111 |
| RXYSA6AV1 | 50 / 130 | 70 / 182 | 111 |
| RXYSA4AY1 | 50 / 130 | 50 / 130 (corretto) | 111 |
| RXYSA5AY1 | 50 / 130 | 62,5 / 162,5 | 111 |
| RXYSA6AY1 | 50 / 130 | 70 / 182 | 111 |

### 9.3 Pompe di calore: quote corrette

| Modello | App L×H×P | Corretto L×H×P | Pagina |
|---|---|---|---|
| ERGA04EV | 740×884×387 | 884×740×387 (388 nella scheda 2026) | 137 |
| ERGA06EVH | 740×884×387 | 884×740×387 (388) | 137 |
| ERGA08EVH7 | 740×884×387 | 884×740×387 (388) | 137 |
| ERLA11DV3 | 870×1100×460 | 1100×870×460 | 141 |
| ERLA11DW1 | 870×1100×460 | 1100×870×460 | 141 |
| ERLA14DV3 | 870×1100×460 | 1100×870×460 | 141 |
| ERLA14DW1 | 870×1100×460 | 1100×870×460 | 141 |
| ERLA16DV37 | 870×1100×460 | 1100×870×460 | 141 |
| ERLA16DW17 | 870×1100×460 | 1100×870×460 | 141 |
| ERRA08EV3 | 1003×1270×533 | 1270×1003×533 | 166 |
| ERRA08EW1 | 1003×1270×533 | 1270×1003×533 | 166 |
| ERRA10EV3 | 1003×1270×533 | 1270×1003×533 | 166 |
| ERRA10EW1 | 1003×1270×533 | 1270×1003×533 | 166 |
| ERRA12EV3 | 1003×1270×533 | 1270×1003×533 | 166 |
| ERRA12EW1 | 1003×1270×533 | 1270×1003×533 | 166 |
| EPRA14DV37 | 1003×1270×533 | 1270×1003×533 | 174 |
| EPRA14DW17 | 1003×1270×533 | 1270×1003×533 | 174 |
| EPRA16DV37 | 1003×1270×533 | 1270×1003×533 | 174 |
| EPRA16DW17 | 1003×1270×533 | 1270×1003×533 | 174 |
| EPRA18DV37 | 1003×1270×533 | 1270×1003×533 | 174 |
| EPRA18DW17 | 1003×1270×533 | 1270×1003×533 | 174 |

### 9.4 Pompe di calore: feature corrette

| Modello | Feature attuale | Feature corretta | Pagina |
|---|---|---|---|
| EBLA04EV3 | Mandata fino a 60 °C | Mandata fino a **65 °C** | 190 |
| EBLA06EV3 | Mandata fino a 60 °C | Mandata fino a **65 °C** | 190 |
| EBLA08EV3 | Mandata fino a 60 °C | Mandata fino a **65 °C** | 190 |
| ERLA11DV3 / DW1 | Mandata fino a 65 °C | Mandata fino a **60 °C** | 141 |
| ERLA14DV3 / DW1 | Mandata fino a 65 °C | Mandata fino a **60 °C** | 141 |
| ERLA16DV37 / DW17 | Mandata fino a 65 °C | Mandata fino a **60 °C** | 141 |

---

*Fine del report.*
