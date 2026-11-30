# AI per il rilevamento della planimetria: diagnosi, correzioni e modelli candidati

Data: 29 novembre 2026. Ambito: importazione planimetrie di Staiano HVAC (`STAIANO-3D`).
Stato: le correzioni descritte nella sezione 3 sono implementate; le sezioni 4–6 sono la proposta per i modelli successivi.

## 1. Perché l'AI attuale sembrava inutile

Il modello server è Raster2Seq con il checkpoint CubiCasa5K. Non è un modello di muri: propone poligoni di stanze e aperture, che poi vengono allineati ai muri riconosciuti nell'immagine. Sul caso reale dell'utente la catena si rompeva in quattro punti misurabili.

1. **Il modello lavora a 256×256.** `args.image_size` del checkpoint è 256 (`native/PlanRecognizer/recognize.py`). Un foglio A3 con cartiglio arrivava al modello come una miniatura: il corpo dell'appartamento occupava circa 100×110 px su 256. La quantizzazione dei vertici è di circa 8 px nel modello, cioè decine di pixel sul foglio.
2. **L'immagine inviata era il foglio intero.** Il wizard lancia `analyzePlan(parsed)` senza area alla prima apertura (`PlanImportWizard.tsx`): il modello vedeva cartiglio, quote, annotazioni e margini. Il risultato tipico era una "stanza" sopra il cartiglio o il margine bianco, non l'appartamento.
3. **La ricostruzione veniva scartata in blocco.** `reconstructPlan2D` accettava un lato del poligono solo se trovava un muro locale entro il 4% del lato minore. Il riconoscitore locale, sulla stessa tavola, produceva **564 candidati**, in gran parte arredi, retini del riscaldamento a pavimento e testi. La rete di muri non chiudeva, `detectRoomFaces` restituiva 0 stanze e l'intero risultato AI veniva sostituito dall'analisi locale: **0 stanze ricostruite**.
4. **Nessun muro AI era preselezionato.** La confidenza dei muri ricostruiti era limitata a 0,8, mentre l'interfaccia escludeva tutto ciò che stava sotto 0,9. Anche quando l'AI produceva qualcosa, l'utente vedeva solo muri esclusi e doveva selezionarli a mano.

A questo si aggiunge un limite legale nella sezione 5: i pesi Raster2Seq sono **CC BY-NC 4.0**, non MIT.

## 2. Cosa è stato misurato

Caso: `tmp/plan-corpus/user-plan.png` (2200×1556), appartamento con arredi, retini, quote e cartiglio.

| Configurazione                                       |                              Stanze |                   Muri proposti | Note                                    |
| ---------------------------------------------------- | ----------------------------------: | ------------------------------: | --------------------------------------- |
| Prima: foglio intero, vecchia ricostruzione          |                                   0 |       564 locali, tutti esclusi | il ramo AI viene scartato               |
| Modello sul foglio intero                            | 7 poligoni, ma su cartiglio/margini |                               — | inutilizzabile                          |
| Modello su ritaglio manuale dell'appartamento        |        6 poligoni stanze, 1 outdoor |                               — | segmentazione buona, etichette parziali |
| Dopo: ritaglio automatico + ricostruzione topologica |                               **6** | **49 proposte, 44 selezionate** | 13 aperture, ~25–30 s end-to-end        |

Il fixture pubblico `unite-barn` (541×375, tre stanze reali: stanza sinistra, Magazzino, Stalla) prima importava 2 stanze; ora ne importa almeno 3. Il test e2e è stato aggiornato a `>= 3`: il valore esatto dipende da una giunzione che può dividere una stanza in due parti modificabili.

Queste sono misure di funzionamento, non precisione certificata: non esiste ancora un'annotazione completa di tutte le pareti.

## 3. Correzioni implementate

### 3.1 Ritaglio automatico dell'area della pianta

`analyze.ts` calcola `recognitionArea` dai muri locali più lunghi (20% più lungo, bbox + 4%) e invia al modello solo quel ritaglio. Se l'area non è almeno il 15% più piccola del foglio, resta il comportamento precedente. Le coordinate del modello vengono riportate nello spazio dell'analisi prima della fusione. L'effetto sul caso reale è il passaggio da una miniatura 256 px a un ritaglio di circa 1170×1150 px.

Il ritaglio è disattivato quando l'operatore ha già selezionato un'area: in quel caso il ritaglio è la sua selezione.

### 3.2 Ricostruzione "model-first" con supporto dell'inchiostro

`reconstructPlan2D` ora usa i poligoni delle stanze come scheletro topologico:

- i vertici condivisi vengono raggruppati entro 6 px, così le stanze adiacenti condividono i lati;
- lo spessore e la conferma vengono presi dal muro misurato quando è vicino; il lato resta quello del modello per non riaprire il loop (nei test senza pixel l'asse viene anche spostato, per conservare il vecchio comportamento); il supporto dell'inchiostro usa una finestra perpendicolare proporzionale al crop (256 px del modello), non fissa a 4 px;
- i lati esterni restano chiusi per non perdere la stanza; i lati **interni** condivisi vengono eliminati se non hanno un muro misurato con spessore reale (≥ 4 px), così una linea di arredo non taglia una stanza in due;
- il supporto dell'inchiostro considera anche i **riempimenti grigi neutri** dei muri (prima il threshold scuro 140 vedeva solo il contorno nero, non il muro pieno);
- se nessuna stanza chiude, i muri proposti vengono conservati come bozza invece di essere scartati.

`withMeasuredThickness` non sovrascrive più uno spessore già misurato e scarta le letture sotto 4 px (sono linee di disegno, non muri).

### 3.3 Preselezione e significato dei contatori

Quando `analysis.reconstructed` è vero, il wizard preseleziona i muri principali e lascia escluse solo le alternative "Contorni da verificare". La conferma degli assi resta manuale, quindi il muro AI non viene certificato automaticamente: viene mostrato come bozza da verificare. Per il caso reale il riepilogo mostra `49 proposte principali · 0 alternative · 44 segmenti selezionati`: restano escluse le proposte a bassa confidenza, che l'operatore può includere a mano.

Valutato ma non attivato: saltare il modello sui PDF con molte facce vettoriali esatte ridurrebbe la latenza, ma toglierebbe anche la proposta di stanze sui PDF misti. Richiede una misura separata prima di essere introdotto.

## 4. Modelli candidati (ricerca 2023–2026)

Legenda: ✅ verificato su fonte primaria; ⚠️ verificato con ambiguità; 🔶 stima.

| Modello                         | Task                           | Dati                 | Codice / pesi              | Runtime          | Valutazione                                               |
| ------------------------------- | ------------------------------ | -------------------- | -------------------------- | ---------------- | --------------------------------------------------------- |
| **Raster2Seq**                  | poligoni stanze/porte/finestre | S3D, CubiCasa5K, R2G | MIT / **CC BY-NC 4.0**     | PyTorch, 1,45 GB | qualità alta, licenza incompatibile con l'EXE commerciale |
| **RoomFormer**                  | poligoni stanze                | Structured3D         | MIT / nessun peso pubblico | PyTorch          | richiede training da zero                                 |
| **PolyDiffuse**                 | raffinamento poligoni          | Structured3D         | **GPL-3.0** / n.d.         | PyTorch, 4×A5000 | GPL e dati NC: escluso                                    |
| **DeepFloorplan**               | muri/stanze                    | r3d                  | **GPL-3.0**                | TF/PyTorch       | obsoleto e GPL                                            |
| **U-Net 4 classi** (già in app) | muri/porte/finestre            | CubiCasa5K           | MIT / MIT (dati NC ⚠️)     | ONNX, 512²       | veloce, da riaddestrare su dati propri                    |
| **SAM 2.1**                     | maschere di regioni            | SA-1B                | Apache-2.0 / Apache-2.0    | PyTorch, pesante | utile per le stanze, non per muri sottili                 |
| **DeepLSD**                     | segmenti sub-pixel             | Wireframe/ScanNet    | MIT / MIT                  | PyTorch          | pre-vettorizzatore, non capisce la semantica              |
| **Florence-2**                  | etichette, OCR                 | FLD-5B               | MIT / MIT                  | 0,23–0,77B       | utile per nomi stanza e quote, non per coordinate         |
| **Docling layout (heron)**      | area pianta vs cartiglio       | DocLayNet            | Apache-2.0                 | ONNX/PyTorch     | risolve il ritaglio senza AGPL                            |

Dataset: CubiCasa5K è **CC BY-NC-SA 4.0**; Structured3D ha termini non commerciali; **Modified Swiss Dwellings (MSD)** è **CC BY 4.0** (5.372 piante, stanze e aperture) ed è l'unica base grande e commercialmente pulita per un riaddestramento.

## 5. Rischi legali

- I pesi `haopt/Raster2Seq` sono **CC BY-NC 4.0**; la licenza indica esplicitamente che l'inferenza in un prodotto commerciale non è autorizzata. Un fine-tuning del checkpoint Cubicasa5K resta un'opera derivata NC.
- La U-Net `Yytsi/floorplan-to-3d-walls` dichiara licenza MIT, ma è addestrata su CubiCasa5K (NC): il rischio è nella provenienza dei dati, non nel file di licenza.
- Un modello GPL (PolyDiffuse, DeepFloorplan, HEAT, HouseDiffusion) dentro un EXE closed-source non è compatibile.

Percorsi possibili, in ordine:

1. **Chiedere una licenza commerciale** agli autori di Raster2Seq (`htp26@cornell.edu`); la licenza stessa prevede il contatto, senza garanzia.
2. **Addestrare pesi propri** con il codice MIT di Raster2Seq su MSD (CC BY 4.0) + annotazioni proprie, e distribuire solo quei pesi.
3. **Sostituire il modello server** con una U-Net 4 classi riaddestrata su dati propri/MSD a 512–1024 px, che è più semplice da addestrare e da eseguire in ONNX.

Nel frattempo le correzioni della sezione 3 sono indipendenti dal modello: funzionano anche con un checkpoint futuro o con la U-Net.

## 6. Fine-tuning realistico

- **U-Net 4 classi (consigliato per partire):** 50–150 piante annotate, maschere PNG/COCO, augmentation (blur, JPEG, contrasto, rumore, tratteggi). 1–3 h su RTX 3070 Ti. Formato già supportato dal worker (`public/models/floorplan-unet.onnx`).
- **Raster2Seq:** 300–500 piante annotate con poligoni stanza in JSON; pretraining su MSD, fine-tuning con `--start_from_checkpoint` (carica solo `model`, adatta le classi). Su Windows il training va portato su WSL2/Linux: `main_ddp.py` usa NCCL e le estensioni deformable attention sono CUDA-only. Stima: 2–5 giorni su 3070 Ti con batch ridotto, più il tempo di annotazione (20–40 min/pianta).
- **Metriche:** Room F1@IoU 0,5, Corner F1, wall IoU, door/window F1, come nel paper Raster2Seq; in più, sul caso reale, copertura/precisione dei muri annotati e numero di azioni manuali.

## 7. Prossimi passi consigliati

1. Raccogliere 30–50 planimetrie reali (già disponibili in `tmp/plan-corpus` e nella cache privata) e annotare stanze/muri con lo stesso wizard; usare le metriche della sezione 6 come gate.
2. Sostituire il checkpoint NC con pesi propri o con una licenza commerciale prima di una nuova release EXE.
3. Valutare SAM 2.1 + DeepLSD per le planimetrie molto rumorose, ma solo dopo aver misurato la U-Net riaddestrata: aggiungono dipendenze e peso senza garanzia di miglioramento.
4. Docling layout (Apache) per il ritaglio automatico è un'alternativa più robusta dell'euristica sui muri lunghi quando arrivano scansioni con cartigli diversi; l'euristica attuale è già sufficiente per il caso reale.

## 8. Limiti dichiarati

- Le misure del caso reale non sono una certificazione di precisione: non tutte le pareti sono state annotate.
- Il modello può ancora inventare una stanza (per esempio un mobile fuori dall'appartamento) o dividere un ambiente su una linea di arredo; le stanze restano modificabili.
- Il runtime AI è opzionale e locale: senza di esso resta il riconoscitore nel browser.
- Nessun modello è stato addestrato in questa sessione.

## Riferimenti

- Raster2Seq: <https://github.com/Cornell-VAILab/Raster2Seq>, pesi <https://huggingface.co/haopt/Raster2Seq> (licenza CC BY-NC 4.0).
- CubiCasa5K: <https://zenodo.org/records/2613548> (CC BY-NC-SA 4.0).
- MSD: <https://huggingface.co/datasets/philippds/modified-swiss-dwellings-enriched> (CC BY 4.0).
- RoomFormer: <https://github.com/ywyue/RoomFormer>.
- SAM 2: <https://github.com/facebookresearch/sam2> (Apache-2.0).
- DeepLSD: <https://github.com/cvg/DeepLSD> (MIT).
- Florence-2: <https://huggingface.co/microsoft/Florence-2-base> (MIT).
- Docling: <https://github.com/docling-project/docling> (MIT; modelli layout Apache-2.0).
