# Audit tecnico delle schede Aermec usate dall'app

**Data:** 27 novembre 2026  
**Ambito:** ventilconvettori Aermec del catalogo `catalog-data/generated/fan-coils.json`, caricati da `src/domain/catalogs/fan-coils.ts` con lo schema `src/domain/catalogs/fan-coil-schema.ts`.  
**Fonti primarie:** due PDF tecnici Aermec (FCZ e FCZ P/PO), i relativi estratti `*.pages.json`, `catalog-data/sources-manifest.json` e `catalog-data/sources/fan-coils/manifest.json`.  
**Esito in una riga:** nessun valore numerico errato nei campi modellati dall'app (potenze, portate, rumore, quote, condizioni, tubi); restano lacune di copertura (10 modelli FCZ a 4 tubi), la posa a pavimento FCZ non modellata e alcuni campi pubblicati che lo schema non prevede.

---

## 1. Sintesi

| Voce | Conteggio |
|---|---:|
| Documenti Aermec usati dall'app | 2 PDF (33 pagine totali) + 2 estratti testo |
| Voci Aermec nel manifest generale | 2 su 672 |
| Prodotti Aermec in catalogo | 66 (FCZ 19, FCZ P 26, FCZ PO 21) |
| Punti di funzionamento (L/M/H) | 198 |
| Confronti numerici su potenze/portate/rumore | 722 |
| Quote confrontate (3 per prodotto) | 198 |
| Etichette di prevalenza FCZ PO confrontate | 63 |
| Stringhe di condizioni (caldo/freddo/rumore) | 594 |
| Configurazioni tubi e posa confrontate | 66 + 66 |
| Totale controlli | 1.709 |
| Difformità | 4 righe: 0 alte, 1 media, 3 basse |
| Dati mancanti con riscontro in scheda | 10 modelli FCZ 4 tubi + 8 gruppi di campi |
| Dati non trovati | 1 (dimensioni MZA/MZU) |
| Valori numerici errati nei campi modellati | **0** |

**Conclusione.** I dati Aermec attualmente in catalogo sono fedeli alle schede per tutti i campi numerici e per le condizioni di prova; l'unica eccezione di campo è la posa a pavimento FCZ. Le uniche differenze numeriche sono quattro artefatti floating point, non visibili nell'interfaccia perché `formatNumber` arrotonda a due decimali. I problemi reali sono di completezza: manca l'intera variante FCZ a 4 tubi (10 modelli con prestazioni pubblicate), la posa a pavimento FCZ non è rappresentata e alcuni dati pubblicati (potenza sonora, portata acqua, perdita di carico, peso, attacchi, assorbimento ventilatore) non hanno un campo nello schema.

Non ho modificato cataloghi, codice o dati e non ho eseguito commit.

---

## 2. Documenti Aermec esaminati

Le pagine sono citate con il numero **stampato sul PDF** (il numero di pagina del file è inferiore di uno).

| Documento | File locale | SHA-256 | Pagine | Revisione | URL ufficiale | Verifica |
|---|---|---|---:|---|---|---|
| Aermec FCZ | `catalog-data/sources/aermec/download-c6553b66.pdf` | `c6553b66d6b055b189b250bcf8e890c5d760f25c260a3e1fa6667919fe621e50` | 15 | `FCZ_I_UN50_16` | https://www.aermec.com/download?id=22891 | Scaricato di nuovo il 27/11/2026: SHA-256 identico |
| Aermec FCZ P / FCZ PO | `catalog-data/sources/aermec/download-1ec5da00.pdf` | `1ec5da0080c1d57539bc778b29531a481e33430524426f0854770f4359333927` | 18 | `FCZ-P_I_UN50_16` | https://www.aermec.com/download?id=22888 | Scaricato di nuovo il 27/11/2026: SHA-256 identico |
| Estratto testo FCZ | `catalog-data/sources/fan-coils/aermec-fcz.pages.json` | — | 15 | — | — | Usato per le righe di portata/rumore |
| Estratto testo FCZ P/PO | `catalog-data/sources/fan-coils/aermec-fcz-p.pages.json` | — | 18 | — | — | Usato per le righe di portata/rumore/pressione |
| Copia duplicata FCZ P | `catalog-data/sources/fan-coils/aermec-fcz-p.pdf` | `1ec5da00…` (identico) | 18 | `FCZ-P_I_UN50_16` | — | Duplicato byte-identico del PDF in `sources/aermec` |
| PDF FCZ con nome descrittivo | `catalog-data/sources/fan-coils/aermec-fcz.pdf` | — | — | — | — | **Assente**; il PDF esiste solo come `download-c6553b66.pdf` |

**Pagine effettivamente estratte.** FCZ: pagine 1–4, 14–15. FCZ P/PO: pagine 2, 9, 14–18; delle pagine 10–13 ho letto solo titoli e prime righe per verificare i codici degli accessori. Non ho letto integralmente le 33 pagine: ho estratto le pagine con dati prestazionali, quote, compatibilità accessori e caratteristiche; le altre non sono state usate per il confronto.

**Verifica online.** La pagina ufficiale del prodotto FCZ (https://global.aermec.com/it/prodotti/scheda-prodotto/globale/50hz/cat_50hz/terminal/terminali-idronici/FCZ) linka ancora:
- `Scheda prodotto (FCZ)` → `https://www.aermec.com/download?id=22891`
- `Scheda prodotto (FCZ-P)` → `https://www.aermec.com/download?id=22888`

Quindi URL e revisioni usati dall'app sono corretti e non risulta una revisione più recente di `…_UN50_16`. Il PDF FCZ ha metadata di creazione 26/06/2026; il PDF FCZ P/PO 03/11/2025. La dicitura app “dati Eurovent 2025” è coerente con le note delle tabelle (“EUROVENT listing FCU AERMEC 2025”).

---

## 3. Metodo e copertura

### 3.1 Cosa è stato confrontato

Solo i campi realmente presenti in `fan-coil-schema.ts`:

- `model`, `family`, `pipes`;
- `widthMm`, `heightMm`, `depthMm`;
- `mountings`, `dimensionNote`, `features`;
- `operatingPoints[].label`, `coolingW`, `heatingW`, `airflowM3h`, `noiseDbA`;
- `operatingPoints[].coolingConditions`, `heatingConditions`, `noiseConditions`;
- `productPhoto` (esistenza e SHA-256 del file locale);
- `sourceMetadata` (URL, revisione, SHA-256, pagina).

Non sono stati confrontati come “valori dell'app” i campi che lo schema non possiede: peso, portata acqua, perdita di carico, diametro attacchi, potenza assorbita, potenza sonora, COP/EER, refrigerante. Questi sono elencati separatamente come dati pubblicati ma non modellati.

### 3.2 Normalizzazione

- Le potenze delle schede sono in kW; l'app le memorizza in W. Conversione verificata ×1000.
- Le schede usano la virgola decimale e il punto come separatore delle migliaia (`1.008` = 1008). I valori sono stati normalizzati prima del confronto.
- Le dimensioni sono in mm, le portate in m³/h, il rumore in dB(A), la prevalenza FCZ PO in Pa.
- Le tabelle prestazionali sono state estratte con `pdfplumber`; le righe di portata aria, rumore e pressione con il testo delle pagine, perché in alcuni punti la tabella PDF unisce le celle.
- Le quote sono state lette dalle tabelle “Dimensioni e pesi” e mappate:
  - FCZ: larghezza = B, altezza = A, profondità = C;
  - FCZ P/PO: larghezza = D, altezza = C, profondità = A (come dichiarato nella nota dell'app “D × C × A”).

### 3.3 Copertura per famiglia

| Famiglia | Modelli in app | Modelli con prestazioni nella scheda | Mancanti | Punti | Confronti numerici | Esito |
|---|---:|---:|---:|---:|---:|---|
| FCZ 2 tubi | 19 | 19 | 0 | 57 | 228 | OK |
| FCZ 4 tubi | 0 | 10 | **10** | 0 | 0 | copertura mancante |
| FCZ P 2 tubi | 19 | 19 | 0 | 57 | 228 | OK |
| FCZ P 4 tubi | 7 | 7 | 0 | 21 | 77 | OK |
| FCZ PO 2 tubi | 14 | 14 | 0 | 42 | 126 | OK |
| FCZ PO 4 tubi | 7 | 7 | 0 | 21 | 63 | OK |
| **Totale** | **66** | **76** | **10** | **198** | **722** | **0 valori errati** |

I 722 confronti sono 792 potenziali (198 punti × 4 campi) meno 70 coppie null/null corrette:
- 7 portate “Alta” nulle per FCZ P 4 tubi (la scheda riporta “-”);
- 63 rumori nulli per FCZ PO (la scheda non pubblica pressione sonora, solo potenza sonora).

I 10 modelli FCZ 4 tubi con prestazioni pubblicate ma assenti in app sono:
`FCZ101, FCZ201, FCZ301, FCZ401, FCZ501, FCZ601, FCZ701, FCZ801, FCZ901, FCZ1001`.

Non sono conteggiate come “mancanti” le varianti che la scheda quota ma per cui non pubblica una tabella prestazionale:
- FCZ P 4 tubi: `FCZ101P, FCZ102P, FCZ202P, FCZ302P, FCZ402P, FCZ502P, FCZ602P, FCZ702P, FCZ802P, FCZ1001P` (solo quote, pag. 17);
- FCZ versioni 102: `FCZ102, FCZ202, FCZ302, FCZ402, FCZ502, FCZ602, FCZ702, FCZ802` (solo quote, pag. 15).

L'app non le include e non le stima: è la scelta corretta, perché non esistono prestazioni pubblicate da confrontare.

---

## 4. Riscontro puntuale (campione rappresentativo)

| Modello | Campo | Valore app | Valore scheda | Pagina | Esito |
|---|---|---|---|---|---|
| FCZ100 | freddo / caldo 45-40 / portata / rumore L-M-H | 650-840-1000 W; 720-990-1190 W; 110-160-200 m³/h; 23-30-37 dB(A) | 0,65-0,84-1,00 kW; 0,72-0,99-1,19 kW; 110-160-200 m³/h; 23,0-30,0-37,0 dB(A) | FCZ p. 14 | OK |
| FCZ250 | caldo “Alta” | 2009,9999999999998 W | 2,01 kW = 2010 W | FCZ p. 14 | artefatto float, valore sostanziale corretto |
| FCZ201P | portata “Alta” | `null` | “-” (non pubblicata) | FCZ P p. 15 | OK, null corretto |
| FCZ200PO | etichette prevalenza | Bassa · 21 Pa; Media · 50 Pa; Alta · 63 Pa | 21 / 50 / 63 Pa | FCZ P p. 15 | OK |
| FCZ100P | larghezza × altezza × profondità | 452 × 453 × 216 mm | D 452; C 453; A 216 mm | FCZ P p. 17 | OK |
| FCZ100 | larghezza × altezza × profondità | 640 × 486 × 220 mm | B 640; A 486; C 220 mm | FCZ p. 15 | OK |
| FCZ100 | potenza sonora | non memorizzata (solo 23-30-37 dB(A) di pressione) | 31,0-38,0-45,0 dB(A) | FCZ p. 14 | dato pubblicato non modellato |

Il confronto completo, prodotto per prodotto, è stato eseguito con uno script di audit su tutti i 66 prodotti; la tabella sopra riporta solo i casi che illustrano il metodo e le uniche anomalie.

### 4.1 Mappatura accessori MZA/MZU (dato tecnico nel codice)

Il codice `src/domain/catalogs/fan-coils.ts` contiene la mappa `AERMEC_COVER_GROUPS`, usata per associare a ogni FCZ P il codice copertura MZA/MZU. Il confronto con FCZ P p. 9 è corretto:

| Modelli FCZ P | Gruppo copertura app | Copertura scheda |
|---|---|---|
| 100P, 101P, 102P, 150P | 100 | MZA100 / MZU100 (versioni 100, 101, 102, 150) |
| 200P, 201P, 202P, 250P | 200 | MZA200 / MZU200 (200, 201, 202, 250) |
| 300P, 301P, 302P, 350P | 300 | MZA300 / MZU300 (300, 301, 302, 350) |
| 400P, 401P, 402P, 450P, 500P, 501P, 502P, 550P | 500 | MZA500 / MZU500 (400, 401, 402, 450, 500, 501, 502, 550) |
| 600P, 601P, 602P, 650P, 700P, 701P, 702P, 750P, 800P, 801P, 802P, 850P | 800 | MZA800 / MZU800 (600–850) |
| 900P, 901P, 950P, 1000P, 1001P | 900 | MZA900 / MZU900 (900, 901, 950, 1000, 1001) |

Esito: **corretto**. La funzione si applica solo a `family === "FCZ P"`, coerente con la scheda (P, PPC, PR; non PO). Le dimensioni delle coperture non sono pubblicate (vedi M10).

---

## 5. Tabella delle difformità

| # | Prodotto / modello | Campo | Valore app | Valore scheda | Pagina / URL | Gravità | Nota |
|---|---|---|---|---|---|---|---|
| D1 | FCZ (tutti i 19 modelli) | `mountings` | `["wall","ceiling"]` | Installazione “universale e a pavimento”; accessori per parete, soffitto e pavimento (SPCZ, FIKIT, AMP, ZXZ) | FCZ p. 1, 2 e 4 — https://www.aermec.com/download?id=22891 | **media** | La scheda documenta anche la posa a pavimento. L'app non la offre, ma il modello 3D FCZ mostra i piedini: la UI è incoerente rispetto al disegno. |
| D2 | FCZ250 (Alta), FCZ450 (Alta), FCZ600 (Media), FCZ700 (Bassa) | `heatingW` / `coolingW` | `2009.9999999999998`; `4030.0000000000005` (tre casi) | 2010 W; 4030 W | FCZ p. 14 — https://www.aermec.com/download?id=22891 | **bassa** | Artefatti floating point. `formatNumber` arrotonda a due decimali in kW, quindi non sono visibili; il JSON però non è pulito. |
| D3 | Tutti i 66 prodotti | `sourceMetadata.page` | Pagina della tabella prestazionale (14, 15 o 16) | Le quote sono a p. 15 (FCZ) e p. 17–18 (FCZ P/PO) | FCZ p. 15; FCZ P p. 17–18 | **bassa** | Il riferimento è corretto per le prestazioni, non per le dimensioni. Se il dossier cita “pagina N” anche per l'ingombro, il dato è su un'altra pagina. Nessun valore errato. |
| D4 | `docs/AUDIT-2026-10-23.md` (documentazione interna, non app) | Riferimento PDF FCZ-P | “scheda FCZ-P rev.16” → `id=22891` | FCZ-P rev.16 è `id=22888`; `id=22891` è FCZ | https://www.aermec.com/download?id=22891 / https://www.aermec.com/download?id=22888 | **bassa** | Errore di riferimento nella documentazione interna. Il catalogo dell'app usa correttamente `22888` per FCZ P/PO e `22891` per FCZ. |

**Nessuna difformità alta.** Non sono stati trovati valori di potenza, portata, rumore, quota, condizione o configurazione tubi diversi dalla scheda.

### Nota sulla classificazione FCZ

L'app tratta FCZ come “canalizzabile” (`DUCTED_FAMILIES` include `FCZ`) e la UI dice “La FCZ è canalizzabile”. Aermec descrive FCZ come ventilconvettore “per installazione universale e a pavimento” e nella pagina prodotto parla di “possibilità anche di essere canalizzati”. La classificazione è quindi difendibile, ma non deve far perdere la posa a pavimento (D1) e non rende FCZ un'unità senza mobile come FCZ P/PO. Suggerisco di verificare che il 3D e le proprietà non trattino FCZ come un'unità da incasso.

---

## 6. Tabella dei dati mancanti

La colonna **Stato** distingue:
- **trovato**: il dato è pubblicato nella scheda e potrebbe essere aggiunto all'app;
- **non pubblicato**: la scheda riporta “-” o non tratta il campo; il null dell'app è corretto;
- **non trovato**: il dato non è stato trovato nelle fonti ufficiali controllate;
- **non modellato**: il dato esiste ma lo schema dell'app non ha un campo per memorizzarlo.

| # | Prodotto | Campo | Fonte ufficiale (URL / pagina) | Valore | Stato | Note |
|---|---|---|---|---|---|---|
| M1 | FCZ101, FCZ201, FCZ301, FCZ401, FCZ501, FCZ601, FCZ701, FCZ801, FCZ901, FCZ1001 | Intera variante 4 tubi: `pipes`, `operatingPoints`, `width/height/depth` | FCZ p. 15 — https://www.aermec.com/download?id=22891 | 10 modelli. Esempi: FCZ101 freddo 0,65-0,84-1,00 kW, caldo 65/55 0,75-1,01-1,17 kW, 110-160-200 m³/h, 23-30-37 dB(A), 486×640×220 mm, 14 kg. FCZ201: 0,89-1,28-1,60 / 1,02-1,35-1,60; 140-220-290; 27-38-43; 486×750×220; 15 kg. FCZ901: 4,29-5,00-6,91 / 4,73-5,63-5,72; 700-930-1140; 43-49-54; 591×1320×220; 34 kg. | **trovato** | Copertura 0/10. La tabella 4 tubi è pubblicata. Per i 7 modelli sovrapposti (201–901) i valori termici coincidono con FCZ P 4 tubi; FCZ101/801/1001 non hanno corrispondente in FCZ P. Le quote sono quelle FCZ. È la lacuna più rilevante. |
| M2 | FCZ e FCZ P (45 modelli) | Potenza sonora per velocità | FCZ p. 14; FCZ P p. 14–15 — https://www.aermec.com/download?id=22891 / 22888 | 135 valori. Es. FCZ100: 31,0-38,0-45,0 dB(A); FCZ100P: 31,0-38,0-45,0 dB(A). | **non modellato** | Lo schema ha solo `noiseDbA`, che è la pressione sonora (23-30-37 dB(A) per FCZ100). La potenza sonora pubblicata non è mostrata. |
| M3 | FCZ PO (21 modelli) | Potenza sonora “inlet + radiated” e “outlet” | FCZ P p. 15–16 — https://www.aermec.com/download?id=22888 | 126 valori. Es. FCZ200PO: 41,0-56,0-59,0 e 37,0-52,0-55,0 dB(A); FCZ900PO: 54,0-60,0-62,0 e 52,0-59,0-61,0 dB(A). | **non modellato** | `noiseDbA` è null perché la scheda non pubblica la pressione sonora: il null è corretto. Ma la potenza sonora è disponibile e l'app non la mostra. |
| M4 | Tutti i 66 | Portata acqua utenza | FCZ p. 14–15; FCZ P p. 14–16 | 198 valori. Es. FCZ100 caldo 45/40: 126-173-207 l/h; FCZ200PO: 160-224-248 l/h. | **non modellato** | Utile per il calcolo idraulico; lo schema non ha un campo. |
| M5 | Tutti i 66 | Perdita di carico lato utenza | FCZ p. 14–15; FCZ P p. 14–16 | 198 valori. Es. FCZ100: 4-7-10 kPa; FCZ200PO: 8-13-15 kPa. | **non modellato** | Utile per la selezione pompa/valvole; lo schema non ha un campo. |
| M6 | Tutti i 66 | Peso | FCZ p. 15; FCZ P p. 17–18 | Es. FCZ100 13 kg; FCZ100P 12 kg; FCZ200PO 12 kg; FCZ901/1001 34 kg. | **non modellato** | Lo schema non ha `weightKg`. I pesi variano anche per versione/allestimento. |
| M7 | Tutti i 66 | Diametro raccordi idraulici | FCZ p. 14–15; FCZ P p. 14–16 | Es. FCZ100 1/2"; FCZ300 3/4"; FCZ201 1/2" principale + 1/2" secondario; FCZ301 3/4" + 1/2". | **non modellato** | Lo schema ha `pipes` (2/4) ma non il diametro. |
| M8 | Tutti i 66 | Potenza assorbita ventilatore | FCZ p. 14–15; FCZ P p. 14–16 | Es. FCZ100 19-29-35 W; FCZ200PO 28-41-74 W. | **non modellato** | Lo schema non ha un campo per l'assorbimento. Attenzione al refuso 627 W della scheda FCZ P (vedi §8). |
| M9 | FCZ P / FCZ PO (47 modelli) | Accessori: GAF, GA, PA, plenum, raccordo 90°, CHF, DSC4, ecc. | FCZ P p. 9–13 — https://www.aermec.com/download?id=22888 | Codici e compatibilità pubblicati per modello/versione. | **non modellato** | L'app modella solo le coperture MZA/MZU. Gli altri accessori non entrano nella distinta. |
| M10 | FCZ P (26 modelli) | Dimensioni MZA/MZU | FCZ P p. 9 (solo codici/compatibilità); p. 17–18 (solo unità); pagina prodotto Aermec; ricerca web | **non trovato** | **non trovato** | La scheda quota il ventilconvettore, non il frontale delle coperture. Nessuna tabella dimensionale MZA/MZU trovata. Se serve per il 3D o per la distinta, va chiesta ad Aermec; non stimarla. |
| M11 | FCZ P 4 tubi: FCZ101P, FCZ102P, FCZ202P, FCZ302P, FCZ402P, FCZ502P, FCZ602P, FCZ702P, FCZ802P, FCZ1001P | Prestazioni | FCZ P p. 17 — https://www.aermec.com/download?id=22888 | Solo quote (es. 101P/102P 452×453×216 mm; 202P 562×453×216; 1001P 1147×558×216). | **non pubblicato** | Non hanno tabella prestazionale; l'app non le include e non le stima. Scelta corretta. |
| M12 | FCZ102, FCZ202, FCZ302, FCZ402, FCZ502, FCZ602, FCZ702, FCZ802 | Prestazioni | FCZ p. 15 — https://www.aermec.com/download?id=22891 | Solo quote (es. FCZ102 486×640×220 mm; FCZ202 486×750×220). | **non pubblicato** | Varianti 102 senza tabella prestazionale; l'app non le include. |

### Dati “non pubblicati” che non sono errori

- **FCZ P 4 tubi, portata “Alta”**: la scheda riporta “-” per FCZ201P…FCZ901P. L'app memorizza `airflowM3h: null`: corretto.
- **FCZ PO, `noiseDbA`**: la scheda non pubblica la pressione sonora, solo la potenza sonora. Il null è corretto; il dato mancante è la potenza sonora (M3).
- **FCZ P 4 tubi e FCZ 102**: varianti senza tabella prestazionale; l'app non le inventa.

### Nota sul fallback di portata FCZ P 4 tubi

Per i 7 modelli FCZ P 4 tubi la scheda non pubblica la portata alla velocità alta (“-”). L'app, in `fanCoilAirPoint`, usa la portata della velocità più alta che la dichiara (di norma la media) mantenendo la capacità della velocità alta. È una scelta conservativa per il dimensionamento dei canali, ma **la combinazione “capacità alta + portata media” non è un punto pubblicato**: va presentata come stima di dimensionamento, non come dato di scheda. Il catalogo, dal canto suo, memorizza correttamente `airflowM3h: null` per il punto alto.

### Dati non trovati

L'unico dato non trovato è **M10 (dimensioni MZA/MZU)**. Fonti controllate:
- FCZ P rev.16, p. 9 (tabella compatibilità MZA/MZU, solo codici e versioni);
- FCZ P rev.16, p. 17–18 (quote dell'unità, non delle coperture);
- pagina prodotto Aermec FCZ/FCZ-P;
- ricerca web con query “Aermec MZA MZU mobile di copertura FCZ P dimensioni scheda tecnica”.

Nessuna di queste fonti riporta quote del frontale MZA/MZU.

---

## 7. Campi pubblicati ma non modellati: impatto

Questi campi non sono “errori” del catalogo, ma limiti dello schema `fan-coil-schema.ts`. Se l'app deve produrre una distinta completa o un calcolo idraulico, vanno aggiunti; altrimenti è sufficiente dichiararli come non gestiti.

| Campo | Dove è pubblicato | Perché può servire |
|---|---|---|
| Potenza sonora | FCZ p. 14; FCZ P p. 14–16 | Confronto acustico tra versioni canalizzate e non; per FCZ PO è l'unico dato di rumore disponibile. |
| Portata acqua | FCZ p. 14–15; FCZ P p. 14–16 | Calcolo idraulico, selezione valvole, verifica delta T. |
| Perdita di carico | FCZ p. 14–15; FCZ P p. 14–16 | Selezione pompa/valvole, bilanciamento. |
| Peso | FCZ p. 15; FCZ P p. 17–18 | Verifica strutturale, trasporto, POS. |
| Diametro raccordi | FCZ p. 14–15; FCZ P p. 14–16 | Distinta, raccorderia, compatibilità valvole. |
| Potenza assorbita ventilatore | FCZ p. 14–15; FCZ P p. 14–16 | Bilancio elettrico, ausiliari. |
| Accessori | FCZ P p. 9–13 | Distinta e preventivo (oggi solo MZA/MZU). |

---

## 8. Anomalie nelle schede Aermec (non nell'app)

Durante l'estrazione sono emersi due probabili refusi nelle colonne che l'app non usa:

1. **FCZ P p. 15–16, potenza assorbita ventilatore**: per FCZ500PO e FCZ501PO la velocità alta riporta `627` W, mentre le altre taglie della stessa fascia stanno tra 56 e 71 W. È quasi certamente un refuso (probabilmente 62 W). L'app non memorizza l'assorbimento, quindi non c'è impatto; se in futuro aggiunge il campo, non copiare 627 W.
2. **FCZ P p. 16, portata acqua raffreddamento FCZ701PO**: la sequenza è `729 855 28` l/h; l'ultimo valore è quasi certamente `928` l/h (confronto con le taglie adiacenti). Anche questo è in una colonna non modellata.

Nessuna di queste anomalie riguarda potenze, portate aria, rumore, quote o condizioni usate dall'app.

---

## 9. Documenti non presenti localmente o non verificabili

| Documento / dato | Stato | Dettaglio |
|---|---|---|
| `catalog-data/sources/fan-coils/aermec-fcz.pdf` | assente con questo nome | Il PDF FCZ è presente come `catalog-data/sources/aermec/download-c6553b66.pdf`, SHA-256 verificato. Nessun impatto sui dati; il nome descrittivo manca solo nella cartella `fan-coils`. |
| Aermec in `sources/hvac`, `sources/splits`, `sources/vrv`, `sources/heat-pumps` | nessun documento | Non esistono PDF/HTML Aermec in queste cartelle e non esistono prodotti Aermec in `hvac.json`, `splits.json`, `vrv.json`, `heat-pumps.json`. L'audit Aermec coincide quindi con i 66 ventilconvettori. |
| Dimensioni MZA/MZU | **non trovato** | Vedi M10. Fonti controllate: FCZ P p. 9, p. 17–18, pagina prodotto, ricerca web. |
| FCZ P 4 tubi: varianti 101P, 102P, 202P, 302P, 402P, 502P, 602P, 702P, 802P, 1001P | non verificabili prestazionalmente | La scheda le quota a p. 17 ma non pubblica una tabella prestazionale. L'app non le include: corretto. |
| FCZ 102/202/302/402/502/602/702/802 | non verificabili prestazionalmente | La scheda le quota a p. 15 ma non pubblica una tabella prestazionale. L'app non le include: corretto. |
| FCZ-D, FCZ-ASW, MZC | fuori ambito | Documenti Aermec esistenti (FCZ-D `id=13494`, MZC `id=15454`), ma l'app non ha prodotti FCZ-D/ASW/MZC. Non sono “mancanti” per questo catalogo. |
| FCZ-P rev.12 inglese (`FCZ-P_Y_UN50_12`) | non usato | Trovato online in copie non ufficiali; è più vecchio della rev.16 italiana usata dall'app. Non è una fonte valida per l'audit. |
| `sources-manifest.json` | verificato | 2 voci Aermec su 672; entrambe presenti e con SHA-256 allineato ai PDF locali. |
| `sources/fan-coils/manifest.json` | verificato | Contiene `aermec-fcz` e `aermec-fcz-p` con gli stessi SHA-256. |

---

## 10. Raccomandazioni

1. **Aggiungere i 10 modelli FCZ 4 tubi** da FCZ p. 15, con `pipes: "4"`, prestazioni 65/55 e 7/12, portate, rumore e quote FCZ. Sono l'unica vera lacuna di copertura; per i 7 modelli sovrapposti (201–901) i valori termici coincidono con FCZ P 4 tubi, ma le quote sono diverse e vanno prese da FCZ p. 15.
2. **Aggiungere `floor` a `mountings` per FCZ** (schema, UI e 3D). La scheda documenta la posa a pavimento e il 3D mostra già i piedini.
3. **Pulire i quattro artefatti float** (`2009.9999999999998`, `4030.0000000000005` ×3) portandoli a `2010` e `4030`.
4. **Valutare l'aggiunta della potenza sonora** (almeno per FCZ PO, dove è l'unico dato di rumore). In alternativa, aggiungere una nota esplicita che `noiseDbA` è pressione sonora e che la potenza sonora è nella scheda.
5. **Correggere il riferimento in `docs/AUDIT-2026-10-23.md`**: FCZ-P è `id=22888`, non `id=22891`.
6. **Se serve la distinta completa**, aggiungere portata acqua, perdita di carico, peso, diametro attacchi e assorbimento ventilatore; altrimenti dichiararli come non gestiti.
7. **Citare la pagina delle quote** separatamente nel dossier (p. 15 per FCZ, p. 17–18 per FCZ P/PO), perché `sourceMetadata.page` punta alla tabella prestazionale.
8. **Non stimare le dimensioni MZA/MZU**: non sono pubblicate. Chiedere la scheda ad Aermec se servono per il 3D o per la distinta.

---

## 11. Appendice A — Elenco modelli in catalogo

| Famiglia | Modelli |
|---|---|
| FCZ 2 tubi (19) | FCZ100, FCZ150, FCZ200, FCZ250, FCZ300, FCZ350, FCZ400, FCZ450, FCZ500, FCZ550, FCZ600, FCZ650, FCZ700, FCZ750, FCZ800, FCZ850, FCZ900, FCZ950, FCZ1000 |
| FCZ P 2 tubi (19) | FCZ100P, FCZ150P, FCZ200P, FCZ250P, FCZ300P, FCZ350P, FCZ400P, FCZ450P, FCZ500P, FCZ550P, FCZ600P, FCZ650P, FCZ700P, FCZ750P, FCZ800P, FCZ850P, FCZ900P, FCZ950P, FCZ1000P |
| FCZ P 4 tubi (7) | FCZ201P, FCZ301P, FCZ401P, FCZ501P, FCZ601P, FCZ701P, FCZ901P |
| FCZ PO 2 tubi (14) | FCZ200PO, FCZ250PO, FCZ300PO, FCZ350PO, FCZ400PO, FCZ450PO, FCZ500PO, FCZ550PO, FCZ600PO, FCZ650PO, FCZ700PO, FCZ750PO, FCZ900PO, FCZ950PO |
| FCZ PO 4 tubi (7) | FCZ201PO, FCZ301PO, FCZ401PO, FCZ501PO, FCZ601PO, FCZ701PO, FCZ901PO |
| **FCZ 4 tubi mancanti (10)** | **FCZ101, FCZ201, FCZ301, FCZ401, FCZ501, FCZ601, FCZ701, FCZ801, FCZ901, FCZ1001** |

## 12. Appendice B — Fonti controllate

**Ufficiali Aermec**
- Pagina prodotto FCZ: https://global.aermec.com/it/prodotti/scheda-prodotto/globale/50hz/cat_50hz/terminal/terminali-idronici/FCZ
- Scheda FCZ rev.16: https://www.aermec.com/download?id=22891
- Scheda FCZ P/PO rev.16: https://www.aermec.com/download?id=22888
- Scheda FCZ-D: https://www.aermec.com/download?id=13494 (non usata)
- Scheda MZC: https://www.aermec.com/download?id=15454 (non usata)
- Pagina UK FCZ (frase “possibility also of being ducted”): https://www.aermec.co.uk/products/fcz

**Copie/mirror trovate in ricerca, non usate come fonte primaria**
- https://gimli.freetls.fastly.net/tavolla/Products/Attachments/46170/scheda-tecnica-fczp.pdf (stessa revisione FCZ-P_I_UN50_16)
- https://elettromega.it/img/cms/dC-FCZP-0_fcz_P_scheda_tecnica.pdf (versione diversa, non usata)
- https://www.e-nit.lt/images/Userfiles/AERMEC/FCZ_PO.pdf (versione inglese FCZ-P_Y_UN50_12, più vecchia)

**Locali**
- `catalog-data/sources-manifest.json`
- `catalog-data/sources/fan-coils/manifest.json`
- `catalog-data/sources/aermec/download-c6553b66.pdf`
- `catalog-data/sources/aermec/download-1ec5da00.pdf`
- `catalog-data/sources/fan-coils/aermec-fcz.pages.json`
- `catalog-data/sources/fan-coils/aermec-fcz-p.pages.json`
- `catalog-data/generated/fan-coils.json`
- `src/domain/catalogs/fan-coil-schema.ts`
- `src/domain/catalogs/fan-coils.ts`

---

## 13. Riproducibilità

L'audit è stato eseguito con:
- `pdfplumber` per le tabelle prestazionali e le tabelle quote;
- i file `*.pages.json` per le righe di portata, rumore e pressione;
- normalizzazione kW→W, virgola decimale e punto migliaia;
- confronto automatico di tutti i 66 prodotti, 198 punti e 722 valori numerici;
- verifica SHA-256 dei PDF locali e dei file appena scaricati dagli URL ufficiali;
- verifica dell'esistenza e dello SHA-256 delle immagini `public/catalog-assets/fan-coils/aermec-fcz.png` e `aermec-fcz-p.png`.

Nessun file di catalogo, codice o dato è stato modificato. Il presente report è l'unico file prodotto.
