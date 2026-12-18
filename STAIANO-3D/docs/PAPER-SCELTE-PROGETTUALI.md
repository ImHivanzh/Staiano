---
title: "Staiano HVAC — Scelte progettuali, tecniche e algoritmiche"
subtitle: "Paper tecnico sull'architettura del configuratore HVAC locale di Staiano Point"
date: "18 dicembre 2026"
---

# Staiano HVAC — Scelte progettuali, tecniche e algoritmiche

*Paper tecnico sull'architettura del configuratore HVAC locale di Staiano Point.*
*Versione del 18 dicembre 2026. Fonte: codice del repository `STAIANO-3D/`, `ARCHITECTURE.md`, `PRODUCT.md`, `AGENTS.md` e la documentazione in `docs/`.*

## Sommario

Staiano HVAC è un configuratore web **locale** per progettare impianti di climatizzazione e riscaldamento residenziali: dalla planimetria (disegnata o importata) al dimensionamento di radiatori, split, VRV, ventilconvettori, pompe di calore e impianti canalizzati, fino al dossier PDF, al preventivo (Easyfatt) e a una vista cliente 3D.

Il documento spiega **perché** il sistema è fatto così e **come** funzionano le sue parti: stack, modello dati, geometria, dimensionamento, router dei flessibili (compilato in Rust/WebAssembly), rendering, importazione AI della planimetria, sicurezza e licenze, build e distribuzione. Per ogni scelta si indicano l'alternativa scartata e il compromesso accettato. I numeri citati (righe, test, versioni) sono quelli del repository al momento della stesura.

**Dimensioni del progetto.** Circa 145 000 righe di TypeScript/TSX di produzione in `src/`, 359 file di test unitari (Vitest), 137 test end-to-end (Playwright), 473 commit dal 3 ottobre 2026, schema dati alla versione 18.

---

## 1. Contesto e vincoli

### 1.1 Chi lo usa e perché è fatto così

Gli utenti sono gli operatori di Staiano Point, che progettano impianti HVAC su PC (1920×1080) e iPad. Il prodotto non è un software di calcolo normativo: è un **configuratore preliminare** che produce dimensionamenti su cataloghi ufficiali, controlli di coerenza e un dossier da consegnare al cliente. Da qui discendono i vincoli che guidano quasi tutte le scelte:

| Vincolo | Conseguenza progettuale |
|---|---|
| Uso quotidiano, anche offline o su rete interna | Esecuzione **locale**, progetti nel browser/archivio server, nessun cloud obbligatorio |
| Dati tecnici dei produttori non inventabili | Cataloghi versionati con fonte, hash e pagina; dato mancante = `null`, mai un default |
| Il preventivo deve essere difendibile | Calcoli deterministici, trasparenti (ogni risultato porta il suo `log`) |
| Disegni dei clienti riservati | Nessun invio di planimetrie a servizi AI esterni; AI locale |
| Distribuzione a più postazioni con licenza | EXE Windows, licenza legata alla macchina con token Ed25519 verificabile offline |
| Un solo sviluppatore/operatore, aggiornamenti frequenti | Pipeline di build e pubblicazione automatizzata (`compila.bat`), migrazioni di schema esplicite |

### 1.2 Principi trasversali

1. **Onestà dei dati.** Il sistema preferisce dichiarare un'informazione assente piuttosto che sostituirla: «Percorso non realizzabile: sposta curve o plenum» invece di una mesh inventata; una quota di posa è «scelta di disegno», non «distanza certificata dal produttore».
2. **Funzioni pure nel dominio.** Geometria, termica e selezione sono funzioni indipendenti da React: si testano senza DOM e si spostano nei worker senza modifiche.
3. **Nessun risultato stale.** Geometrie invalide bloccano i risultati tecnici; i risultati incompleti (ricerca interrotta) non sono mai applicabili.
4. **Verifica visiva obbligatoria.** Una modifica a UI, 3D, render o plenum si chiude solo dopo uno screenshot guardato e, per i plenum, dopo l'estrazione di quote e waypoint prima/dopo (regola in `AGENTS.md`). I test verdi non bastano.
5. **Compatibilità all'indietro.** Ogni progetto salvato continua ad aprirsi (migrazioni 0→18) e ogni istanza porta la **revisione del catalogo** con cui è stata creata.

---

## 2. Stack tecnologico e motivazioni

| Livello | Scelta | Perché |
|---|---|---|
| Framework | **Next.js 16** (App Router) + **React 19** | Un solo codebase per UI e API server (auth, licenza, import DWG/scanner, condivisione); build `standalone` impacchettabile nell'EXE |
| Linguaggio | **TypeScript strict** | Il dominio è denso di unità di misura e strutture annidate: i tipi prevengono errori silenziosi |
| Validazione | **Zod 4** a ogni confine | File `.hvacproj`, risposte API, cataloghi: nulla entra nel dominio senza schema |
| Stato | **Zustand** | Stato globale semplice con comandi/undo espliciti, senza la cerimonia di Redux |
| Editor 2D | **SVG** | Metrico, selezionabile, stampabile; sufficiente per centinaia di elementi e più facile da rendere accessibile di un canvas |
| Vista 3D | **Three.js + React Three Fiber + drei** | Ecosistema maturo; `three-mesh-bvh` per query spaziali veloci |
| Render fotorealistico | **three-gpu-pathtracer** + **OIDN (WebGPU)** | Path tracing nel browser, denoise neurale (vedi §9) |
| PDF | **pdf-lib** (generazione), **pdfjs-dist** (lettura/raster) | Entrambi permissivi (MIT/Apache-2.0), eseguibili in locale |
| CAD | **dxf-parser** (DXF), **ACadSharp** MIT in processo .NET isolato (DWG) | Evitare LibreDWG (GPL) e ODA commerciale |
| AI planimetria | **onnxruntime-web** nel browser + **Raster2Seq** opzionale sul server | Nessun dato esce dalla macchina |
| Calcolo intensivo | **Rust → WebAssembly** (`rust/`) | Router dei flessibili: da secondi a decine di ms, parità col TypeScript (§7) |
| Test | **Vitest** (unit, fixture reali), **Playwright** (e2e) | Due livelli: formule/invarianti e flussi utente |
| Passkey | **@simplewebauthn** | Accesso amministrativo senza password condivisa |

**Perché non un'app desktop nativa (Electron/Tauri)?** Il codice gira come web app per poter essere usata anche via HTTPS interno su più dispositivi (iPad); l'EXE è un *involucro del server Next* (§12), non un client diverso. Una sola superficie da mantenere.

**Perché non un database server?** I progetti vivono in **IndexedDB** per utente (privacy e offline); il server ha solo l'archivio dei progetti *condivisi*, su file con scrittura atomica. Nessun DBMS da installare dal cliente.

---

## 3. Architettura a strati

```
┌────────────────────────────────────────────────────────────┐
│ UI: configurator/ (Editor2D SVG, viewer3d R3F, pannelli)   │
├────────────────────────────────────────────────────────────┤
│ Stato: stores/ (Zustand: progetto, past[50]/future, dirty) │
├────────────────────────────────────────────────────────────┤
│ Servizi: services/ import · pdf · export · project · render │
├───────────────┬────────────────────────┬───────────────────┤
│ Dominio puro  │ Worker (browser)       │ Server (Node)     │
│ domain/*      │ project/plan/router    │ auth, licenza,    │
│ geometry,     │ + Rust/WASM            │ DWG, scanner,     │
│ ducted,       │                        │ condivisione      │
│ radiators…    │                        │                   │
├───────────────┴────────────────────────┴───────────────────┤
│ Schema Zod (schemas/project.ts, v18) · cataloghi versionati │
└────────────────────────────────────────────────────────────┘
```

Regola di dipendenza: il dominio **non importa** né React né il DOM (importa `three` solo dove serve geometria 3D pura). Servizi e UI dipendono dal dominio, mai il contrario. Questo permette di eseguire gli stessi moduli in tre contesti: thread principale, Web Worker e Node (test, server).

### 3.1 Cartelle principali

- `src/domain/` — la logica. Sottodomini: `geometry` (muri, stanze, soffitti, cartongesso, pilastri, griglia di routing), `ducted` (canalizzati, plenum, flessibili, collisioni), `radiators`, `air-conditioning` (split/VRV), `fan-coils`, `hydronic`, `floor-heating`, `thermal`, `air-terminals`, `catalogs`, `quote`, `proposal`, `contotermico`, `seasonal`, `license`.
- `src/schemas/project.ts` — unica fonte di verità del modello dati (oltre 1 500 righe), con `CURRENT_SCHEMA_VERSION = 18`.
- `src/services/` — import (DXF, PDF, raster, DWG, scanner), PDF, export (Excel/Easyfatt, SketchUp), repository IndexedDB e condiviso, render 3D.
- `src/server/` — autenticazione, licenza, condivisione progetti, archivio EXE, manutenzione host.
- `src/workers/` — `project.worker` (apertura e controlli), `plan.worker` (AI planimetria), `router.worker` + `router-pool` (router Rust).
- `rust/` — crate `staiano-geometry` compilato in WASM (`public/wasm/`, versionato in Git).
- `catalog-data/` — cataloghi generati, fonti e manifest con SHA-256.
- `native/` — ponti nativi: DWG (.NET), scanner Pantum (Python), SketchUp, riconoscitore planimetrie.

---

## 4. Modello dati e persistenza

### 4.1 Il progetto come documento

Un progetto è un singolo documento JSON validato da Zod: piani (`floors`), muri, stanze, apparecchi (radiatori, terminali aria, sistemi HVAC, ventilconvettori, pompe di calore), plenum, canali (`ducts`), pilastri/travi, fasce di controsoffitto, scenari, commenti, impostazioni. Le entità hanno **identità stabili** (id) e riferimenti incrociati, controllati in validazione.

**Scelta: documento unico invece di tabelle relazionali.** Il progetto è l'unità di salvataggio, export (`.hvacproj`), undo e condivisione. Il costo è la ricomputazione (§4.3); il beneficio è atomicità e portabilità.

### 4.2 Formato `.hvacproj` e migrazioni

- JSON UTF-8 con `schemaVersion`, limite di dimensione (`MAX_PROJECT_BYTES`) e riferimenti coerenti.
- **Migrazioni esplicite** dalla 0 alla 18 (`migrateProject`): mai conversioni silenziose; una versione *futura* viene rifiutata invece di essere letta male.
- I campi storici assenti mantengono il default **della loro revisione** (es. coefficiente termico 35 W/m³ per i vecchi progetti, 37 per i nuovi): riaprire un progetto non deve cambiarne i numeri.
- Le grandezze derivate (aree, volumi, carichi) **non sono fidate dal file**: si ricalcolano in lettura.

### 4.3 La pipeline di ricomputazione

All'apertura e a ogni comando il progetto attraversa una catena deterministica (`format.ts`, `refreshProject`):

```
recomputeProject  →  refreshDuctedBindings  →  refreshSplitBindings
                  →  refreshVrvBindings     →  healProposedPlenums
```

`recomputeProject` (`domain/project.ts`) fa il lavoro geometrico: salda i muri (`weldWalls`), li taglia a ogni incrocio e giunzione a T, rileva le facce planari, riconcilia le stanze con quelle precedenti, ricalcola superfici/volumi/carichi.

**Ottimizzazione chiave:** per evitare il costo O(W²) dei tagli muro-muro si applica una **potatura per bounding box** (con tolleranza 1e-5, la stessa di `onSegment`), e un flag `alreadySplit` consente a `detectRoomFaces` di non rifare lo split quando i muri sono già tagliati.

### 4.4 Archivio locale e concorrenza

- `ProjectRepository` separa dominio e IndexedDB. Una transazione scrive **record, revisione e intestazione leggera** insieme: l'elenco progetti non può mostrare un header superato da scritture concorrenti.
- Scritture serializzate, autosave dopo comando completato, stato di errore visibile, snapshot precedente per recupero.
- Se un'altra scheda modifica lo stesso progetto, il salvataggio concorrente **viene bloccato** e l'utente sceglie (copia delle modifiche locali o caricamento dell'archivio). **Nessuna fusione automatica**: un merge sbagliato di geometria è peggiore di una scelta esplicita.
- Il logout salva prima le modifiche pendenti (`flushSave` in ciclo) e non procede se il salvataggio fallisce.

### 4.5 Progetti condivisi

`server/project-sharing.ts` implementa un archivio lato server con:

- proprietario + membri, accesso verificato a ogni chiamata (`requireAccess` risponde 404, non 403, per non rivelare l'esistenza);
- **lease esclusivo** con token e scadenza (`LEASE_MS = 90 s`): una sola scheda scrive alla volta;
- **revisione** monotona per rilevare scritture su base obsoleta, versione precedente conservata e **registro di audit** (chi, quando, quale azione, quale revisione);
- sostituzione atomica dei file (`rename` su temporaneo).

### 4.6 Undo/redo

Lo store mantiene `past` (ultimi 50 stati) e `future`. Undo è **a livello di progetto**; selezione e vista stanno fuori dalla cronologia. Un drag è mostrato localmente e **confermato una sola volta al rilascio**: niente autosave né ricalcolo globale a ogni pixel. Le correzioni automatiche (riparazione flessibili, percorsi calcolati in worker) cambiano il dato **senza passare dall'undo**, perché non sono azioni dell'utente.

---

## 5. Geometria: muri, stanze, soffitti

### 5.1 Unità e convenzioni

Coordinate in **metri**, cataloghi in **mm**, potenze in **W**, portate in **m³/h**. Un muro è un **asse con spessore**; il poligono della stanza è il **contorno interno**, non l'asse. Il comando «rettangolo» accetta dimensioni **nette** e genera gli assi esterni coerenti (misura utile = quella che il cliente vede).

### 5.2 Rilevamento delle stanze: grafo planare e half-edge

Algoritmo (`geometry/rooms.ts`, `detectRoomFaces`):

1. **Nodi canonici.** Ogni estremo riceve un nome tramite un registro (`nodeKeys`): arrotondare soltanto separerebbe due punti a un milionesimo di micron a cavallo di un confine e aprirebbe la stanza.
2. **Split.** I muri vengono spezzati a ogni incrocio e a ogni giunzione a T collineare.
3. **Half-edge.** Si costruisce il grafo planare con semispigoli ordinati per angolo attorno a ogni nodo; le **facce** si ottengono percorrendo i cicli.
4. **Offset.** Ogni faccia viene intersecata con le rette dei muri traslate di **mezzo spessore** verso l'interno: il risultato è il poligono utile.
5. **Riconciliazione** (`reconcileRooms`): nome, altezza e metadati delle stanze sopravvivono a spostamento, divisione e unione usando l'identità dei muri e la contenenza geometrica.

Se un edit apre una stanza, lo schema conserva il contorno precedente con `geometryStatus = "unresolved"` e **non cancella gli apparecchi**; dimensionamento e totali richiedono geometria chiusa.

### 5.3 Spessori e giunzioni

`wall-thickness.ts` gestisce il cambio di spessore **preservando le quote interne**: la faccia interna resta ferma e i muri perimetrali crescono verso l'esterno; i muri condivisi allontanano gli ambienti quanto serve a conservarne le misure nette. Per ogni giunzione (`jointPoint`) si calcola il punto che meglio approssima le rette dei muri incidenti; un muro che non delimita stanze (balcone) si adatta al nodo senza spostare la faccia interna di un ambiente. Il passo del Numpad ±: 5 cm.

### 5.4 Muri curvi

I muri curvi si rappresentano come **catena di corde** con identificativo di curva comune (selezione unitaria). È un'approssimazione dichiarata, non un arco analitico: mantiene compatibilità con 2D, 3D, PDF e SketchUp senza introdurre un secondo tipo di primitiva in tutta la pipeline.

### 5.5 Soffitti, falde, fasce e volume

Il fabbisogno dipende dal **volume netto reale** (`geometry/ceilings.ts`):

- `roofPlanes` divide la stanza lungo il colmo in poligoni su un unico piano di falda;
- `calculateConventionalRoomThermal` **integra** ogni faccia planare, sottrae le fasce ribassate misurate e le impronte dei pilastri **senza sottrarre due volte** le sovrapposizioni;
- `minimumCeilingHeightM` calcola la quota finita minima sull'intero ingombro convesso, anche sopra fasce interne: serve a posare apparecchi senza intersecare un ribassamento che passa in mezzo al corpo senza toccarne centro o angoli.

### 5.6 Cartongesso, intercapedini, pilastri e travi

- Il cartongesso è per muro e per lato stanza con **scostamento in cm**: `+30` crea un nuovo fronte, `-30` dichiara intercapedine dietro il fronte esistente. `drywallGeometry` unisce gli angoli **a sguscio (mitred)** invece di lasciare chiusure o aperture verso l'esterno.
- La pianta del controsoffitto è la stanza **meno** le intercapedini (`roomNetPolygon`): il vuoto tecnico resta continuo.
- I «finti pilastri» e le «false travi» sono corpi cavi a pannelli da **12,5 mm**; lo spessore minimo è controllato (`casingTooThin`, sezione > 25 mm per la trave).

### 5.7 Aperture

Le aperture sono vincolate alla verticale (quote di soglia/architrave) e **non** attraversate dal cartongesso. Per le proposte automatiche (da varco visibile in planimetria) la proposta mantiene l'etichetta «da verificare».

---

## 6. Dimensionamento termico e impiantistico

### 6.1 Il carico: un solo contratto

Un solo produttore di carico, `calculateRoomThermal`:

```
volumeM3     = area netta × altezza netta (falde, fasce, controsoffitti)
designLoadW  = volumeM3 × coefficientWm3          // default 37 W/m³, per progetto
```

`designLoadW` è l'**unico contratto verso valle**: radiatori, fan coil, split, VRV, canalizzato, pompe di calore e dossier leggono solo quel campo, nessuno lo ricalcola. È una scelta deliberata di semplicità e coerenza: cambiando il coefficiente (menu File → Impostazioni) tutto il progetto si riallinea.

**Perché non UNI EN 12831?** `docs/NORMATIVE-TERMICHE.md` valuta le norme una per una: la sola che «paga» sarebbe la UNI EN 12831-1 (carico di progetto da U, ponti termici e dati climatici), mentre ISO 10211 (FEM) è fuori scala e UNI/TS 11300 non serve a un configuratore. Oggi il prodotto è un pre-dimensionatore convenzionale; il percorso di evoluzione è documentato (struttura `H_T = ΣUA + ΣΨl + b·UA`, dataset UNI 10349 per comune) ma **non attivato**: introdurre dati fisici mancanti (nessun U, nessun confine d'involucro nel modello) richiederebbe un cambio di prodotto, non una patch.

### 6.2 Radiatori: ricerca completa con ordinamento lessicografico

`radiators/size.ts` risolve: dato il fabbisogno, il ΔT e i vincoli (marca, famiglia, ingombri massimi, numero di radiatori 1–10, minimi/massimi elementi), trovare le combinazioni **commerciali** (numeri di elementi realmente venduti) che coprono il fabbisogno.

1. **Resa a ΔT.** `elementOutputAtDeltaT`: se il catalogo fornisce `K_m` ed esponente `n`, resa = `K_m · ΔT^n`; altrimenti si scala la resa nominale `Q0 · (ΔT/ΔT0)^n` (modello EN 442). Il ΔT di progetto è la sovratemperatura acqua/ambiente: l'esempio nominale 75/65/20 °C vale **50 K**.
2. **Ricerca esatta.** Per i casi con decimali nominali si usa un **reticolo** (programmazione dinamica sulle somme di elementi: `totals: Map<somma, distribuzione>`, per ogni unità si estende con ogni conteggio commerciale e si tiene la distribuzione più **equilibrata**); per le altre formule, **branch-and-bound** illimitato in un worker con avanzamento e annullamento.
3. **Criterio d'ordinamento** (`compareUnits`): minima potenza (= minimo eccesso), poi minima larghezza, poi minimo volume, poi minimo squilibrio tra le potenze.
4. **Nessuna soluzione provvisoria presentata come definitiva.** `searchComplete` distingue la ricerca conclusa da quella in corso; un risultato interrotto non è applicabile.

La scelta di **non** usare un budget di ricerca (ADR 011) è netta: un tempo massimo trasformerebbe un ottimo in un «abbastanza buono» senza che l'operatore lo sappia. Il costo è un worker con progresso, non un risultato approssimato.

Il corpo 3D dei radiatori Ardesia usa il profilo reale estratto dagli OBJ Cordivari ripetuto al passo pubblicato di 46 mm: cambia solo la lunghezza dei tubi; le testate restano originali.

### 6.3 Split e VRV

- **Split.** `sizeSplitSystems` usa le **combinazioni approvate** e le capacità simultanee pubblicate per ogni unità interna; **non** deduce la compatibilità dalla somma nominale. Le anomalie di fonte sono messe in quarantena. Il sistema supporta mono e multisplit come cataloghi distinti dal canalizzato.
- **VRV.** `sizeVrvSystems` sceglie una classe interna pubblicata per stanza e un'unità esterna il cui **rapporto di connessione documentato (50–130 %)** copra la somma delle capacità nominali; non inventa capacità simultanee per combinazioni a carico parziale.
- **Refresh sicuro** (`refresh.ts`, `vrv-refresh.ts`, «OPT-RT-4»): per un sistema confermato/manuale/bloccato si verifica **direttamente** se la combinazione scelta è ancora ammissibile (verdetto esatto `true/false`); solo se i carichi cambiano troppo (`null`) si ricade nel sizing completo. Così non si rilancia la ricerca sul catalogo a ogni modifica e **non si sostituisce mai silenziosamente** un modello scelto dall'operatore.
- **Quota iniziale split:** sommità a 0,10 m sotto la superficie più bassa, dichiarata come scelta di disegno, non distanza certificata.

### 6.4 Pavimento radiante

`thermal/radiant-floor.ts` implementa un pre-dimensionamento tipo EN 1264: `q = 8,92 · (Ts − Ti)^1,1` [W/m²], con `Ts = Tm − q·R` (R = resistenza tubo-superficie). L'equazione implicita in `q` si risolve per **bisezione** (`availableHeatFluxWm2`); da q si ricava il passo dei tubi. Dichiarato come semplificato.

### 6.5 Impianto idronico e pompe di calore

La pompa di calore si collega a radiatori, fan coil o unità canalizzate ad acqua; il preferenziamento di gamma (es. Chaffoteaux LITE prima di ARIANEXT PLUS) è una regola commerciale esplicita (`heatPumpPreference`). La validazione idronica dichiara che **non certifica** il dimensionamento idraulico. Il modello a tre tecnologie (split / VRF / aria-acqua) alimenta la stima **Conto Termico 3.0** (`contotermico/estimate.ts`: DM 7/8/2025, Titolo III.A) e le stime stagionali (`seasonal/`): solo i generatori ammissibili entrano nei totali; è una pre-qualificazione, non una pratica GSE.

### 6.6 Canalizzato: portate, stacchi, plenum

- **Portata.** La portata di una bocchetta è `requiredAirflowM3h`; la portata massima dichiarata della macchina è ripartita tra gli ambienti raggiunti dalle bocchette collegate. Il limite di **37 dB(A)** vale per la sola **mandata**.
- **Stacchi del plenum.** `sizeCircularBranch` applica la continuità: `D_min = 1000·√(4Q / (3600·π·v_max))`, e sceglie il **primo diametro commerciale ≥ D_min** dalla serie Lindab SR (63 … 2000 mm), con velocità risultante. Non calcola perdite di carico di rete (dichiarato).
- **Raggruppamento** per terminale o per punto (`grouping`), velocità massima 0,5–10 m/s, verifica che ogni ramo sia «auditabile» contro il punto di funzionamento storico selezionato.
- **Plenum di mandata e di ripresa** sono corpi separati e indipendenti; il corpo non può superare l'ingombro dell'attaccante oltre quote di catalogo o valore scelto dall'operatore (regola con test dedicato). Le figure sono **schemi dimensionali da verificare prima della fabbricazione**.
- **Collegamento macchina → bocchette.** Si fa con lo strumento «Collega» in qualunque ordine; la configurazione del canalizzato si sblocca solo dopo il collegamento.

---

## 7. Il router dei flessibili (algoritmo principale)

È la parte più sofisticata del progetto: calcolare, per tutti i tubi corrugati di un piano, un percorso 3D che (a) parte dallo stacco del plenum macchina e arriva a quello del plenum bocchetta, (b) rispetta il **raggio minimo di curvatura** del tubo, (c) non attraversa muri, travi, controsoffitti e altri tubi, (d) buca il minor numero di muri.

### 7.1 Geometria del tubo: rettilinei e archi tangenti

`flexible-curve.ts` costruisce, per una spezzata di waypoint, una curva fatta di **tratti retti e raccordi circolari tangenti**, non spline. Raggio preferito = **2 diametri**, minimo = **1 diametro** (o il minimo pubblicato dal produttore del tubo). Se una curva non entra, il risultato è `null` → «Percorso non realizzabile». Le curve risultanti vengono messe in cache per chiave `(diametro, prodotto, punti)` (fino a 20 000 voci, poi svuotata: marcato `shortcut:` nel codice).

**Perché archi e non spline?** Un arco circolare ha raggio costante verificabile; una spline libera può violare localmente il raggio minimo. Il vincolo fisico è semplice da testare e da spiegare all'operatore.

Un secondo controllo, `selfSegmentsOverlap`, verifica l'auto-intersezione del tubo con **AABB per tratto** + distanza segmento-segmento, ignorando le porzioni adiacenti della stessa curva (entro 2 diametri).

### 7.2 Griglia di calpestio e A\* a strati

`geometry/grid-router.ts` costruisce una **griglia di celle da 15 cm** (`planGrid`) dei poligoni calpestabili, in cache per insieme di poligoni (`WeakMap`): la ricerca scende da secondi (grafo di visibilità su piante grandi) a **pochi millisecondi**. La ricerca è un A\* con:

- fino a **4 tentativi di riparazione** (`MAX_REPAIRS`): ogni giro vieta le tratte incriminate, così non rientra nello stesso varco esistente solo fra i centri delle caselle;
- ricerca di una casella libera per i collari entro **3 m**;
- uno svuotamento di banda (`SWEEP_LIMIT`) attorno alle tratte non valide;
- una versione «a strati» con quota (`searchLayered`, `simplify3d`) per tenere conto del **vuoto tecnico** tra controsoffitto e solaio.

### 7.3 Congestione negoziata (PathFinder)

`rust/src/negotiate.rs` implementa un router **a congestione negoziata (PathFinder)** per tutti i tubi di un piano contemporaneamente:

1. Tutti i tubi vengono instradati **ignorando** gli altri; possono sovrapporsi.
2. Ogni cella ha un costo `(1 + history) · (1 + pressure · occupancy)`: `occupancy` è il traffico attuale, `history` cresce a ogni iterazione in cui la cella è contesa.
3. Si ripete: le zone contese costano sempre di più finché ogni tubo trova un percorso proprio, o il tentativo si arrende.

Dettagli del router:

- **Stato = cella + direzione** (8 direzioni, passo `STRIDE = 3` celle per mossa, che distanzia le curve di 45° quanto serve al raggio di piega): il tubo **non inverte mai** la marcia.
- **Strato di fattibilità:** prima della ricerca, un riempimento bidirezionale a 26 vicini (senza traffico, curve o budget) verifica che esista *almeno una* catena di celle libere tra raccordo d'uscita e zona d'arrivo; se `false`, **nessuna variante può riuscire** e si risparmiano i secondi di una ricerca che esaurisce i nodi.
- **Varianti ordinate** dalla più semplice all'ultima risorsa: raccordi più lunghi, discesa verticale, curve di 90° sul raccordo, griglie spostate (`OFFSETS`). Le varianti di un tubo sono indipendenti → calcolabili su più worker (`router-pool`).
- **Validazione sulla curva vera**, campionata ogni 2,5 cm (lo stesso passo del controllo collisioni) con margine di **3 mm**, perché i controlli misurano fra campioni e il router solo sui campioni. Se la curva tocca un ostacolo (spigolo di foro o trave) il router **sposta i vertici di pochi cm** finché smette di toccare.
- **Conflitti pesati:** tubo–tubo 1, tubo–fisso 2, tubo–ostacolo 4.
- Primitive spaziali: distanza punto–box orientato, punto–segmento, punto–triangolo (proiezione sul piano, altrimenti lati) e quota del triangolo sopra (x, y).

### 7.4 Perché Rust/WebAssembly

Il router in TypeScript era il collo di bottiglia (~1 s per tubo). Il porting in Rust (`staiano-geometry`, `crate-type = cdylib`, `opt-level = 3`, LTO, `panic = abort`) è stato pensato per essere **un porting fedele, non una riscrittura**: stesse formule, stesso ordine di operazioni, scambio con JS tramite **un buffer di f64 condiviso**, senza `wasm-bindgen` (niente runtime di binding, modulo minuscolo). Il `.wasm` è **versionato in Git**: compilare l'EXE non richiede Rust. Test di **parità** (`rust/parity*.ts`, `bench*.ts`) confrontano TS e Rust. La griglia e le quote del vuoto (`spanAt`) restano in TypeScript e arrivano già calcolate; una funzione `low_cost` è importata dall'host (`extern "env"`).

L'esecuzione avviene in Web Worker (`project.worker`): l'editor resta fluido, con avanzamento a fasi («muri», «macchine», «tubi», «bocchette») e annullamento.

### 7.5 «Congelare» i percorsi

Il percorso automatico costa ~1 s a tubo. Una volta calcolato è **un dato**: `freezeComputedRoutes` lo salva come manuale `calculated`, con `waypoints` uguali al percorso esatto (raccordi di collare compresi). Una collisione non impedisce di memorizzarlo: è un'**informazione della validazione**, non un motivo per rifare il calcolo a ogni revisione. Il `routeStamp` (impronta di muri, stanze, pilastri, plenum, terminali, sistemi, canali, più `ROUTER_VERSION`) permette all'apertura di **saltare** il ricalcolo se nulla è cambiato; alzando la versione del router, i file già controllati si rifanno.

### 7.6 Riparazione e minimo numero di fori

- `heal-routes.ts` scarta i cappi lasciati da pose precedenti usando una **firma della «S»**: conta le inversioni di direzione in pianta (coseno tra tratti consecutivi < −0,3). Se il percorso manuale collide e quello automatico è migliore, viene sostituito alla riapertura.
- `fewest-holes.ts` trova la **catena di stanze** dalla partenza all'arrivo che attraversa meno muri (ricerca su grafo di adiacenza: due stanze confinano se hanno lati paralleli affacciati entro un muro; a parità di fori vince la più corta). Il percorso vincolato alla catena si prova solo se quello libero fora più del necessario, e vince solo se fora davvero meno. `wallCrossings` conta le volte che la spezzata passa l'asse di un muro.

### 7.7 Collisioni

`ducted/collisions.ts` (≈800 righe) calcola collisioni tubo–corpo, tubo–tubo, tubo–controsoffitto e **ovalizzazioni** (punti in cui il flessibile si schiaccia contro un ostacolo, con vettore normale): le stesse superfici finite del 3D (controsoffitti, fronti delle fasce, falde) alimentano il controllo. Le giunzioni fra fasce adiacenti lasciano **continuo** il vuoto tecnico; quote inferiori diverse conservano il gradino reale. Ogni risultato è cachato per `(progetto, piano)` con `WeakMap`, perché piano 2D, viewer e validatori lo chiedono tutti.

---

## 8. Importazione delle planimetrie

Quattro ingressi, un unico wizard e **sempre** un'ancoraggio alla scala reale confermato dall'operatore.

| Formato | Tecnica | Note |
|---|---|---|
| **DXF** | `dxf-parser` in Web Worker; unità `$INSUNITS`; layer scelti dall'operatore | LINE, (LW)POLYLINE, ARC/CIRCLE, INSERT annidati con matrici; testi/quote solo riferimento; nessun XREF |
| **PDF vettoriale** | PDF.js locale; tracciati con colore, spessore trasformato, tratteggio | Si **accoppiano le facce parallele** dei muri (`analyzeVectorPlan`); pulizia prima del limite di complessità |
| **PDF raster / PNG / JPEG / WebP** | Sfondo calibrato a due punti + riconoscimento locale di tratti | `recognizeRaster`: tratti pieni, facce parallele, contorni sottili, segmenti obliqui |
| **DWG** | ACadSharp (MIT) in processo .NET **isolato** → DXF | 512 MB di memoria, job 30 s, I/O 32 MB, nessuna shell |

### 8.1 Riconoscimento locale (euristico)

Pipeline raster (`raster-lines.ts`, ≈860 righe): binarizzazione, estrazione di tratti, **accoppiamento di facce parallele** per ottenere muri con spessore, conferma dello spessore misurato in pixel (letture < 4 px scartate: sono linee di disegno), tolleranza sugli obliqui. Limite dichiarato nel codice: *solo muri dritti*; i curvi richiedono un segmentatore dedicato.

### 8.2 Riconoscimento AI

Modello ibrido, interamente **locale**:

- **Nel browser** (`plan.worker.ts`, `onnxruntime-web`, modello `plan-walls.onnx`): segmentazione semantica dei muri con **tiling** (al massimo quattro ritagli sovrapposti da 1280 px, uno solo se il lato ≤ 1400), **rotazione dei tensori** nelle quattro orientazioni senza ricampionare le linee fini, normalizzazione ImageNet che non trasforma la carta piatta in inchiostro nero, **riparazione di celle isolate di sfondo** (preservando le porte), e **soppressione delle annotazioni** (inchiostro compatto isolato = testo/simboli, non muri).
- **Sul server**: **Raster2Seq** (checkpoint CubiCasa5K) propone poligoni di stanze e aperture, che vengono **allineati ai muri misurati** nell'immagine originale. Si installa da solo (`setup-plan-recognizer.ps1`, Python 3.12), in `.cache/floorplan-ai`, con impronta (URL, hash, versioni pip) per rilevare cambi; un errore non riparte da solo.

L'audit `docs/AI-PLANIMETRIA-2026.md` documenta la diagnosi di quattro difetti misurati (modello a 256×256 che vedeva il foglio intero come miniatura; cartiglio e quote come «stanze»; scarto in blocco della ricostruzione; muri preselezionati con soglia irraggiungibile) e le correzioni: **ritaglio automatico** dell'area della pianta dai muri locali più lunghi (da una miniatura a ~1170×1150 px), **ricostruzione «model-first»** in cui i poligoni delle stanze fanno da scheletro topologico (vertici condivisi entro 6 px; lati interni eliminati se privi di un muro misurato ≥ 4 px), supporto dell'inchiostro anche sui **riempimenti grigi** dei muri, **preselezione** dei muri principali.

**Scelta di licenza.** Raster2Seq ha pesi **CC BY-NC**: incompatibili con un EXE commerciale. L'audit lo dichiara apertamente e propone modelli candidati (RoomFormer, ecc.). È un esempio dell'onestà di progetto: la limitazione è scritta, non nascosta.

Il risultato è sempre una **bozza da verificare**: le aperture ricavate da varchi mantengono l'etichetta «proposta». Nessun modello garantisce tutte le geometrie.

### 8.3 Scanner

`native/pantum/scansione.py` chiama direttamente il driver Pantum Windows (verificandone l'hash prima del caricamento): una pagina A4 grigia a 150/300 DPI, PDF temporaneo eliminato, scansioni concorrenti bloccate, API con sessione e stessa origine, nessuna email. Il PDF entra nello stesso wizard dei file importati.

---

## 9. Rendering e vista 3D

### 9.1 Un solo modello per 2D, 3D, PDF e cliente

Il progetto alimenta editor 2D e viewer 3D; il PDF usa **la stessa geometria** del viewer (terreno, fondazioni, illuminazione naturale, finiture), così immagini e numeri non divergono.

### 9.2 Viewer interattivo

`configurator/viewer3d/` (React Three Fiber): architettura, controsoffitti, apparecchi, canali, flussi di comfort, sezioni, isolamento, orbit, focus, schermo intero. Le finiture PBR sono **illustrative** (dichiarato). Le etichette HTML sono nel root React per evitare il crash di drei `Html` noto.

### 9.3 Render fotorealistico

- **Supersampling per accumulo** (`render3d/accumulate.ts`): più fotogrammi con **jitter subpixel** da sequenza di **Halton** (basi 2 e 3, coprime: la griglia non si ripete); modulo puro, testabile senza WebGL.
- **Path tracing** con `three-gpu-pathtracer` e **denoise OIDN via WebGPU** (`photo-oidn.ts`): rete OIDN RT HDR con guide **albedo e normale** (`photo-guides.ts`) per non appiattire le texture; pesi incorporati (Apache-2.0). Se WebGPU manca si ripiega sul **denoise bilaterale** senza errori.
- **Panorami** JPEG 1600×900 per il dossier, generati localmente, con annullamento e pulizia dei contesti GPU. Il **dossier non si esporta senza render reali**: se il render manca l'esportazione si interrompe con un messaggio esplicito.
- **AR/VR:** rotte `ar` e `vr`, con QR per aprire la casa in realtà aumentata sul telefono; token con estensione/revoca.

### 9.4 Vista cliente

Finestra separata sullo stesso computer/browser (sincronizzata fra finestre tramite canale del browser), senza controlli, con camera che segue l'operatore; non salva né modifica il progetto. Pensata per la TV di negozio.

---

## 10. Documenti e integrazioni commerciali

### 10.1 Dossier PDF

Generato con `pdf-lib` nel browser: logo originale a sinistra, QR a destra, misure centrate, righe con campiture leggere, plenum identificato con codice/marca/modello della macchina. Il dossier può essere **filtrato per scenario** (precedenza: scelta esplicita > scenario finale > attivo > progetto completo) e i render usano lo stesso scenario risolto.

**QR con busta cifrata.** Il QR apre la guida pubblica con un riepilogo del progetto; ogni riepilogo usa **AES-256-GCM** con chiave e nonce casuali, la chiave AES è protetta da **RSA-OAEP**, la chiave privata è un segreto del Worker. Il QR contiene solo la busta cifrata: niente disegni né file di progetto, e un link assente o non valido lascia comunque accessibile la guida generale.

### 10.2 Preventivo e Easyfatt

Il listino materiali produce una distinta (CSV, Excel). L'export per Easyfatt separa **codice articolo** (`Code`, quello a magazzino) da **codice fornitore** (`SupplierCode`): si usa una tabella di **mapping condiviso**. Quantità e prezzi mancanti restano **espliciti**, mai sostituiti da zero; le righe senza codice gestionale restano senza `Code`. Il foglio Excel è «guida da copiare», non un file di importazione diretto: scelta prudente perché il formato dipende dal modello vuoto dell'utente.

### 10.3 SketchUp

Esportazione `.skp` del piano attivo tramite **ponte locale** sul server Windows (geometrie effettive di apparecchi, plenum e canali, senza texture PBR) e sincronizzazione live inclusa in «Auris 3D Utilities»; richiede SketchUp installato.

---

## 11. Cataloghi: acquisizione, integrità, storia

- **Importer separati dal runtime** (`scripts/catalog-import/`): leggono PDF/CSV/HTML dei produttori e producono **staging + report**; `--apply` salva la nuova revisione solo dopo aver controllato la differenza. Nessuno scraping durante l'uso.
- **Provenienza.** Ogni dato porta fonte e pagina; `sources-manifest.json` elenca produttore, URL e **SHA-256** di ogni documento citato. I documenti (>1 GB) **non sono in Git**: l'EXE, a ogni avvio, confronta la cartella dati col manifest e scrive le istruzioni di recupero con comando `robocopy` e verifica hash. Un documento modificato dal produttore è **rifiutato**, non sostituito automaticamente.
- **Revisioni.** Le istanze portano la revisione esatta del catalogo. Registry storici (radiatori, Ecoclima, canalizzati, split, VRV, pompe di calore) impediscono di validare un progetto contro una revisione più nuova.
- **Quarantena** delle anomalie di fonte; **mai esempi concettuali** nei cataloghi.
- **Numeri.** 466 modelli di radiatori (Cordivari, Global, Zehnder, Lazzarini); Ecoclima: 127 famiglie, 1 778 varianti, 6 788 punti originali; 83 codici split con ingombri pubblicati.

I modelli 3D ufficiali (OBJ Cordivari) sono convertiti in GLB con **trasformazione rigida e mm→m**, senza stretching; le mesh con quote discordanti sono usabili solo in anteprima, mentre l'ingombro di progetto arriva dal catalogo.

---

## 12. Sicurezza, accessi e licenze

### 12.1 Autenticazione

- Login personale con **hash scrypt** e sale individuale, confronto `timingSafeEqual`, sessioni **HMAC** di 8 ore con cookie `HttpOnly`, `SameSite=Strict`, `Secure` su HTTPS, **rate limit** e verifica `Origin` sulle scritture.
- **Revoca per famiglia di sessione:** il rinnovo conserva il nonce, quindi il logout di un token (anche vecchio) revoca tutti i token rinnovati della stessa sessione.
- Pannello amministrativo con **passkey WebAuthn**: la prima registrazione richiede un admin esistente e la conferma dell'autenticatore; il token amministratore è stato revocato dopo la registrazione.
- Ruoli: amministratore (gestione utenti) e operatore; password iniziali casuali da cambiare al primo accesso; archivi IndexedDB separati per utente.

### 12.2 Difese del perimetro

- **CSP restrittiva** (`next.config.ts`): tutto `same-origin`, `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `connect-src` aperto soltanto al server licenze e a un ponte loopback; `'wasm-unsafe-eval'` solo per onnxruntime-web, **senza** aprire `eval` di JS in produzione.
- Import senza esecuzione: nessuna azione JavaScript PDF, nessun XREF remoto, nessun OCR; DWG in processo isolato con limiti di risorse.
- Controllo esplicito di hostname e origine HTTPS (Caddy) e degli header forwarded da host autorizzati.
- Nessun font o CDN remoto; i trace di build sono verificati perché non includano cache o credenziali.

### 12.3 Licenza per macchina

- Un **Worker Cloudflare** (progetto separato, D1 per licenze e attivazioni) rilascia token **Ed25519** legati all'ID macchina; l'app li **verifica offline** con la chiave pubblica e li rinnova ogni `LICENSE_CHECK_MINUTES`.
- Il server è l'unico punto di **revoca e spostamento**. Della chiave è conservato solo l'**hash**. La **tolleranza offline** è di un giorno (1440 min): una revoca arriva in pochi minuti, ma un'interruzione del server non ferma subito il lavoro.
- Senza licenza valida le pagine vanno su `/licenza` e le API rispondono 403. Il blocco è attivo solo con `LICENSE_ENFORCE=1`; la chiave privata vive solo come segreto del Worker.
- Servizio **generale**: più prodotti (`productId`), clienti, piani, posti e funzionalità per licenza.

---

## 13. Build, distribuzione e aggiornamenti

### 13.1 Pipeline

`compila.bat` esegue: verifica albero pulito, `npm ci` (saltato se il lockfile è invariato), `npm test`, build Next in directory alternativa (`.next` / `.next-update`) per **non rompere la build attiva**, packaging EXE, collaudo su porta separata, pubblicazione sul Generic Package Registry di GitLab con Release collegata, registro licenze. I test di routing su progetti reali (~4 min) si saltano se, dall'ultima revisione collaudata (`.cache/release-tests-ok`), non è cambiato codice da cui dipendono. `compila.bat notest` serve alle correzioni urgenti.

### 13.2 L'EXE

Il runtime viaggia in un contenitore binario `STAIANO-ARCHIVE-2` (indice **zstd**, file compressi uno a uno), con il **bytecode** dei moduli del server (`bytenode`, non compresso perché lo comprime già il contenitore), Node incorporato con `postject` e icona/risorse con `resedit`. Misura del 27/11/2026 sullo stesso albero: **50 s e 346 MB** contro 191 s e 354 MB del vecchio JSON base64 doppiamente compresso. Scrittore (`build-executable.mjs`) e lettore (`executable.cjs`) vanno modificati insieme: il formato non è retrocompatibile.

### 13.3 Aggiornamento sul server

Un'attività Windows pianificata («Staiano HVAC») avvia il server all'avvio del PC, anche senza login, con riavvio su errore; `start-production.ps1` riavvia il processo solo se la build è più recente. `BUILD_ID` unico lega server e bundle del browser: il client confronta il proprio con quello del server e, con «Forza aggiornamento», attende la build nuova e ricarica. Dopo ogni aggiornamento si **verifica** l'header `X-Staiano-Build` sulla porta 3015, non solo il riavvio.

### 13.4 Repository

Sorgenti su GitLab (`origin`, canale EXE) e, per decisione dell'operatore del 9 dicembre 2026, anche su GitHub (`github`), stesso `main`. Il registro pacchetti conserva solo gli ultimi due EXE; commit e tag restano.

---

## 14. Strategia di verifica

| Livello | Strumento | Cosa copre |
|---|---|---|
| Unit | Vitest, 359 file | Formule, invarianti, repository (con `fake-indexeddb`), validazioni |
| Fixture reali | `.hvacproj` di progetti veri | Routing su casi reali, golden (`golden-routes.json`, `routes.golden.test.ts`) |
| Parità | `rust/parity*.ts` | TS = Rust sul router e sulla geometria |
| Prestazioni | `*.perf.test.ts`, `bench:routes` | Store con molti elementi; 100 muri / 50 stanze / 100 apparecchi |
| E2E | Playwright, 137 spec | Creazione, modifica, salvataggio, reload, import/export, errori, responsive, accessi |
| Visiva | Screenshot guardati (`tmp/preview/`) | UI, 3D, render, dossier, plenum/flessibili sull'EXE installato |
| Numerica | Confronto prima/dopo su `celentano-live.hvacproj` | Dimensioni plenum, distanze, lunghezza e waypoint dei flessibili |

Durante l'iterazione si eseguono **solo i test mirati**; la suite completa gira una volta, alla chiusura (`compila.bat`). La regola «non si chiude con unit test e `tsc`» per plenum e percorsi nasce da errori reali: percorsi che raddoppiano, aggirano la macchina o passano sopra il plenum non sono visibili in una suite verde.

---

## 15. Limiti dichiarati e lavoro futuro

1. **Termica convenzionale.** Il carico è `volume × W/m³`; non è un calcolo EN 12831. Percorso di evoluzione documentato (U, ponti termici, dati climatici UNI 10349) ma non attivato.
2. **Nessuna rete aeraulica/idraulica completa.** Si dimensionano gli stacchi (continuità), non le perdite di carico; la validazione idronica non certifica il dimensionamento idraulico.
3. **Muri curvi a corde.** Approssimazione, non arco analitico; il riconoscimento locale supporta solo muri dritti.
4. **AI.** Le proposte richiedono controllo; la licenza dei pesi Raster2Seq (CC BY-NC) è incompatibile con la redistribuzione commerciale.
5. **Finiture illustrative.** Le texture PBR e le valvole/tappi dei radiatori sono rappresentazioni, non dati produttore.
6. **Fonti non in Git.** Oltre 1 GB di documenti dei produttori sono recuperabili via manifest, non versionati.
7. **Concorrenza.** Un progetto condiviso ha un solo scrittore alla volta (lease); non esiste fusione automatica.
8. **Diritti di redistribuzione** di cataloghi, foto e modelli 3D da verificare asset per asset prima di una pubblicazione esterna.

---

## 16. Conclusioni

Le scelte progettuali di Staiano HVAC rispondono a un'idea unica: **uno strumento che un tecnico può difendere davanti a un cliente**. Da qui la preferenza per dati tracciabili (catalogo versionato con hash), calcoli ispezionabili (log in ogni risultato), niente scorciatoie silenziose (ricerca completa, risultati incompleti non applicabili), esecuzione locale (privacy e offline) e compatibilità illimitata all'indietro (schema migrato, revisione di catalogo per istanza). Dove serve prestazione — il router dei flessibili — si ricorre a Rust/WebAssembly mantenendo la **parità** col TypeScript; dove serve robustezza — apertura dei progetti, import CAD — si isola il rischio (worker, processo .NET limitato, CSP rigida). I limiti sono scritti nel codice e nella documentazione perché sono parte del prodotto, non un suo difetto nascosto.

---

## Appendice A — Glossario

| Termine | Significato |
|---|---|
| **Plenum** | Cassa di distribuzione dell'aria con stacchi circolari (mandata o ripresa) |
| **Stacco** | Attacco circolare del plenum, a cui si collega un flessibile |
| **Flessibile** | Tubo corrugato di collegamento tra plenum macchina e plenum bocchetta |
| **Canalizzato** | Unità interna a espansione diretta o ad acqua con rete di canali |
| **VRV/VRF** | Impianto a portata di refrigerante variabile |
| **ΔT radiatore** | Sovratemperatura acqua/ambiente della resa di catalogo (50 K a 75/65/20 °C) |
| **EN 442** | Norma sulla resa dei radiatori, base della correzione `K·ΔT^n` |
| **PathFinder** | Algoritmo di routing a congestione negoziata (storia + pressione) |
| **A\*** | Ricerca informata del cammino minimo su grafo/griglia |
| **OIDN** | Intel Open Image Denoise, denoiser neurale |
| **Lease** | Blocco esclusivo temporaneo (90 s) per la scrittura di un progetto condiviso |
| **Schema v18** | Versione corrente del formato dati del progetto |

## Appendice B — Mappa dei moduli principali

| Argomento | File |
|---|---|
| Schema dati | `src/schemas/project.ts` |
| Ricomputazione | `src/domain/project.ts`, `src/services/project/format.ts` |
| Stanze (half-edge) | `src/domain/geometry/rooms.ts` |
| Spessori muri | `src/domain/geometry/wall-thickness.ts` |
| Soffitti e volume | `src/domain/geometry/ceilings.ts` |
| Cartongesso, pilastri | `src/domain/geometry/drywall.ts`, `pillars.ts` |
| Radiatori | `src/domain/radiators/size.ts` |
| Split / VRV | `src/domain/air-conditioning/size.ts`, `vrv-size.ts`, `refresh.ts` |
| Pavimento radiante | `src/domain/thermal/radiant-floor.ts` |
| Plenum | `src/domain/ducted/plenum.ts` |
| Curva flessibile | `src/domain/ducted/flexible-curve.ts` |
| Griglia / A\* | `src/domain/geometry/grid-router.ts` |
| Router PathFinder | `rust/src/negotiate.rs`, `src/domain/ducted/negotiate.ts` |
| Collisioni | `src/domain/ducted/collisions.ts` |
| Minimi fori | `src/domain/ducted/fewest-holes.ts` |
| Congelamento percorsi | `src/domain/ducted/freeze-routes.ts`, `route-stamp.ts` |
| Import planimetrie | `src/services/import/*`, `src/domain/geometry/raster-lines.ts`, `plan-segmentation.ts`, `plan-analysis.ts` |
| Render | `src/services/render3d/*` |
| Auth / sessioni | `src/server/auth.ts` |
| Condivisione | `src/server/project-sharing.ts` |
| Licenza | `src/server/license.ts`, `src/domain/license/token.ts` |
| Packaging EXE | `scripts/build-executable.mjs`, `deploy/executable.cjs` |
