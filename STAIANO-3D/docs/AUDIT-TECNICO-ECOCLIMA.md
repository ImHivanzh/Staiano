# Audit tecnico delle schede Ecoclima usate dall'app

**Data:** 27 novembre 2026
**Perimetro:** catalogo terminali aria `catalog-data/generated/ecoclima.json` (127 famiglie, 1.778 varianti, 6.788 punti operativi), listino `ecoclima-prices.json` (6.745 prezzi, revisione 15-2026), plenum di catalogo (`accessorySpecifications`), tubi flessibili `flexible-ducts.json` (ETF10), geometrie e distinte in `src/domain/air-terminals/*`, `src/domain/ducted/plenum.ts`, `src/domain/ducted/machine-plenum.ts`.
**Fonti locali:** `catalog-data/sources/ecoclima`, `catalog-data/sources/ecoclima-commercial-official`, `catalog-data/sources-manifest.json`, `catalog-data/generated/*`.
**Esito:** nessuna modifica a cataloghi, codice o dati. Solo questo report.

---

## 1. Sintesi

Il catalogo è nel complesso **fedele alle tabelle pubblicate**: i valori delle famiglie verificate puntualmente (EDLS, EDLH, EDSC, EGQ, EBLS, EBLF, EGS, EVVMC/EVVRC/EVPMC, ETF10) coincidono con le schede, salvo i casi elencati in §4. Il problema dominante non è la trascrizione dei numeri, ma **la copertura e la tracciabilità**:

| Metrica | Valore |
|---|---:|
| Famiglie nel catalogo | 127 |
| Varianti | 1.778 |
| Punti operativi | 6.788 |
| Punti marcati `quality: review` | 536 (23 famiglie) |
| Varianti senza alcun punto operativo | 273 |
| Famiglie senza alcun punto operativo | 28 |
| Varianti senza quote dimensionali | 20 (EGE 12, EVALI 8) |
| Famiglie con scheda PDF come fonte primaria | 8 |
| Famiglie con pagina HTML come fonte primaria | 119 |
| Famiglie con `documentRevision` nullo | 25 |
| Famiglie con `documentRevision` = titolo della pagina (non una revisione) | 94 |
| Plenum di catalogo | 870 (30 con fonte PDF, 840 con fonte HTML) |
| Prezzi | 6.745, revisione 15-2026 |
| Famiglie dichiarate senza prezzo pubblicato | 5 (EDRCS, ETIM, EBP, EBP-T, EGA50-3S) |

**Le sei cose da correggere prima:**

1. **EDSC-CC 100, mandata D0, secondo punto:** l'app ha `81 m³/h` dove la scheda pubblica `61 m³/h` (pag. 8). È l'unico caso certo di trascrizione numerica sbagliata trovato su un dato selezionabile; il punto è marcato `review`, ma il valore resta selezionabile e sbagliato.
2. **EDE1R ed EDE2R (12 varianti):** zero punti operativi e nessuna sezione efficace, mentre la tabella pag. 4 delle rispettive schede pubblica 5 punti per taglia (300-800) e comprende i modelli circolari.
3. **EVVRC 150 e 160:** zero punti operativi, mentre la scheda (pag. 2) pubblica 7 punti per la coppia 150/160. Stesso difetto per **EVPMC 150/160** (3 punti ciascuna).
4. **EVVRC 200:** manca l'intero gruppo a `250 m³/h` (3 punti).
5. **EDLH 3 feritoie a L=2000:** l'app mette 2 ponti di fissaggio, la scheda ne pubblica 3 (pag. 4). EDLS, con la stessa tabella, ne ha 3.
6. **EDLS 3F-30 e EDLS 1F-30:** il PDF rev. 03 pubblica `305 m³/h` e `E=90`; la pagina ufficiale pubblica `315 m³/h` e `E=91`. L'app usa il PDF per EDLS (`305`, `90`) e la pagina per EDLH (`315`): due famiglie gemelle con lo stesso dato divergente.

Sul piano documentale: **119 famiglie su 127 non citano una scheda PDF come fonte primaria**, ma la pagina HTML del prodotto; per 94 di queste il campo `documentRevision` contiene il titolo della pagina (a volte con newline e spazi), per 25 è nullo. Il download della scheda tecnica nell'app mostra quindi, in molti casi, una "revisione" che non è una revisione.

---

## 2. Metodo e limiti

1. **Inventario**: 108 PDF in `catalog-data/sources/ecoclima*`, ridotti a 75 documenti unici per SHA-256 (417 pagine estratte). 38 PDF corrispondono a un documento del manifest; gli altri sono catture web (pagine stampate) o documenti non registrati.
2. **Estrazione**: `pdfplumber` (testo e tabelle), più lettura delle pagine HTML già archiviate. Per i PDF grandi (listini, brochure) sono state estratte solo le pagine con le tabelle citate; l'elenco è in Appendice B.
3. **Confronto**: valori puntuali per le famiglie nominate nel incarico; controllo automatico di coerenza su tutte le 1.778 varianti (sezione efficace × velocità, monotonia di portata/pressione/rumore, campi mancanti, duplicati).
4. **Verifica in rete**: pagine ufficiali `ecoclima.com` (EDLS, EDLH, EBLS, EBLF, EGS, ETF10) e PDF ufficiali, per controllare revisioni e valori divergenti. Le URL sono citate nelle tabelle. Non sono stati inventati valori: dove la fonte non pubblica un dato, il report dice "non trovato".
5. **Limite dichiarato**: non ho ricalcolato da zero tutti i 6.788 punti contro ogni PDF; ho verificato puntualmente le famiglie con scheda PDF e i casi segnalati dal controllo automatico. I listini prezzi sono stati verificati a campione (EDLS, EPZ/EPI, EBLS, EBLF, EGS, K-EBLF) e per le anomalie dichiarate dal report di importazione.

---

## 3. Inventario dei documenti tecnici

### 3.1 Schede tecniche ufficiali presenti e loro uso

| Documento | File locale | Pagine | Revisione stampata | Nel manifest | Uso nel catalogo |
|---|---|---:|---|---|---|
| EDLS-EDLSB | `complete-edls-42ab2d1f-1.pdf` = `scheda-tecnica-edls-edlsb-rev-3-2025-it-7f043fc1.pdf` | 11 | Rev.03 | sì | **primaria** EDLS |
| EDLH-EDLHB | `complete-edlh-12ecbf8b-1.pdf` | 11 | Rev.03 | **no** | secondaria: EDLH usa la pagina HTML |
| EDSC-C / EDSC-CC / EDSC-Q | `complete-edsc-c-29c7607a-1.pdf` | 12 | Rev.00 (senza data) | **no** | secondaria: EDSC usa la pagina HTML |
| EBLS | `complete-ebls-afa50e77-1.pdf` | 7 | Rev.00 | **no** | non citata; il catalogo cita la brochure |
| EBLS brochure | `complete-ebls-afa50e77-0.pdf` | 12 | Rev.00-2026 | sì | supporting source EBLS |
| EBLF | `complete-eblf-f82eef53-1.pdf` = `scheda-tecnica-eblf-rev-2-2026_it` | 10 | **Rev.00**, disegni 04/02/2025 | sì | **primaria** EBLF |
| EBLF brochure | `complete-eblf-f82eef53-0.pdf` | 8 | Rev.00-2026 | **no** | citata solo per il kit K-EBLF |
| EGQ | `complete-egq-2f7375f8-0.pdf` = `egq-rev-1-2023_it` | 6 | Agg. 01/2023 | sì | **primaria** EGQ |
| EGA | `complete-ega-fae69031-0.pdf` = `ega-scheda-tecnica-rev-1-2024_it` | 5 | Agg. 01/2024 | sì | **primaria** EGA |
| EGA50 | `complete-ega50-fc2f9df8-0.pdf` | 3 | Agg. 01/2023 | sì | supporting |
| EGA50-3F/4F | `complete-ega50-3f-494d8236-0.pdf` | 2 | Agg. 01/2025 | sì | supporting |
| EGZ50 | `complete-egz50-501adef2-0.pdf` | 3 | Agg. 01/2023 | sì | supporting |
| EGZ100 | `complete-egz100-68b55783-0.pdf` | 3 | Agg. 01/2023 | sì | supporting |
| EGQR | `complete-egqr-9cd6b0d5-0.pdf` | 5 | Rev. 1-2025 | sì | supporting |
| EGQIF | `complete-egqif-d0774fcc-0.pdf` | 13 | Rev. 1-2025 | sì | supporting |
| ETA | `complete-eta-cbe3edeb-0.pdf` = `eta-scheda-tecnica-rev-1-2023_it` | 3 | Rev. 1-2023 | sì | **primaria** ETA |
| EBL | `complete-ebl-40afbb66-0.pdf` | 5 | nessuna revisione | sì | supporting |
| EBLR | `complete-eblr-ddd14192-0.pdf` | 5 | Rev. 1-2025 | sì | supporting |
| EDE1/EDE1R | `complete-ede1-4991da38-0.pdf` = `ede1-rev-1-2021` | 7 | Rev. 1-2021 | sì | **primaria** EDE1R; EDE1 usa HTML |
| EDE2/EDE2R | `complete-ede2-628cefd2-0.pdf` = `ede2-rev-1-2021` | 7 | Rev. 1-2021 | sì | **primaria** EDE2R; EDE2 usa HTML |
| EVVMC-EVVMB | `complete-evvmc-2bb5f55f-0.pdf` = `scheda-tecnica-evvmc-evvmb-rev1-2024_it` | 2 | Agg. 01/2024 | sì | **primaria** EVVMC |
| EVVRC-EVVRB | `complete-evvrc-43b3a241-0.pdf` | 2 | Agg. 01/2024 | **no** | secondaria: EVVRC usa HTML |
| EVPMC | `complete-evpmc-5cb0f75f-0.pdf` | 2 | Agg. 01/2023 | **no** | secondaria: EVPMC usa HTML |
| ETF10 | `etf10-abb402ecbb7e.pdf` = `scheda-tecnica-et-f10-rev-1-2024_it` | 2 | Agg. 01/2024 | sì | **primaria** tubo flessibile |
| EDFL-EDFLB | `complete-edfl-5bdf5679-0.pdf` = `scheda-tecnica-edfl-edflb-rev-2-2024_it` | 5 | Rev. 2-2024 | sì | supporting |
| EDFLNA-EDFLBNA | `complete-edflna-04628549-0.pdf` | 7 | Agg. 01/2021, Rev.4 (Tecnica Srl) | **no** | non citata: la famiglia usa la pagina HTML |

**Nota:** "nel manifest = no" significa che il PDF è presente nella cartella locale ma non è elencato in `sources-manifest.json`: non viene verificato dall'EXE all'avvio e non è conteggiato da `npm run catalog:sources:list`. È il caso di EDLH, EDSC, EBLS, EVVRC, EVPMC e della brochure EBLF.

### 3.2 Famiglie senza scheda PDF ufficiale archiviata

Per **119 famiglie** la fonte primaria è la pagina HTML. Le più rilevanti prive di PDF ufficiale locale:

`EGS`, `EADD`, `EDE5`, `EDE2S`, `EDRA`, `EDCS`, `EDRC`, `EDRCS`, `EDRF`, `EDRFB`, `EDQV`, `EDC1–6`, `EDU`, `EDUB`, `EDMF-S`, `EDMP-P/C`, `EDQC1`, `EDQF1`, `EDQF3`, `EDQMC`, `EDQMQ`, `EGA50-3S`, `EGA-ONE`, `EGFC`, `EAG`, `EAGF`, `EAL`, `EAG-AL`, `EAG-INOX`, `EAMV-V`, `EVREA`, `EVVAIR-C/Q`, `EVALI`, `EMV-*`.

Per queste il campo `documentRevision` è nullo o è il titolo della pagina. Non esiste, nei documenti archiviati, una revisione verificabile.

### 3.3 Esito dei confronti puntuali

| Famiglia | Campi confrontati | Esito |
|---|---|---|
| EDLS | A B C D E, sezione efficace, 6 punti, 30 plenum, prezzi | fedele; divergenze 305/315 e 90/91 tra PDF e pagina |
| EDLH | A B C D, sezione efficace, 6 punti, 30 plenum | fedele; **2 ponti invece di 3** su 3F L=2000 |
| EDSC-C/CC/Q | diametri, D0-D7, mandata/ripresa, 3 famiglie | fedele; **EDSC-CC 100 D0 81 invece di 61** |
| EGQ | 72 varianti, sezioni, 3 punti per variante, 64 plenum | fedele; 4 valori della fonte incoerenti, tutti marcati `review` |
| EBLS | 25 varianti, sezioni, 4 punti, 45 plenum, prezzi | fedele; revisione ambigua; continuità non attiva |
| EBLF | 42 varianti, sezioni, 3 punti, staffe | fedele; revisione ambigua; contraddizione "kit fornito/non fornito" |
| EGS | 11 varianti, sezioni, 4 punti | fedele; 150×150 incoerente e marcata `review`; 6 taglie senza dati |
| EVVMC | dimensioni A-E, 58 punti | fedele; apertura S non memorizzata |
| EVVRC | dimensioni A-E, 32 punti | **mancano 150/160 e il gruppo 250 di 200** |
| EVPMC | dimensioni A-D, 9 punti | **mancano 150/160** |
| EDE1/EDE2 | dimensioni 295…795, 5 punti, plenum | EDE1/EDE2 fedeli; **EDE1R/EDE2R senza punti né sezione** |
| ETF10 | 15 diametri, 0,6×Ø, 20 m/s, 2000 Pa, 10 m, perdite | fedele; mancano temperatura e prezzo €/m |
| Plenum EDLS/EDLH | L, L1, L2, stacchi, Ød, P, H, E, F, ponti | fedele su 60/60 per le quote; 58/60 per i ponti (EDLH 3F L=2000) |

---

## 4. Difformità e anomalie

### 4.1 Errori o divergenze nei dati

| # | Prodotto / campo | Valore app | Valore scheda | Fonte (pagina / URL) | Gravità |
|---|---|---|---|---|---|
| 1 | **EDSC-CC 100**, mandata D0, 2° punto | **81 m³/h** @ 25 dB(A), 20 Pa | **61 m³/h** @ 25 dB(A), 20 Pa | Scheda EDSC pag. 8; [pagina prodotto](https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edsc-c-edsc-cc-edsc-q-diffusori-a-scomparsa-per-controsoffitto-in-cartongesso) | **ALTA** |
| 2 | **EVVRC 150** | 0 punti operativi | 7 punti: 160 m³/h (25/20, 42/23, 70/30, 90/35), 200 m³/h (40/24, 68/30, 95/35) | Scheda EVVRC pag. 2 | **ALTA** |
| 3 | **EVVRC 160** | 0 punti operativi | come sopra (gruppo "150 / 160") | Scheda EVVRC pag. 2 | **ALTA** |
| 4 | **EVPMC 150** | 0 punti operativi | 108/10/70/40; 144/18/68/35; 180/25/70/33 | Scheda EVPMC pag. 2 | **ALTA** |
| 5 | **EVPMC 160** | 0 punti operativi | come sopra (gruppo "150 / 160") | Scheda EVPMC pag. 2 | **ALTA** |
| 6 | **EVVRC 200**, gruppo 250 m³/h | assente | 38 Pa/26 dB, 59/30, 95/36 | Scheda EVVRC pag. 2 | **MEDIA-ALTA** |
| 7 | **EDLH 3 feritoie**, L=2000, ponti di fissaggio | **2** | **3** | Scheda EDLH pag. 4 ("2000 3") | **MEDIA** |
| 8 | **EDLS 3F-30**, 1° punto (Vk 2) | **305 m³/h** (non marcato `review`) | **315 m³/h** sulla pagina; 305 sul PDF | PDF EDLS pag. 4 vs [pagina EDLS](https://www.ecoclima.com/catalogo-generale/diffusione/edls-edlsb-diffusori-lineari-multiferitoia-a-scomparsa); EDLH in app usa 315 | **MEDIA** |
| 9 | **EDLS 1F-30**, altezza di sezione E | **90 mm** | **91 mm** sulla pagina; 90 sul PDF | PDF EDLS pag. 2 vs pagina EDLS | **BASSA** |
| 10 | **EBLF**, revisione dichiarata | "rev 2-2025" | PDF **Rev.00**, disegni 04/02/2025; nome file `rev-2-2026` | Scheda EBLF pag. 1 e 3 | **MEDIA** |
| 11 | **EBLS**, revisione/fonte | titolo pagina, nessuna rev. | Scheda **Rev.00**; link "rev 3-2025"; file `rev-2-2025` | Scheda EBLS pag. 1; [pagina EBLS](https://www.ecoclima.com/catalogo-generale/diffusione/ebls-bocchette-lineari-a-barre-orizzontali-fisse-con-corpo-centrale-removibile-e-cornice-a-scomparsa) | **MEDIA** |
| 12 | **EDSC-C/CC/Q**, revisione | `null` | **Rev.00** (senza data) | Scheda EDSC pag. 1 | **MEDIA** |
| 13 | **119 famiglie HTML**, revisione | titolo pagina o `null` | revisione sulla scheda PDF (quando esiste) | §3.2 | **MEDIA** (sistemica) |
| 14 | **EBLF**, kit di fissaggio | kit K-EBLF 30,90 € aggiunto come necessario | Scheda: "kit di 4 staffe, **non fornito**"; pagina: "fornite con l'articolo" | Scheda EBLF pag. 3 vs pagina EBLF | **MEDIA** (contraddizione della fonte) |
| 15 | **EBLF**, faccia 400×75 | `faceWidth 399`, `faceHeight 74` | nominale 400×75; il disegno quota il foro `(L−1)×(H−1)` | Scheda EBLF pag. 2 | **BASSA** (semantica: foro vs fronte) |
| 16 | **Plenum** (840 voci da HTML), materiale/isolamento | "Materiale non specificato"; "isolamento non specificato" | EPZ = lamiera zincata; EPI = zincata + polietilene 6 mm | EGA pag. 5; EGQ pag. 4; EBLS pag. 8; EDLS pag. 5 | **MEDIA** |
| 17 | **Plenum** (840 voci), tracciabilità | fonte HTML, `page: null` | tabella plenum su pagina PDF (4/5/8 secondo famiglia) | §3.1 | **MEDIA** (sistemica) |
| 18 | **Plenum nel dossier tecnico** | "Plenum … su misura", nessuna scheda | i plenum di catalogo hanno una tabella ufficiale | `src/services/export/technical-sheets.ts` | **MEDIA** |
| 19 | **EDLSV**, plenum EPLS | `plenum: null` per 500 e 800 | EPLS 500 con 2 manicotti Ø63; EPLS 800 con 3 manicotti Ø63; serranda C e manicotto B Ø75 opzionali | [pagina EDLSV](https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/edlsv-edlsvb-diffusori-lineari-a-scomparsa) | **ALTA** (aperta, già I2 nel prior audit) |
| 20 | **EDLS 3F-FB**, collo plenum H | 165 | 165 (ma A diffusore = 170) | PDF EDLS pag. 4-5 | **MEDIA** (anomalia della fonte; l'app avvisa) |
| 21 | **EDLH**, altezza di sezione | `faceHeight = A` (55/65/…) | la scheda pubblica A B C D, non E | Scheda EDLH pag. 2 | **MEDIA** (assunzione geometrica) |
| 22 | **EDLS**, quote frontali A-E | `originalDimensionsMm` assente | A B C D E pubblicate | PDF EDLS pag. 2 | **BASSA-MEDIA** |
| 23 | **EDLS**, codici 30/40 (con serranda) | non selezionabili | EDLS10/20/30/40-FA/FB | PDF EDLS pag. 10 | **MEDIA** |
| 24 | **EBLF**, altezze 75/100 su muratura | disponibili | "non disponibili le altezze 75/100" | Scheda EBLF pag. 3 | **BASSA** |
| 25 | **Finiture** | solo 6 famiglie hanno `finishes` | RAL9016 / anodizzato naturale / grigio RAL9006 secondo famiglia | varie | **MEDIA** |
| 26 | **EBLS**, kit di continuità | `continuitySupported: false` su 45 voci | K-CON-B per linee in continuità (>1 m / >2 m secondo fonte) | Scheda EBLS pag. 5; pagina EBLS | **MEDIA** |
| 27 | **EDLS30-FA**, 2 feritoie, L 1200/1500/2000 | prezzi assenti | 150,00 / 167,26 / 214,13 (celle malformate "150,00 0" ecc.) | xlsx EDLS righe 18-20 | **MEDIA** (commerciale) |
| 28 | **EGS**, 6 taglie a listino | non selezionabili | 100×100, 200×150, 500×200, 500×300, 600×300, 400×400: solo prezzo, nessun dato tecnico | [pagina EGS](https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egs-griglie-stampate-di-aspirazione) | **MEDIA-BASSA** |
| 29 | **EDE1/EDE2**, fonte | EDE1R/EDE2R PDF; EDE1/EDE2 HTML | stessa scheda per entrambe | catalogo | **BASSA** |
| 30 | **EVVMC/EVVRC**, `connectionDiameterMm` | `null` | diametro nominale = attacco canale | Schede EVVMC/EVVRC pag. 1 | **BASSA** |
| 31 | **EVVMC**, apertura "S" | non memorizzata | S = 0…12 mm per punto | Scheda EVVMC pag. 2 | **BASSA-MEDIA** |
| 32 | **EBLF brochure** citata per K-EBLF | SHA non presente nel manifest | documento ufficiale Rev.00-2026 | `ecoclima-prices.json` → `fixingKitSourceMetadata` | **BASSA** |
| 33 | **EDLS**, lunghezze 300-700 | non disponibili | "lunghezza minima 300 mm" | pagina EDLS | **BASSA-MEDIA** |
| 34 | **EDE1R / EDE2R** (12 varianti) | 0 punti operativi, `effectiveAreaM2: null` | tabella pag. 4: 5 punti per taglia (300-800); l'intestazione "EDE1/EDE1R" e "EDE2/EDE2R" comprende i modelli circolari, con sezione efficace pubblicata | Schede EDE1/EDE2 pag. 4 | **ALTA** |
| 35 | **EDE1 300**, sezione efficace | 0,0081 m² (pagina) | 0,0067 m² (PDF, colonna unica "EDE1/EDE1R") | Scheda EDE1 pag. 4 vs pagina EDE1 | **BASSA-MEDIA** |
| 36 | **Plenum EPZ (zincato)** | non selezionabile: la distinta usa sempre EPI isolato | listino e schede pubblicano EPZ e EPI come articoli distinti, con prezzo diverso | tabelle EDLS/EBLS/EGQ; `commercial-bom.ts` | **MEDIA** (commerciale) |

**Nota sull'inventario.** `ecoclima.inventory.json` dà EDE1 come `verified-published-tables` con 15 varianti e 30 punti: il flag non distingue EDE1 (quadro) da EDE1R (circolare), i cui 12 punti non sono stati importati. Lo stesso vale per EDE2/EDE2R. Un `verified` di famiglia non garantisce quindi che tutte le varianti abbiano prestazioni.

### 4.2 Anomalie presenti nella fonte, correttamente conservate dall'app

Queste non sono errori dell'app: la scheda pubblica il valore, l'app lo conserva e lo marca `review`. Sono elencate perché richiedono una conferma del produttore e perché alcune sono state trovate anche nella pagina web.

| Famiglia / variante | Campo | Valore pubblicato | Nota |
|---|---|---|---|
| EBLF 500×75 | portata Vk 2 | 197 m³/h (area 0,019 ⇒ 2,9 m/s) | probabile refuso; 400×75 = 108, 600×75 = 158. Presente in entrambe le revisioni EBLF |
| EGQ 400×100 | portata Vk 5 | 282 m³/h (area 0,026 ⇒ 3,0 m/s) | la riga della scheda è incoerente |
| EGQ 200×200 | portata Vk 3 | 234 m³/h (area 0,030 ⇒ 2,2 m/s) | la riga non segue la progressione; valore conservato e marcato review |
| EGQ 1200×800 | portata Vk 3 | 3.992 m³/h (area 0,864 ⇒ 1,3 m/s) | valore fuori sequenza; conservato e marcato review |
| EGQ 1200×300 | sezione efficace | 0,554 m² (nominale 1,2×0,3) | "sezione maggiore della superficie nominale"; marcato review |
| EGS 150×150 | tutti i punti | 61/122/183/245 m³/h | la riga è circa metà della progressione attesa; tutti e 4 i punti marcati review |
| EDSC-Q 100 | ripresa D4 | 175 m³/h @ 30 dB, 80 Pa | incoerente con la riga; marcato review |
| EDSC-Q 125 | ripresa D5 | 61/55/93 m³/h | portata non crescente; marcato review |
| EBP-T 1200×100 | lancio | decrescente al crescere della portata | marcato review |

Totale: **536 punti `review`** su 6.788 (7,9%), distribuiti su 23 famiglie. Il controllo automatico ha anche rilevato **288 varianti** con sezione efficace incoerente rispetto a portata × velocità; nella maggior parte sono griglie filtranti (la sezione è quella libera, la velocità è facciale) e quindi il rapporto non è un errore. I casi puntuali sopra sono quelli con una spiegazione alternativa credibile.

---

## 5. Dati mancanti e campi "non disponibili"

### 5.1 Dati pubblicati dalla scheda ma assenti nell'app

| Famiglia | Campo mancante | Cosa pubblica la scheda | Fonte | Recuperabile |
|---|---|---|---|---|
| EVVRC 150 / 160 | 7 punti operativi | 160 m³/h e 200 m³/h, 4 + 3 aperture | Scheda EVVRC pag. 2 | **sì** |
| EVPMC 150 / 160 | 3 punti operativi ciascuna | 108, 144, 180 m³/h con Pa e dB | Scheda EVPMC pag. 2 | **sì** |
| EVVRC 200 | 3 punti a 250 m³/h | 38/26, 59/30, 95/36 | Scheda EVVRC pag. 2 | **sì** |
| EDE1R / EDE2R | 12 varianti senza punti/area | 5 punti per taglia (300-800), tabella che comprende i modelli circolari | Schede EDE1/EDE2 pag. 4 | **sì** |
| EDLH 3F L=2000 | 1 ponte di fissaggio | 3 ponti | Scheda EDLH pag. 4 | **sì** |
| EDLS 3F-30 | portata 315 (1° punto) | 315 sulla pagina, 305 sul PDF | pagina EDLS / PDF pag. 4 | **da chiarire** |
| EDLS 1F-30 | E = 91 | 91 sulla pagina, 90 sul PDF | pagina EDLS / PDF pag. 2 | **da chiarire** |
| EDLS / EDLH | quote A B C D E | tabelle di sezione | PDF EDLS pag. 2; EDLH pag. 2 | **sì** (EDLS non le conserva) |
| EDLSV 500/800 | plenum EPLS con 2/3 manicotti Ø63 | dimensioni e accessori | pagina EDLSV | **sì** |
| Plenum EPZ/EPI (840 voci) | materiale e isolamento | zincato / zincato + PE 6 mm | EGA pag. 5, EGQ pag. 4, EBLS pag. 8 | **sì** |
| EBLS | SC, EFEBLS, K-CON-B | accessori con prezzo | pagina EBLS; scheda pag. 5 | **sì** (SC/EFEBLS importati; K-CON-B presente come `K-CON` generico; manca la distinta) |
| EBLF | K-EBLF | kit 4 staffe, 30,90 € | pagina EBLF | **già presente** |
| ETF10 | prezzo €/m | 3,33…32,91 €/m per Ø 80…610 | pagina ETF10 | **sì** |
| EDLS | lunghezze 300-700 | 300-2000 mm | pagina EDLS | **su richiesta** |
| EBLS | lunghezze 1200-2000 | 400-2000 mm (brochure) | brochure EBLS pag. 5 | **solo su richiesta**; il listino si ferma a 1000 |
| EVVMC | apertura S | 0…12 mm per punto | Scheda EVVMC pag. 2 | **sì**, ma non modellata |
| EVVMC / EVVRC | `connectionDiameterMm` | Ø nominale = attacco | Schede pag. 1 | **sì** |
| EGE (12 varianti) | cornice 330×150×5 mm | dimensione esterna unica per tutte le taglie | pagina EGE | **sì** |

### 5.2 Dati non pubblicati (verificati e "non trovati")

| Famiglia | Dato cercato | Fonti controllate | Esito |
|---|---|---|---|
| EGS | sezione/portate/Pa/dB per 100×100, 200×150, 500×200, 500×300, 600×300, 400×400 | pagina EGS; PDF generato "scheda senza prezzi" (2 pagine) | **non trovato**: il PDF ripete le stesse 11 taglie della pagina; per le altre 6 esiste solo il prezzo |
| EGS | revisione/data della scheda | pagina e PDF generato | **non trovato**: nessuna revisione né data |
| EDSC-C/CC/Q | data della Rev.00 | PDF, pagina | **non trovato**: solo "Rev.00" |
| EBL | revisione/data | PDF (5 pagine) | **non trovato**: nessuna revisione |
| EDE1/EDE2 | revisione successiva al 2021 | sito Ecoclima, ricerca web | **non trovato**: l'ultima pubblicata resta 01/2021 |
| EBLS | parte alta del plenum / profondità | scheda Rev.00, brochure | **non trovato**: la scheda pubblica solo L1×H1, P, Ø, E, F |
| EDLH | altezza di sezione E | scheda Rev.03, pagina | **non trovato**: la tabella ha solo A B C D; l'app assume A |
| EDLS 3F-FB | H del plenum 165 o 175 | scheda Rev.03, pagina, brochure | **non trovato**: entrambe le fonti dicono 165; A=170 |
| ETF10 | interasse dei sostegni | scheda 01/2024, pagina | **non trovato**: non pubblicato (l'app lo dichiara) |

### 5.3 URL delle fonti citate

- EDLS scheda: https://www.ecoclima.com/attach/Scheda%20tecnica%20EDLS-EDLSB%20rev%203-2025%20IT/attachment-translations/scheda-tecnica-edls-edlsb-rev-3-2025-it.pdf — pagina EDLS: https://www.ecoclima.com/catalogo-generale/diffusione/edls-edlsb-diffusori-lineari-multiferitoia-a-scomparsa
- EDLH scheda: https://www.ecoclima.com/attach/Scheda%20tecnica%20EDLH-EDLHB%20rev%203-2025%20IT/attachment-translations/scheda-tecnica-edlh-edlhb-rev-3-2025-it-1_it.pdf — pagina EDLH: https://www.ecoclima.com/catalogo-generale/diffusione/edlh-edlhb-diffusori-lineari-multiferitoia-a-scomparsa
- EDSC scheda/pagina: https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edsc-c-edsc-cc-edsc-q-diffusori-a-scomparsa-per-controsoffitto-in-cartongesso
- EBLS scheda: https://www.ecoclima.com/attach/EBLS%20Scheda%20tecnica%20rev%203-2025/attachment-translations/scheda-tecnica-ebls-rev-2-2025_it.pdf — pagina EBLS: https://www.ecoclima.com/catalogo-generale/diffusione/ebls-bocchette-lineari-a-barre-orizzontali-fisse-con-corpo-centrale-removibile-e-cornice-a-scomparsa
- EBLF scheda: https://www.ecoclima.com/attach/EBLF%20Scheda%20tecnica%20rev%202-2025/attachment-translations/scheda-tecnica-eblf-rev-2-2026_it.pdf — pagina EBLF: https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/eblf-bocchette-lineari-a-barre-orizzontali-fisse-senza-cornice
- EGQ scheda: https://www.ecoclima.com/attach/Scheda%20tecnica%20EGQ%20rev%201-2023/attachment-translations/egq-rev-1-2023_it.pdf
- EGA scheda: https://www.ecoclima.com/attach/Scheda%20tecnica%20EGA/attachment-translations/ega-scheda-tecnica-rev-1-2024_it.pdf
- EVVMC scheda: https://www.ecoclima.com/attach/Scheda%20tecnica%20EVVMC%20-%20EVVMB%20rev1-2024/attachment-translations/scheda-tecnica-evvmc-evvmb-rev1-2024_it.pdf
- EVVRC pagina: https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/evvrc-evvrb-valvole-di-ventilazione-per-lestrazione-dellaria
- EVPMC pagina: https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/evpmc-valvole-di-mandata-e-estrazione-dellaria-in-abs
- EDE1 pagina: https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/ede1-ede1r-diffusori-a-getto-elicoidale-regolabile — EDE2 pagina: https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/ede2-ede2r-diffusori-a-getto-elicoidale-regolabile
- ETF10 scheda: https://www.ecoclima.com/attach/Scheda%20tecnica%20ETF10%20rev%201-2024/attachment-translations/scheda-tecnica-et-f10-rev-1-2024_it.pdf — pagina ETF10: https://www.ecoclima.com/catalogo-generale/tubi-flessibili/tubi-flex-condizionamento/etf10-tubi-flessibili-ecologici-per-condizionamento
- EGS pagina: https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egs-griglie-stampate-di-aspirazione

---

## 6. Revisioni, PDF errati e documenti non verificabili

| Documento | Problema | Dettaglio | Gravità |
|---|---|---|---|
| EBLF | tre revisioni diverse | Etichetta link "rev 2-2025"; nome file `scheda-tecnica-eblf-rev-2-2026_it.pdf`; PDF stampa **Rev.00**, disegni 04/02/2025 | **MEDIA** |
| EBLS | tre revisioni diverse | Link "EBLS Scheda tecnica rev 3-2025"; file `scheda-tecnica-ebls-rev-2-2025_it.pdf`; PDF stampa **Rev.00**; il catalogo usa la brochure **Rev.00-2026** | **MEDIA** |
| EDSC | PDF ufficiale non citato | Scheda **Rev.00** presente in locale, ma la famiglia cita la pagina HTML con `documentRevision: null` | **MEDIA** |
| EDLH | PDF ufficiale non citato | Scheda **Rev.03** presente in locale, ma la famiglia cita la pagina HTML | **MEDIA** |
| EDLS / EDLH | PDF vs pagina | PDF: 305 m³/h e E=90; pagina: 315 m³/h e E=91. L'app segue il PDF per EDLS e la pagina per EDLH | **MEDIA** |
| EBLF brochure | SHA non nel manifest | `fixingKitSourceMetadata` cita la brochure Rev.00-2026 (SHA `276ea897…`) ma il manifest non la contiene; il file locale esiste | **BASSA** |
| EDLH, EDSC, EBLS, EVVRC, EVPMC | PDF non nel manifest | Presenti in `catalog-data/sources/ecoclima`, assenti da `sources-manifest.json`: non verificati dall'EXE | **MEDIA** (sistemica) |
| 119 famiglie | revisione non verificabile | `documentRevision` = titolo pagina (94) o `null` (25); nessuna revisione stampata | **MEDIA** (sistemica) |
| EDE1/EDE2 | schede 2021 | Ancora pubblicate, nessuna revisione successiva trovata; possibile obsolescenza non dichiarata | **BASSA** |
| EGS | scheda generata senza revisione | PDF di 2 pagine, nessuna data, 11 taglie; 6 taglie a listino senza dati | **MEDIA** |

---

## 7. Prezzi

- Revisione listino: **15-2026** (fonte `catalogo-generale.html`, acquisita il 03/10/2026). 6.745 prezzi, 109 pagine sorgente.
- Copertura: 87 famiglie "published", 17 "normalization-review", 5 "no-published-price" (EDRCS, ETIM, EBP, EBP-T, EGA50-3S).
- Verifica a campione, tutti corretti:
  - EDLS10-FA 800 = 53,99 €; EDLS20-FA 800 = 56,54 €; EDLS30-FA 800 = 63,48 €.
  - EPZ-EDL 800 1F20 = 62,11 €; EPI-EDL 800 1F20 = 79,58 €.
  - EBLS-20/0° 400×75 = 61,28 €; SC 400×75 = 18,44 €; EFEBLS 400×75 = 13,22 €.
  - EBLF-20/0° 400×75 = 33,65 €; K-EBLF = 30,90 €.
  - EGS 400×200 = 50,03 €.
- **EDLS30-FA 2 feritoie, L 1200/1500/2000:** prezzi assenti perché le celle del listino contengono `"150,00 0"`, `"167,26 0"`, `"214,13 0"`. Il report di importazione le scarta correttamente ("Malformed or unpublished price; not coerced"). I valori plausibili sono 150,00 / 167,26 / 214,13 €, ma vanno confermati: l'app non li può quotare.
- **EBLS/EGA1-4/EGA6/EGQ-PUSH/EGQ1-4/EGQR-PUSH/ETA:** il listino pubblica "+20% verniciato bianco RAL9016"; il supplemento è escluso e non esiste un'opzione finitura, quindi la versione bianca non è quotabile.
- **ETF10/AC NERO:** la pagina pubblica i prezzi al metro (3,33…32,91 €/m) ma il catalogo non ha alcun prezzo tubo. La nota "dal Ø 457 in poi il tubo è codificato come AC NERO" conferma l'etichetta dell'app; manca però la voce commerciale.
- **EDE1:** il workbook 15-2026 (43,28 € per 300) coincide con la pagina corrente; una copia `old.ecoclima.com` riporta 41,62 €, probabile listino precedente. Nessuna azione.

---

## 8. Plenum

### 8.1 EDLS / EDLH — verificati

Le 30 combinazioni EDLS e le 30 EDLH (6 configurazioni × 5 lunghezze) sono state confrontate con la tabella di scheda pag. 5:

- `plenum.widthMm` = H (65/75/105/125/145/165) — corretto su 6/6 configurazioni.
- `plenum.heightMm` = P (240/300) — corretto.
- `portDiameterMm` = Ød (145/198) — corretto.
- `portCount` = numero stacchi (1/2, 2 per 2F e 3F) — corretto su 30/30.
- `fixingBridgeQuantity` — corretto per EDLS; **errato per EDLH 3F a 2000 (2 invece di 3)**.

Resta aperta l'anomalia della scheda **EDLS 3F-FB**: H del plenum 165 contro A del diffusore 170. L'app conserva 165 e mostra un avviso di accoppiamento (`cataloguePlenumFitIssue`). Non è un errore dell'app; è un dato OEM da confermare.

### 8.2 Altri plenum — dati presenti ma tracciabilità debole

- 870 plenum di catalogo: 30 con fonte PDF (EDLS/EDLH), **840 con fonte HTML** e `page: null`.
- Per 840 voci `material` = "Materiale non specificato nella tabella originale" e `insulation` = "materiale isolante non specificato", anche quando la scheda PDF della stessa famiglia dice chiaramente EPZ = lamiera zincata, EPI = zincata + polietilene 6 mm (EGA pag. 5, EGQ pag. 4, EBLS pag. 8).
- Il modello del plenum è spesso il codice generico `EPI` o `EPZ`, non il codice ordinabile completo (es. `EPI-EDL`, `EPI-EDFL`, `EPI-DC`): la distinta mostra un codice non sufficiente per l'ordine.
- La distinta usa sempre la variante **EPI isolata** (`kind: "insulated-plenum"`): la variante **EPZ zincata**, pubblicata e quotata meno, non è selezionabile. La differenza EDLS 800 1F20 è 62,11 € (EPZ) contro 79,58 € (EPI).
- Nel dossier tecnico i plenum sono aggiunti come "Plenum … su misura" senza fonte (`technical-sheets.ts`), anche quando sono plenum di catalogo con tabella ufficiale.

### 8.3 EDLSV / EPLS — aperto

`accessorySpecifications` per EDLSV ha `plenum: null` su 500 e 800. Il listino ha due prezzi EPLS (88,25 € e 100,74 €, righe 6-7 del foglio EDLSV) ma nessuna specifica di dimensioni, stacchi o manicotti. La pagina EDLSV pubblica EPLS 500 con 2 manicotti Ø63 ed EPLS 800 con 3 manicotti Ø63, più serranda C e manicotto B Ø75 opzionali. **Non è possibile agganciare il plenum EPLS a EDLSV.** Già segnalato come I2 nel prior audit `docs/AUDIT-EDLS-SCHEMI-PLENUM.md`; resta aperto. Nonostante questo, `selectionStatus` di EDLSV è `verified`: il flag non copre gli accessori.

### 8.4 Plenum macchina (OEM vs generico)

`machine-plenum.ts` è corretto nel separare l'interfaccia OEM (raccordo della macchina) dal corpo su misura. I parametri 25/30/60/300 mm sono dichiarati come scelte di progetto, non quote OEM. L'unica approssimazione è la **ripresa senza quote**: usa il raccordo di mandata come attacco provvisorio, ma lo dichiara con un issue esplicito ("Attacco di ripresa provvisorio, uguale alla mandata"). Non ho trovato dimensioni OEM usate silenziosamente come generiche.

---

## 9. Tubi flessibili ETF10 / AC NERO

**Verificato sulla scheda ETF10 rev. 01/2024 (2 pagine):**

| Campo | Scheda | App | Esito |
|---|---|---|---|
| Diametri | 80, 102, 127, 152, 160, 180, 203, 254, 305, 318, 356, 406, 457, 508, 610 | identici | ✓ |
| Raggio minimo | 0,6 × Ø | `minimumBendRadiusFactor: 0.6` | ✓ |
| Velocità max | 20 m/s | 20 | ✓ |
| Pressione max | 2000 Pa | 2000 | ✓ |
| Pezzatura | 10 m | 10 | ✓ |
| Temperatura | −20…+90 °C (punte 110 °C) | non memorizzata | **mancante** |
| Perdite di carico | tabella Ø 80…610 | 6.5 Pa/m a Ø80/80 m³/h, 25 a Ø160/1000, ecc. | ✓ (verificati i punti campione) |
| Supporti | non pubblicato | `supportSpacingMm: null`, testo "non pubblicato" | ✓ |
| Codice commerciale | "dal Ø 457 in poi … AC NERO" | etichetta AC NERO per Ø ≥ 457 | ✓ (la nota è della pagina, non della scheda) |
| Prezzo | 3,33…32,91 €/m | nessun prezzo | **mancante** |

L'isolamento 25 mm è applicato solo al prodotto generico ("Generico isolato · 25 mm · SKU non selezionato"), non a ETF10: coerente con la costruzione ETF10 (film + spirale, senza isolante). Il prodotto generico non ha una scheda OEM: è dichiarato come generico, quindi non è un errore, ma non è verificabile.

---

## 10. Raccomandazioni in ordine di priorità

1. **Correggere i sei errori bloccanti** (§4.1 nn. 1, 2-5, 7, 34): EDSC-CC 100 → 61; importare EDE1R/EDE2R; importare i punti di EVVRC 150/160 e EVPMC 150/160; aggiungere il gruppo 250 m³/h di EVVRC 200; portare EDLH 3F 2000 a 3 ponti.
2. **Chiarire con Ecoclima i due valori divergenti EDLS** (305 vs 315; E 90 vs 91) e allineare EDLS/EDLH.
3. **Scegliere la scheda PDF come fonte primaria per tutte le famiglie che ne hanno una**, con `documentRevision` preso dal documento (non dal titolo della pagina) e `page` della tabella. Priorità: EDLH, EDSC, EBLS, EVVRC, EVPMC, EBL/EBLR, EDE1/EDE2.
4. **Registrare nel manifest i PDF oggi non tracciati** (EDLH, EDSC, EBLS, EVVRC, EVPMC, brochure EBLF) e correggere lo SHA della brochure EBLF.
5. **Rendere tracciabili i plenum**: fonte PDF + pagina, materiale/isolamento EPZ/EPI, scelta EPZ zincato vs EPI isolato, codice ordinabile completo, e inclusione nel dossier tecnico.
6. **Completare la distinta EBLS** (SC, EFEBLS, K-CON-B) e il flag `continuitySupported`; completare i prezzi ETF10/AC NERO al metro.
7. **Aggiungere le finiture** (RAL9016 +20%, anodizzato, grigio RAL9006) come opzione quotabile, almeno per EBLS/EBLF/EGQ/EGS/EGA.
8. **Rivedere i 536 punti `review`** con il produttore, partendo dai 10 casi con sezione/portata incoerente e dai 57 con rumore a intervallo.
9. **Rendere espliciti i limiti già noti**: EDLS 3F-FB (H 165), EDLH sezione assunta, EDLS codici 30/40 non selezionabili, EBLF altezze 75/100 su muratura, EDLSV EPLS.

---

## Appendice A — Copertura per famiglia

<details>
<summary>127 famiglie: tipo, varianti, punti, review, stato, fonte, revisione</summary>

| Famiglia | Tipo | Varianti | Punti | Review | Stato | Fonte | Revisione / titolo |
|---|---|---:|---:|---:|---|---|---|
| EDLS | linear | 6 | 36 | 0 | — | PDF | Scheda tecnica EDLS-EDLSB rev 3-2025 IT Dow… |
| EBLF | grille | 42 | 126 | 6 | — | PDF | EBLF Scheda tecnica rev 2-2025 Download |
| ETA | grille | 18 | 54 | 0 | — | PDF | ETA scheda tecnica rev 1-2023 Download |
| EGQ | grille | 72 | 216 | 6 | — | PDF | Scheda tecnica EGQ rev 1-2023 Download |
| EVVMC | valve | 6 | 58 | 0 | — | PDF | Scheda tecnica EVVMC - EVVMB rev1-2024 Down… |
| EGS | grille | 11 | 44 | 4 | — | HTML | — |
| EADD | diffuser | 5 | 0 | 0 | — | HTML | — |
| EBA | grille | 33 | 198 | 0 | — | HTML | EBA Bocchette di mandata in alluminio passo… |
| EBCV | grille | 12 | 72 | 0 | — | HTML | EBCV Bocchette di mandata per canali circolari |
| EBV | grille | 22 | 120 | 0 | — | HTML | EBV Bocchette di mandata in acciaio passo 2… |
| EBIA | grille | 29 | 261 | 19 | — | HTML | EBIA Bocchette industriali in alluminio pas… |
| EBL | grille | 31 | 84 | 2 | — | HTML | EBL Bocchette lineari a barre orizzontali f… |
| EBLR | grille | 15 | 45 | 0 | — | HTML | EBLR Bocchette lineari a barre orizzontali … |
| EBLS | grille | 25 | 100 | 0 | — | HTML | EBLS Bocchette lineari a barre orizzontali … |
| EGA | grille | 81 | 216 | 2 | — | PDF | Scheda tecnica EGA Download |
| EGA1-4 | grille | 42 | 84 | 0 | — | HTML | EGA 1-4 Griglie di ripresa in alluminio pas… |
| EGA6 | grille | 49 | 98 | 0 | — | HTML | EGA6 Griglie di ripresa in alluminio passo … |
| EBL3 | grille | 15 | 30 | 0 | — | HTML | EBL3 20/0┬░ Griglie lineari a barre orizzont… |
| EGA50 | grille | 56 | 168 | 1 | — | HTML | EGA50 Griglie di ripresa in alluminio passo… |
| EGA50-3F | grille | 56 | 112 | 0 | — | HTML | EGA50-3F EGA50-4F Griglie di ripresa in all… |
| EGA50-3S | grille | 56 | 168 | 1 | — | HTML | EGA50-3S Griglie di aspirazione o espulsion… |
| EGZ50 | grille | 56 | 168 | 1 | — | HTML | EGZ50 Griglie di ripresa in acciaio passo 5… |
| EGZ100 | grille | 56 | 112 | 0 | — | HTML | EGZ100 Griglie di ripresa in acciaio passo … |
| EGQR | grille | 36 | 105 | 2 | — | HTML | EGQR Griglie a maglia quadra con cornice da… |
| EGQIF | grille | 42 | 126 | 42 | — | HTML | EGQIF Griglie a maglia quadra inclinata sen… |
| EGQ1-4 | grille | 49 | 98 | 0 | — | HTML | EGQ1-4 Griglie a maglia quadra con filtro |
| EGQ-PUSH | grille | 36 | 72 | 0 | — | HTML | EGQ-PUSH Griglia di ripresa a maglia quadra… |
| EGQR-PUSH | grille | 1 | 2 | 0 | — | HTML | EGQR-PUSH Griglia di ripresa a maglia quadr… |
| EGF | grille | 30 | 90 | 0 | — | HTML | EGF Griglie forellinate |
| EGFR | grille | 16 | 48 | 0 | — | HTML | EGFR Griglie forellinate con cornice da 15 mm |
| EGFF | grille | 42 | 126 | 0 | — | HTML | EGFF Griglie forellinate senza cornice |
| EGF-PUSH | grille | 59 | 98 | 2 | — | HTML | EGF-PUSH Griglia forellinata con filtro |
| EGFR-PUSH | grille | 1 | 2 | 0 | — | HTML | EGFR-PUSH Griglia forellinata con filtro e … |
| EBP | grille | 24 | 188 | 1 | — | HTML | EBP EBP-R Griglie pedonabili |
| EBP-T | grille | 42 | 302 | 4 | — | HTML | EBP-T EBP-TR Griglie pedonabili |
| EDE1 | diffuser | 9 | 30 | 0 | — | HTML | EDE1 - EDE1R Diffusori a getto elicoidale r… |
| EDE1R | diffuser | 6 | 0 | 0 | — | PDF | Scheda tecnica EDE1 Download |
| EDE2 | diffuser | 9 | 30 | 0 | — | HTML | EDE2 - EDE2R Diffusori a getto elicoidale r… |
| EDE2R | diffuser | 6 | 0 | 0 | — | PDF | Scheda tecnica EDE2 Download |
| EDE2S | diffuser | 1 | 5 | 0 | — | HTML | EDE2S Diffusori a getto elicoidale regolabile |
| EDE5 | diffuser | 4 | 20 | 0 | — | HTML | EDE5 Diffusori a getto elicoidale regolabile |
| EDLH | linear | 6 | 36 | 0 | — | HTML | EDLH - EDLHB Diffusori lineari multiferitoi… |
| EDFL-10 | linear | 6 | 0 | 0 | — | HTML | EDFL - EDFLB Diffusori lineari a feritoie c… |
| EDFL-20 | linear | 6 | 24 | 0 | — | HTML | EDFL - EDFLB Diffusori lineari a feritoie c… |
| EDFL-30 | linear | 6 | 0 | 0 | — | HTML | EDFL - EDFLB Diffusori lineari a feritoie c… |
| EDFL-40 | linear | 6 | 24 | 0 | — | HTML | EDFL - EDFLB Diffusori lineari a feritoie c… |
| EDFL-50 | linear | 6 | 0 | 0 | — | HTML | EDFL - EDFLB Diffusori lineari a feritoie c… |
| EDFLB-20 | linear | 6 | 24 | 0 | — | HTML | EDFL - EDFLB Diffusori lineari a feritoie c… |
| EDFLB-40 | linear | 6 | 24 | 0 | — | HTML | EDFL - EDFLB Diffusori lineari a feritoie c… |
| EDFLB-50 | linear | 6 | 0 | 0 | — | HTML | EDFL - EDFLB Diffusori lineari a feritoie c… |
| EDFLB-FL | linear | 8 | 16 | 0 | — | HTML | EDFLB-FL Diffusori lineari di ripresa a fer… |
| EDFLNA-10 | linear | 4 | 0 | 0 | — | HTML | EDFLNA - EDFLBNA Diffusori a feritoie con d… |
| EDFLNA-20 | linear | 4 | 28 | 0 | — | HTML | EDFLNA - EDFLBNA Diffusori a feritoie con d… |
| EDFLNA-40 | linear | 4 | 28 | 0 | — | HTML | EDFLNA - EDFLBNA Diffusori a feritoie con d… |
| EDFLNA-50 | linear | 4 | 0 | 0 | — | HTML | EDFLNA - EDFLBNA Diffusori a feritoie con d… |
| EDFLBNA-10 | linear | 4 | 0 | 0 | — | HTML | EDFLNA - EDFLBNA Diffusori a feritoie con d… |
| EDFLBNA-20 | linear | 4 | 28 | 0 | — | HTML | EDFLNA - EDFLBNA Diffusori a feritoie con d… |
| EDFLBNA-40 | linear | 4 | 28 | 0 | — | HTML | EDFLNA - EDFLBNA Diffusori a feritoie con d… |
| EDFLBNA-50 | linear | 4 | 0 | 0 | — | HTML | EDFLNA - EDFLBNA Diffusori a feritoie con d… |
| EDRA | diffuser | 12 | 60 | 0 | — | HTML | EDRA - EDRA-PQ Diffusori circolari a coni r… |
| EDRA-PQ | diffuser | 7 | 35 | 0 | — | HTML | EDRA - EDRA-PQ Diffusori circolari a coni r… |
| EDCS | diffuser | 5 | 25 | 0 | — | HTML | EDCS - EDCS-PQ Diffusori circolari a singol… |
| EDCS-PQ | diffuser | 5 | 25 | 0 | — | HTML | EDCS - EDCS-PQ Diffusori circolari a singol… |
| EDEA-SD | diffuser | 5 | 20 | 0 | — | HTML | EDEA-SD Diffusori circolari a coni fissi co… |
| EDCF | diffuser | 6 | 30 | 0 | — | HTML | EDCF Diffusori circolari forellinati |
| EDCC | diffuser | 6 | 42 | 0 | — | HTML | EDCC Diffusori circolari con piastra di fon… |
| EDQF1 | diffuser | 6 | 30 | 0 | — | HTML | EDQF1 Diffusori quadrati forellinati |
| EDQC1 | diffuser | 6 | 42 | 0 | — | HTML | EDQC1 Diffusore quadrato con piastra di fon… |
| EDQF3 | diffuser | 1 | 5 | 0 | — | HTML | EDQF3 Diffusori quadrati forellinati |
| EDRC | diffuser | 5 | 90 | 90 | — | HTML | EDRC - EDRCS - EDRC-PQR - EDRCS-PQR Diffuso… |
| EDRCS | diffuser | 5 | 90 | 90 | — | HTML | EDRC - EDRCS - EDRC-PQR - EDRCS-PQR Diffuso… |
| EDRC-PQR | diffuser | 3 | 60 | 60 | — | HTML | EDRC - EDRCS - EDRC-PQR - EDRCS-PQR Diffuso… |
| EDRCS-PQR | diffuser | 3 | 60 | 60 | — | HTML | EDRC - EDRCS - EDRC-PQR - EDRCS-PQR Diffuso… |
| EDRCS THERM | diffuser | 5 | 90 | 90 | — | HTML | EDRCS THERM - EDRCS-PQR THERM Diffusori ter… |
| EDRCS-PQR THERM | diffuser | 2 | 40 | 40 | — | HTML | EDRCS THERM - EDRCS-PQR THERM Diffusori ter… |
| EDRF | diffuser | 6 | 66 | 0 | — | HTML | EDRF - EDRFQ Diffusori a geometria fissa |
| EDRFQ | diffuser | 6 | 66 | 0 | — | HTML | EDRF - EDRFQ Diffusori a geometria fissa |
| EDRFB | diffuser | 5 | 55 | 0 | — | HTML | EDRFB - EDRFQB Diffusori a geometria fissa |
| EDRFQB | diffuser | 5 | 55 | 0 | — | HTML | EDRFB - EDRFQB Diffusori a geometria fissa |
| EDE-FB | diffuser | 4 | 24 | 0 | — | HTML | EDE-FB Diffusori a getto elicoidale a geome… |
| EDQMQ | diffuser | 3 | 15 | 0 | — | HTML | EDQMQ Diffusori multi-ugello a geometria qu… |
| EDQMC | diffuser | 3 | 15 | 0 | — | HTML | EDQMC Diffusori multi-ugello a geometria ci… |
| EDMF-S | diffuser | 8 | 16 | 0 | — | HTML | EDMF-S Diffusori a microugelli orientabili … |
| EDMP-P | diffuser | 45 | 129 | 0 | — | HTML | EDMP-P Diffusori a microugelli orientabili … |
| EDMP-C | diffuser | 45 | 84 | 0 | — | HTML | EDMP-C Diffusori a microugelli orientabili … |
| EDQV | diffuser | 7 | 28 | 0 | — | HTML | EDQV EDQV-PQ Diffusori quadrati a 4 vie |
| EDQV-PQ | diffuser | 4 | 16 | 0 | — | HTML | EDQV EDQV-PQ Diffusori quadrati a 4 vie |
| EDC1 | diffuser | 20 | 0 | 0 | — | HTML | EDC 1-6 Diffusori multidirezionali ad alett… |
| EDC2 | diffuser | 20 | 0 | 0 | — | HTML | EDC 1-6 Diffusori multidirezionali ad alett… |
| EDC3 | diffuser | 20 | 0 | 0 | — | HTML | EDC 1-6 Diffusori multidirezionali ad alett… |
| EDC4 | diffuser | 20 | 0 | 0 | — | HTML | EDC 1-6 Diffusori multidirezionali ad alett… |
| EDC5 | diffuser | 11 | 0 | 0 | — | HTML | EDC 1-6 Diffusori multidirezionali ad alett… |
| EDC6 | diffuser | 11 | 0 | 0 | — | HTML | EDC 1-6 Diffusori multidirezionali ad alett… |
| EDU | diffuser | 7 | 35 | 0 | — | HTML | EDU - EDU-M Diffusori a ugello orientabili … |
| EDU-M | diffuser | 5 | 0 | 0 | — | HTML | EDU - EDU-M Diffusori a ugello orientabili … |
| EDUB | diffuser | 9 | 54 | 0 | — | HTML | EDUB Diffusori a ugello orientabili a lunga… |
| EDU-F | diffuser | 6 | 30 | 0 | — | HTML | EDU-F Diffusori a ugello orientabili a lung… |
| EDU-S | diffuser | 6 | 30 | 0 | — | HTML | EDU-S - EDU-SM Diffusori a ugello orientabi… |
| EDU-SM | diffuser | 6 | 0 | 0 | — | HTML | EDU-S - EDU-SM Diffusori a ugello orientabi… |
| EDU-LFS | diffuser | 6 | 30 | 0 | — | HTML | EDU-LFS Diffusori a ugello orientabili a lu… |
| EDFDS | diffuser | 2 | 18 | 0 | — | HTML | EDFDS Diffusori circolari da pavimento |
| EVVRC | valve | 6 | 32 | 0 | — | HTML | EVVRC - EVVRB Valvole di ventilazione per l… |
| EVPMC | valve | 5 | 9 | 0 | — | HTML | EVPMC Valvole di mandata e estrazione dell'… |
| EAM-VRFN | valve | 3 | 0 | 0 | — | HTML | EAM-VRFN Valvole di mandata e ripresa in ac… |
| EDSC-C | diffuser | 3 | 138 | 1 | partial | HTML | — |
| EDSC-CC | diffuser | 2 | 90 | 5 | partial | HTML | — |
| EDSC-Q | diffuser | 2 | 90 | 7 | partial | HTML | — |
| EGE | grille | 12 | 36 | 0 | verified | HTML | — |
| EGFC | grille | 3 | 26 | 0 | partial | HTML | — |
| EDLSV | linear | 2 | 12 | 0 | verified | HTML | — |
| EGA-ONE | grille | 8 | 34 | 0 | partial | HTML | — |
| EAGF | grille | 3 | 26 | 0 | partial | HTML | — |
| EAG | grille | 3 | 26 | 0 | partial | HTML | — |
| EAL | grille | 3 | 18 | 0 | partial | HTML | — |
| EAG-AL | grille | 8 | 0 | 0 | dimensions-only | HTML | — |
| EAG-INOX | grille | 5 | 10 | 0 | partial | HTML | — |
| EAMV-V | grille | 3 | 0 | 0 | dimensions-only | HTML | — |
| EVREA | diffuser | 5 | 78 | 0 | partial | HTML | — |
| EVVAIR-C | valve | 1 | 216 | 0 | partial | HTML | — |
| EVVAIR-Q | valve | 1 | 216 | 0 | partial | HTML | — |
| EVVBOR | valve | 2 | 49 | 0 | partial | HTML | — |
| EVALI | valve | 8 | 0 | 0 | dimensions-only | HTML | — |
| EMV-PFS | diffuser | 6 | 0 | 0 | dimensions-only | HTML | — |
| EMV-S | grille | 4 | 0 | 0 | dimensions-only | HTML | — |
| EMV-J | grille | 3 | 0 | 0 | dimensions-only | HTML | — |
| EMV-BVS | grille | 3 | 0 | 0 | dimensions-only | HTML | — |
| EMV-350 | grille | 1 | 0 | 0 | dimensions-only | HTML | — |

</details>

---

## Appendice B — Documenti e pagine esaminate

**Scheda per scheda (pagine usate):**

| Documento | Pagine usate | Contenuto |
|---|---|---|
| EDLS-EDLSB rev.03 | 2-5, 10 | sezioni 1F/2F/3F, plenum, nomenclatura |
| EDLH-EDLHB rev.03 | 2-5 | sezioni 1F/2F/3F, plenum |
| EDSC-C/CC/Q Rev.00 | 4-9 | materiali, tabelle D0-D7 mandata/ripresa |
| EBLS Rev.00 | 2, 4-8 | tabella prestazioni, plenum, filtro, continuità |
| EBLF Rev.00 | 2-4 | tabella prestazioni, dimensioni, staffe |
| EGQ 01/2023 | 2-5 | sezioni, portate, plenum |
| EGA 01/2024 | 2-5 | portate, plenum |
| EGA50 01/2023 | 2-3 | portate |
| EGA50-3F 01/2025 | 1-2 | filtro 48 mm |
| EGZ50/EGZ100 01/2023 | 2-3 | portate |
| EGQR/EGQIF 2025 | 2-4 | portate, plenum |
| ETA 01/2023 | 2 | portate |
| EBL | 2-5 | portate |
| EBLR rev.1-2025 | 3 | portate |
| EDE1/EDE2 rev.1-2021 | 2-4 | portate, plenum |
| EVVMC/EVVMB 01/2024 | 1-2 | dimensioni, portate |
| EVVRC/EVVRB 01/2024 | 1-2 | dimensioni, portate |
| EVPMC 01/2023 | 1-2 | dimensioni, portate |
| ETF10 01/2024 | 1-2 | caratteristiche, perdite di carico |
| EDFL/EDFLB rev.2-2024 | 2-4 | portate |
| EDFLNA/EDFLBNA (OEM Tecnica Srl, Agg. 01/2021) | 2-4 | portate; non citata dal catalogo |

**Pagine web ufficiali consultate:** EDLS, EDLH, EBLS, EBLF, EGS, ETF10 (URL nelle tabelle §4 e §9). Per EGS è stato scaricato anche il PDF generato "scheda senza prezzi" (2 pagine): ripete le stesse 11 taglie e non riporta revisione/data.

**Listini:** `ecoclima-commercial-official` (xlsx + celle normalizzate), revisione 15-2026; verificati a campione EDLS, EPZ/EPI, EBLS, EBLF, EGS, K-EBLF. Il report di importazione `ecoclima-prices.report.json` elenca 58 issue (6 celle malformate, 23 topology review, 9 supplementi finitura, 20 differenze HTML/workbook EDE1).

---

## Appendice C — Cosa non è stato verificato

- Non ho ricalcolato tutti i 6.788 punti operativi contro i 75 PDF unici: la verifica puntuale copre le famiglie nominate e i casi segnalati dal controllo automatico.
- Non ho verificato le 6.745 righe di prezzo una per una; il campione e il report di importazione coprono le anomalie dichiarate.
- Non ho aperto i DWG/FMD citati in `docs/AUDIT-EDLS-SCHEMI-PLENUM.md`; per il plenum trapezoidale EDLS/EDLH ho usato le quote già documentate in quel report e nella scheda.
- Non ho verificato la disponibilità a magazzino né i prezzi netti riservati ai clienti: le pagine pubbliche mostrano solo i prezzi di listino.
- I documenti citati ma non presenti in `sources-manifest.json` non sono verificabili dall'EXE; il report li elenca, ma non ho modificato il manifest.
