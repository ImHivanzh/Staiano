# Audit schemi plenum/bocchette serie EDLS vs sito Ecoclima

Data: 27 novembre 2026
Stato: **analisi conclusa e interventi applicati** (vedi §0)
Perimetro: famiglia EDLS/EDLSB, EDLH/EDLHB (tabella plenum condivisa "EDLS - EDLH"),
EDLSV/EDLSVB (serie EDLS in area VMC).

---

## 0. Interventi applicati

Nessun dato del produttore è stato modificato o stimato: dove la scheda è ambigua
il valore resta quello pubblicato e l'anomalia diventa esplicita.

| Voce | Esito | File |
|---|---|---|
| I11 — bocca del trapezio da E invece del collo H | **corretto**: nuova `trapezoidalNeckForTerminal()` che legge la H di catalogo (65 / 75) invece di `heightMm` (80 / 90); usata dal 3D e dallo spostamento del corpo | `src/domain/ducted/attached-plenums.ts`, `src/configurator/viewer3d/SystemMeshes.tsx` |
| I1 — collo 3F-FB più stretto della faccia | **reso esplicito**: nuova `cataloguePlenumFitIssue()` e avviso nell'inspector; il valore 165 resta quello di scheda | `src/domain/air-terminals/commercial-bom.ts`, `src/configurator/properties/PlenumProperties.tsx` |
| I2 — EPLS proposto come bocchetta | **corretto**: EPLS passa da `terminal` a `insulated-plenum`, sia nel generatore sia nei dati già normalizzati; il plenum non compare più fra le scelte della bocchetta EDLSV | `scripts/catalog-import/ecoclima-price-workbooks.py`, `catalog-data/generated/ecoclima-prices.json` |
| I10 — altezza P non quotata in pianta | **corretto**: la pianta del plenum mostra anche la quota verticale (`L × H · h P`) | `src/configurator/properties/SectionSketches.tsx` |
| I3 / I4 / I5 / I6 / I7 / I8 / I9 | **invariati**: richiedono un dato o una decisione del produttore (vedi §5) | — |

Regressioni coperte da test:

* `commercial-bom.test.ts` — la bocca del trapezio vale 65 / 75 mentre le altezze di
  sezione sono 80 / 90; l'avviso di accoppiamento compare **solo** per la 3F-FB;
  EPLS non è più fra le scelte della bocchetta EDLSV.
* `collisions.test.ts` — la posizione del plenum a soffitto usa il collo di scheda.

Verifiche eseguite: `src/domain/air-terminals`, `src/domain/ducted`,
`src/configurator/viewer3d`, `src/services/export` (91 file, 1019 test) e
`src/services/pdf`, `src/services/render3d`, `src/services/project` (14 file, 70 test):
tutti verdi. `tsc --noEmit` è pulito sui file toccati; restano 14 errori in due file
di lavoro non tracciati (`src/domain/geometry/zz-diff.test.ts`, `zz-geo.test.ts`),
non miei e non collegati agli EDLS.

Non è stata eseguita la ricompilazione/deploy: l'albero contiene 39 file modificati
non committati di lavoro parallelo, quindi pubblicare ora distribuirebbe anche quelli.

---

## 1. Metodo

Fonti usate, tutte già archiviate in `catalog-data/sources/ecoclima/` (nessuno scraping nuovo):

| Documento | File | Contenuto usato |
|---|---|---|
| Scheda tecnica EDLS-EDLSB rev.03 2025 | `EDLS-42ab2d1f-1.txt` | tabelle sezione (A B C D E), plenum (L L1 L2 stacchi Ød P H E F), nomenclatura, installazione |
| Brochure EDLS_EDLH rev.00 | `complete-edls-42ab2d1f-0.txt` | disegni plenum, tabelle EDLS-EDLH |
| Scheda tecnica EDLH-EDLHB rev.03 2025 | `complete-edlh-12ecbf8b-1.txt` | tabella sezione L A B C D (senza E) |
| Pagina EDLS | `complete-edls-42ab2d1f.html` | finiture (EDLS RAL9005 / EDLSB RAL9016), "come ordinare" |
| Pagina EDLSV | `complete-edlsv-f8af1f05.html` | plenum EPLS 500/800, manicotti Ø63 |

Perimetro verificato sui 109 record di `ecoclima.inventory.json`: le pagine prodotto con codice
`EDL*` sono **tre** (EDLS, EDLH, EDLSV), per **14 varianti** totali (6 + 6 + 2). Non esistono
altre pagine della serie. La tabella plenum è unica e condivisa ("EDLS - EDLH") nella brochure
rev.00, mentre EDLSV ha un plenum proprio (EPLS).

Lato applicazione:

* `catalog-data/generated/ecoclima.json` — 6 varianti EDLS, 6 EDLH, 2 EDLSV
* `catalog-data/generated/ecoclima-prices.json` — `accessorySpecifications` (quote plenum, stacchi, ponti)
* `catalog-data/generated/ecoclima.inventory.json` — stato di verifica per pagina
* codice: `src/domain/air-terminals/{geometry,trapezoidal-plenum,commercial-bom,size}.ts`,
  `src/domain/ducted/attached-plenums.ts`,
  `src/configurator/properties/{PlenumProperties,SectionSketches}.tsx`,
  `src/configurator/viewer3d/{SystemMeshes,trapezoidal-plenum-shell}.ts`

Gli schemi verificati sono tre, tutti generati dagli stessi dati:

1. **pianta quotata** del plenum nell'inspector (`PlenumSketch`, `SectionSketches.tsx:193-365`);
2. **corpo 3D** del plenum, rettangolare o trapezoidale (`trapezoidal-plenum-shell.ts`);
3. **campi quota** Larghezza/Altezza/Profondità (`PlenumProperties.tsx:274-276`).

---

## 2. Dati di riferimento della scheda

Sezione diffusore (colonne A B C D E) e plenum (P H E F Ød) per configurazione:

| Config | A | B | C | D | E sez. | P | H | E plenum | F | Ød | ponti |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1F-20 | 60 | 55 | 48 | 41 | 80 | 240 | 65 | 80 | 49 | 145 | 2 |
| 1F-30 | 70 | 65 | 58 | 51 | 90 | 240 | 75 | 80 | 49 | 145 | 2 |
| 2F-20 | 100 | 95 | 88 | 81 | 120 | 300 | 105 | 80 | 49 | 145 | 2 |
| 2F-30 | 120 | 115 | 108 | 101 | 140 | 300 | 125 | 80 | 49 | 198 | 2 |
| 3F-20 | 140 | 135 | 128 | 121 | 160 | 300 | 145 | 80 | 49 | 198 | 2 (3 a L=2000) |
| 3F-30 | 170 | 165 | 158 | 151 | 190 | 300 | **165** | 80 | 49 | 198 | 2 (3 a L=2000) |

Numero stacchi: 1 feritoia → 1 a L 800/1000, 2 da 1200; 2 e 3 feritoie → sempre 2.
Lunghezze commerciali: 800 / 1000 / 1200 / 1500 / 2000 mm. L1 = L, L2 = L − 30.

Due regolarità verificabili su 5 configurazioni su 6:

* **E sez. = A + 20** (60→80, 70→90, 100→120, 120→140, 140→160, 170→190) — sempre vera;
* **H = A + 5** (60→65, 70→75, 100→105, 120→125, 140→145) — **falsa per 3F-30**, dove H = 165 = A − 5.

---

## 3. Confronto app ↔ scheda (esito: trascrizione fedele)

Verifica puntuale delle 30 combinazioni (6 configurazioni × 5 lunghezze):

| Voce | Esito |
|---|---|
| larghezza diffusore (`widthMm`) = A | corretto su 6/6 |
| altezza sezione (`faceHeightMm`) = E sez. | corretto su 6/6 |
| profondità corpo (`bodyDepthMm`) = 60 | costante, coerente con "profilo verticale 60 mm" |
| plenum `widthMm` = H | corretto su 6/6 |
| plenum `heightMm` = P | corretto su 6/6 |
| `portDiameterMm` = Ød | corretto su 6/6 |
| `portCount` per lunghezza | corretto su 30/30 |
| `fixingBridgeQuantity` | corretto, incluso 3 a L=2000 per 3 feritoie |
| punti di funzionamento (portata, lancio, rumore) | corretti su 36/36 |

**Non ho trovato errori di trascrizione.** L'app riporta la scheda in modo fedele, comprese
le due anomalie del documento originale. Questo cambia la natura del piano: la maggior parte
delle azioni non è "correggere un numero sbagliato", è **rendere esplicito e verificabile
ciò che oggi è implicito o assunto**.

---

## 4. Incongruenze riscontrate

### I1 — 3F-FB (3 feritoie, 30 mm): collo plenum più stretto del diffusore — gravità ALTA

* Scheda sezione: A = 170, B = 165, E = 190 (`EDLS-42ab2d1f-1.txt:402`).
* Scheda plenum: Ød 198, P 300, **H 165**, E 80, F 49 (`EDLS-42ab2d1f-1.txt:480`).
* Regola **H = A + 5** rispettata dalle altre 5 configurazioni; qui H = 165 = A − 5 (e coincide con B).
* Conseguenza fisica: il collo del plenum (165) è più stretto della faccia del diffusore (170),
  quindi il diffusore non entra nel plenum — interferenza di 5 mm, contro i 5 mm di gioco delle
  altre varianti.
* Effetto nell'app: il dato è ereditato senza segnalazione
  (`ecoclima-prices.json` → `accessorySpecifications`, famiglia EDLS, `slotCount 3`, `slotWidthMm 30`).
  In soffitto diventa `depthMm = 165` (`commercial-bom.ts:35-57`), in parete `heightMm = 165`
  con faccia diffusore 190. Lo schema 3D e la pianta mostrano un accoppiamento che a disegno non esiste.
* Lettura più probabile: refuso della scheda, H atteso 175. Non è però dimostrabile senza
  conferma del produttore: A = 170 è coerente con la serie FB (70 / 120 / 170, passo 50) e con
  E = A + 20 = 190.

### I2 — EDLSV: il plenum EPLS è pubblicato dal sito ma non esiste nell'app — gravità ALTA

* Sito (`complete-edlsv-f8af1f05.html`), sezione "Dimensioni Plenum e Sistema di Montaggio con
  Ponti di Fissaggio": "EPLS - Plenum isolato", "Plenum EPLS 500 comprensivo di 2 manicotti
  tipo A Ø 63 mm", "Plenum EPLS 800 comprensivo di 3 manicotti tipo A Ø 63 mm", "Serranda tipo C
  e manicotto tipo B Ø 75 mm opzionali", più immagine tecnica del plenum.
* App: per EDLSV `accessorySpecifications` contiene `plenum: null` per entrambe le varianti (500, 800)
  → **non è possibile agganciare alcun plenum a EDLSV**, e la famiglia non è coperta da `EPI-EDL`
  (che è solo EDLS/EDLH).
* In più `ecoclima-prices.json` registra `EPLS` con `kind: "terminal"` (2 record): un accessorio
  classificato come terminale.
* `ecoclima.inventory.json` dà EDLSV come `verified-published-tables` con
  `missingFrontGeometryVariantIds: []`: la verifica non ha intercettato l'accessorio mancante.

### I3 — Plenum trapezoidale applicato alle FA (20 mm) per assunzione — gravità MEDIA-ALTA

* Le quote 149 / 75 / 240 / 50 / 141 / Ø145 / collare 80 / testata 15 vengono dai disegni
  Ecoclima **FMD.00097677** (L 2000) e **FMD.00097674** (L 1200) del **EPI-EDL-FB**
  (`trapezoidal-plenum.ts:1-22`).
* `usesTrapezoidalDrawing` (`trapezoidal-plenum.ts:33-42`) restituisce `true` anche per
  `widthMm = 65`, cioè per **1F-FA (20 mm)**; il commento alle righe 29-31 dichiara l'assunzione
  ("stessa parte alta, collo ridotto: assunzione").
* La scheda rev.03 **non pubblica** la parte alta 149 per nessuna variante: pubblica solo H (collo)
  e P. Quindi per le FA lo schema mostra una forma che il produttore non documenta, e la profondità
  in pianta passa da H = 65 (tabella) a 149 (disegno FB).
* Effetto: `terminalPlenumBody` sostituisce H con 149 (`commercial-bom.ts:47-53`) e
  `SystemMeshes.tsx:289` disegna il trapezio solo con `depthMm === 149` (soffitto) o
  `heightMm === 149` (parete). La variante FA non ha alcun disegno a supporto.

### I4 — La lettera "E" ha due significati nella stessa scheda — gravità MEDIA

* Tabella sezione: **E = altezza del diffusore** (80 / 90 / 120 / 140 / 160 / 190).
* Tabella plenum: **E = 80 costante** (nel disegno trapezoidale è l'altezza del collare,
  `collarHeightMm: 80`).
* L'app conserva solo la prima E (`faceHeightMm`) e scarta la seconda; scarta anche **F = 49**,
  che non è quotata da nessuna parte, e ricava L2 come L − 30 (`capMm: 15`).
* Rischio: chi confronta schema e scheda legge due grandezze diverse con lo stesso nome; la
  E di plenum e la F risultano non documentate nell'app.

### I5 — EDLH: altezza di sezione non pubblicata, sintetizzata in una sezione quadrata — gravità MEDIA

* Scheda EDLH rev.03 (`complete-edlh-12ecbf8b-1.txt`): colonne **L A B C D**, nessuna E.
  1F-20 → A 55, B 48, C 41, D 34; 2F-20 → 95 / 88 / 81 / 74 (coerenti con
  `originalDimensionsMm` registrato in `ecoclima.json`).
* App: `widthMm = 55` (= A, corretto) ma `faceHeightMm = 55` (= la larghezza, non una quota
  pubblicata), e così per tutte e 6 le varianti (65, 95, 115, 135, 165).
* La sezione EDLH risulta quindi quadrata, più bassa dell'omologa EDLS (che è A + 20).
* Nota di data quality: in `originalDimensionsMm` EDLH il campo `"F"` vale 20 / 30, cioè la
  **larghezza feritoia**, non una quota F pubblicata — la lettera F è già usata dalla tabella
  plenum con un altro valore (49).

### I6 — EDLS: le quote frontali originali non sono conservate — gravità MEDIA

* `ecoclima.json`: per tutte e 6 le varianti EDLS `originalDimensionsMm` è `null`; EDLH invece
  ce l'ha. Le lettere A B C D E della scheda EDLS non sono quindi conservate come tali.
* `ecoclima.inventory.json` lo dichiara: `missingFrontGeometryVariantIds` elenca tutte e 6 le
  varianti EDLS (e tutte e 6 EDLH).
* Effetto: l'app non può mostrare le quote B / C / D della scheda, e il ramo "misura alternativa"
  di `matchingAccessorySpecifications` (che usa `originalDimensionsMm.L1/H1`) non è disponibile
  per EDLS (`commercial-bom.ts:458-466`).

### I7 — EDLS30-FA: copertura prezzi incompleta — gravità MEDIA (commerciale)

* `ecoclima-prices.json`: EDLS30-FA ha **12** record invece di 15; mancano 2 feritoie a
  1200 mm e 1500 mm (le altre famiglie EDLS hanno 15 = 3 configurazioni × 5 lunghezze).
* Effetto: per quelle due combinazioni la distinta resta "prezzo ignoto" anche se il terminale
  e i dati tecnici esistono.

### I8 — Codici 30 / 40 (con serranda) non raggiungibili — gravità MEDIA (copertura)

* La scheda pubblica EDLS10/20/30/40-FA/FB e EDLSB10/20/30/40: 10 = ripresa senza deflettori,
  20 = mandata con deflettori, 30 = ripresa con serranda, 40 = mandata con deflettori e serranda.
* `preferredEdlsProfile` (`geometry.ts:62-73`) genera solo `10` (ripresa) e `20` (mandata).
* Il listino contiene i codici 30/40 (15 prezzi ciascuno) ma il configuratore non li propone:
  la serranda tipo C non è ordinabile.

### I9 — 305 m³/h al primo punto di 3F-FB: deroga alla linearità della scheda — gravità BASSA

* 1F-30 = 105 e 2F-30 = 210 al primo punto (Vk = 2): la progressione lineare darebbe **315**,
  la scheda pubblica **305** (`EDLS-42ab2d1f-1.txt:399`).
* L'app conserva 305 senza correggerlo ed è la scelta giusta
  (`catalog-data/README.md:30-32`), ma il punto non è segnalato all'operatore come anomalia.

### I10 — Lo schema in pianta non quota l'altezza P — gravità BASSA

* `PlenumSketch` stampa solo `widthMm × depthMm` (`SectionSketches.tsx:263-272`,
  invocato da `PlenumProperties.tsx:103-107`).
* Per un EDLS a soffitto lo schema dice "1200 × 65 mm" (o 149) ma non i **240 / 300 mm** di P,
  cioè la quota che deve stare nel vespaio: l'unico dato visibile è nel campo numerico
  "Altezza (mm)" (`PlenumProperties.tsx:274-276`). Il controllo di ingombro usa correttamente P.

### I11 — La bocca del trapezio è ricavata dall'altezza di sezione, non dal collo H — gravità MEDIA-ALTA

* `TRAPEZOIDAL_PLENUM_MM.neckMm = 75` corrisponde a **H** del plenum (1F-FB), cioè A + 5.
* `trapezoidalNeckMm(grilleWidthMm)` documenta: "La bocca del plenum ha la larghezza della
  bocchetta a cui si attacca (non la misura di tabella)" (`trapezoidal-plenum.ts:44-50`).
* Ma i due chiamanti passano `terminal.heightMm`
  (`SystemMeshes.tsx:290`, `attached-plenums.ts:963`). Per una bocchetta lineare il terminale
  salvato ha `heightMm = faceHeightMm` = **E di sezione** (80 / 90) e `widthMm` =
  lunghezza commerciale (`apply.ts:74-85`): la larghezza trasversale A (60 / 70) non è
  memorizzata nel terminale.
* Risultato per le due configurazioni trapezoidali:

  | Config | bocca attesa (H scheda) | bocca disegnata | scarto | larghezza diffusore A |
  |---|---|---|---|---|
  | 1F-20 | 65 | 80 | +15 | 60 |
  | 1F-30 | 75 | 90 | +15 | 70 |

* Lo stesso valore entra in `trapezoidalMouthShiftM` (`attached-plenums.ts:949-966`): lo
  spostamento laterale del corpo risulta di 15 mm più piccolo (7,5 mm per lato), perché lo
  scarto (wide − bocca) è 69 mm invece di 84 mm.
* Incoerenza interna evidente: `usesTrapezoidalDrawing` riconosce la variante confrontando
  proprio `spec.widthMm` con 65 / 75 (`trapezoidal-plenum.ts:33-42`), poi la bocca viene presa
  da un'altra grandezza. La correzione naturale è usare `spec.widthMm` (H pubblicato).

---

## 5. Punti da chiarire con Ecoclima (non decidibili internamente)

1. **3F-FB**: H del plenum è 165 o 175? (I1)
2. **EPI-EDL-FA**: esiste un disegno del plenum 20 mm? La parte alta è 149 come per FB? (I3)
3. **EDLH**: altezza di sezione (la E che manca nella scheda EDLH)? (I5)
4. **Plenum EDLSV / EPLS**: quote del plenum 500 e 800, posizione e diametro degli stacchi
   (2 × Ø63 / 3 × Ø63), isolamento; e se `EPLS` è il codice commerciale corretto. (I2)
5. **Significato di F = 49** nella tabella plenum e conferma che E = 80 sia il collare. (I4)
6. **EDLS30-FA**: esistono i codici a 2 feritoie 1200 e 1500? (I7)

Nessuna di queste risposte va inventata: la regola del progetto è conservare il valore originale
e lasciare esplicito ciò che non è pubblicato (`catalog-data/README.md:30-37`, `:69-74`).

---

## 6. Piano di risoluzione

Ordine: prima i difetti che producono uno schema **sbagliato o assente**, poi le lacune di
documentazione, poi la copertura commerciale. Nessun passo corregge a stima un dato del produttore.

### Fase 0 — Presidio (nessuna decisione di dato) · ~0,5 giorno

| # | Azione | File | Criterio di accettazione |
|---|---|---|---|
| 0.1 | Test di coerenza geometrica: per ogni variante lineare, H plenum ≥ A diffusore, con l'elenco esplicito delle eccezioni ammesse | nuovo `src/domain/air-terminals/plenum-fit.test.ts` | il test fallisce su 3F-FB finché l'eccezione non è dichiarata, poi passa con l'eccezione motivata |
| 0.2 | Elenco delle assunzioni in un unico posto (149 applicato a FA, sezione quadrata EDLH) con riferimento al documento mancante | `src/domain/air-terminals/trapezoidal-plenum.ts`, `catalog-data/README.md` | ogni assunzione ha fonte o "non pubblicato" |

### Fase 1 — EDLSV: plenum EPLS (difetto funzionale) · ~1-1,5 giorni

| # | Azione | File | Criterio di accettazione |
|---|---|---|---|
| 1.1 | Normalizzare EPLS 500 e 800 da `complete-edlsv-f8af1f05.html`: quote plenum, 2/3 manicotti Ø63, isolamento, kit continuità assente | `scripts/catalog-import/ecoclima-vmc-normalize.py`, `ecoclima.json` | EDLSV ha 2 specifiche plenum con fonte e hash; nessun valore dedotto |
| 1.2 | Spostare `EPLS` da `kind: "terminal"` ad accessorio/plenum | `ecoclima-prices.json` (generazione) | nessun record `EPLS` con `kind: "terminal"` |
| 1.3 | Consentire l'aggancio plenum a EDLSV con stacchi 2 × Ø63 / 3 × Ø63 | `commercial-bom.ts`, `attached-plenums.ts` | EDLSV 500 e 800 creano plenum con i diametri pubblicati; test dedicato |
| 1.4 | Aggiornare l'inventario perché segnali l'accessorio mancante | `ecoclima-inventory.py`, `ecoclima.inventory.json` | EDLSV non più `verified` con plenum assente |

### Fase 2 — 3F-FB: interferenza collo/faccia (dato OEM dubbio) · ~1 giorno

| # | Azione | File | Criterio di accettazione |
|---|---|---|---|
| 2.1 | Inviare la richiesta di conferma (punto 1 del §5) e conservare la risposta in `catalog-data/sources/ecoclima/` | nuova nota fonte | esiste un documento con la conferma o la non risposta datata |
| 2.2 | Se H = 175: acquisire come **nuova revisione** della scheda, senza sovrascrivere la rev.03 | `ecoclima-acquire.py`, `sources-manifest.json` | rev.03 intatta, nuova revisione con hash |
| 2.3 | Se H = 165 confermato: dichiarare l'eccezione in `plenum-fit.test.ts` e mostrare un avviso sullo schema, senza cambiare la quota | test + UI inspector | l'operatore vede l'avviso; la quota resta quella pubblicata |
| 2.4 | Nel frattempo: avviso non bloccante "collo 5 mm inferiore alla faccia" per 3F-FB | `PlenumProperties.tsx` | avviso presente solo su 3F-FB, nessun blocco della quotazione |

### Fase 3 — Forma del plenum: trapezio FA e sezione EDLH (assunzioni) · ~1-1,5 giorni

| # | Azione | File | Criterio di accettazione |
|---|---|---|---|
| 3.1 | Chiedere il disegno EPI-EDL-FA (punto 2) | nota fonte | richiesta tracciata |
| 3.2 | Distinguere "forma da disegno" da "forma assunta": nuovo campo nel plenum (es. `shapeSource: "drawing" \| "assumed"`) | `src/schemas/project.ts`, `commercial-bom.ts` | FA marcata `assumed`; FB `drawing` |
| 3.3 | Lo schema/3D delle varianti `assumed` mostra il trapezio tratteggiato o con nota "forma non pubblicata" | `SystemMeshes.tsx`, `SectionSketches.tsx` | la distinzione è visibile, non solo nel codice |
| 3.4 | EDLH: portare `faceHeightMm` a `null` (altezza non pubblicata) e usare l'ingombro del plenum per la posa, oppure valorizzarla con fonte | `ecoclima.json` (EDLH) | nessuna altezza EDLH senza fonte; test che lo verifichi |
| 3.5 | Rinominare `"F"` in `originalDimensionsMm` EDLH (oggi contiene la larghezza feritoia) | normalizzatore VMC/diffusori | nessuna collisione di lettera con F = 49 della tabella plenum |
| 3.6 | Bocca del trapezio da `spec.widthMm` (H pubblicato) invece di `terminal.heightMm`: correggere i due chiamanti e `trapezoidalMouthShiftM` | `SystemMeshes.tsx:290`, `attached-plenums.ts:949-966` | per 1F-20 la bocca è 65 e per 1F-30 è 75; test che confronti la bocca con H scheda |

### Fase 4 — Quote e nomenclatura: rendere leggibile la scheda · ~1-2 giorni

| # | Azione | File | Criterio di accettazione |
|---|---|---|---|
| 4.1 | Conservare per EDLS le lettere originali A B C D E (`originalDimensionsMm`, oggi `null`) | normalizzatore diffusori + `ecoclima.json` | nessuna variante EDLS con `originalDimensionsMm` nullo |
| 4.2 | Separare i nomi: `sectionHeightMm` (E sez.), `collarHeightMm` (E plenum = 80), `collarOffsetMm` (F = 49) | schema varianti/plenum | le tre grandezze non condividono più il nome "E"/"F" ambiguo |
| 4.3 | Quotare nello schema in pianta anche l'altezza P (240 / 300) | `SectionSketches.tsx` (`PlenumSketch`) | lo schema mostra L × H in pianta e P come quota verticale |
| 4.4 | Distinguere nello schema "stacchi" (1-2, tabella plenum) da "ponti di fissaggio" (2-3, tabella sezione) | `SectionSketches.tsx`, legenda dossier | nessuna didascalia ambigua |

### Fase 5 — Copertura commerciale · ~1-1,5 giorni

| # | Azione | File | Criterio di accettazione |
|---|---|---|---|
| 5.1 | Verificare i codici EDLS30-FA a 2 feritoie 1200/1500 sul listino; completare o documentare l'assenza | `ecoclima-prices.py`, `ecoclima-prices.json` | copertura 15/15 oppure lacuna dichiarata con fonte |
| 5.2 | Abilitare EDLS30/EDLS40 (serranda tipo C) come opzione, se il committente la vuole | `geometry.ts` (`preferredEdlsProfile`), `TerminalFamilyPicker` | il codice con serranda è selezionabile e finisce in distinta con il prezzo corretto |
| 5.3 | Nota esplicita sull'anomalia 305 m³/h di 3F-FB | scheda tecnica PDF / inspector | l'anomalia è dichiarata, il valore resta 305 |

### Fase 6 — Verifica e chiusura · ~0,5 giorno

* `npx vitest run src/domain/air-terminals src/domain/ducted` (test mirati, come da `AGENTS.md`);
* `npx tsc --noEmit`;
* controllo visivo degli schemi per le 6 varianti EDLS + 2 EDLSV, soffitto e parete;
* aggiornamento di `ecoclima.inventory.json` e di questo documento con gli esiti delle
  richieste al produttore.

**Stima complessiva:** 5-7 giorni, di cui almeno 2 dipendono dalle risposte di Ecoclima.
Le fasi 0, 1 e 4 non dipendono da terzi e possono partire subito.

---

## 7. Sintesi per priorità

| Priorità | Voce | Stato |
|---|---|---|
| P1 | I11 — bocca del trapezio da E invece di H | **risolto** |
| P1 | I2 — EPLS proposto come bocchetta | **risolto** (il plenum EDLSV resta senza quote: non pubblicate) |
| P1 | I1 — 3F-FB collo 165 vs faccia 170 | **reso esplicito**; la quota resta quella di scheda finché Ecoclima non risponde |
| P2 | I3 — trapezio FA assunto | aperto: serve il disegno EPI-EDL-FA |
| P2 | I5 — altezza EDLH sintetizzata | aperto: la scheda EDLH non pubblica l'altezza di sezione |
| P3 | I4 / I6 — quote E e F, lettere perse | aperto |
| P3 | I7 / I8 — copertura prezzi e serranda | aperto (commerciale) |
| P4 | I9 / I10 — 305 m³/h, quota P nello schema | I10 **risolto**; I9 resta documentato |

---

## 8. Cosa non è stato toccato

Nessuna modifica a codice, dati di catalogo, `catalog-data/generated/*`, test o configurazione.
L'unico file scritto è questo documento. Il repository aveva già 39 file modificati non
committati (in prevalenza `viewer3d` e `properties`, più `geometry.ts`, `routes.ts`,
`duct-bodies.ts`): non li ho toccati. L'analisi legge il codice nello stato di lavoro attuale,
quindi eventuali modifiche in corso a `geometry.ts` sono incluse in quanto osservato.
