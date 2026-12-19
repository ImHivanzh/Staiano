# Illuminotecnica: come funziona e come integrarla in Staiano HVAC

Studio preliminare del 19 dicembre 2026. Prima spiega la disciplina, poi lo stato del software, poi un progetto minimo di integrazione con fasi e decisioni aperte. Stesso impianto di [NORMATIVE-TERMICHE.md](NORMATIVE-TERMICHE.md).

I valori numerici di norma riportati qui sono quelli noti a memoria dello studio e **vanno verificati sul testo ufficiale** (UNI EN 12464-1:2021, UNI EN 1838) prima di finire in una tabella del codice. Le tabelle di utilizzazione (§2.3) sono ordini di grandezza, non dati di produttore.

## Stato di implementazione (19 dicembre 2026)

**Fase 1 e parte della fase 2 fatte**: `src/domain/lighting/` (`lumen-method.ts`, `layout.ts`, `photometry.ts`, `point-by-point.ts`, `apply.ts`, test), pannello `RoomLighting.tsx` con mappa `IsoluxMap.tsx`, piano `LightMap.tsx` in 3D (menu «Vista 3D» → «Mappa luce»), luci 3D in `InteriorLights.tsx`, catalogo `src/domain/catalogs/luminaires.ts`. Scostamenti dal progetto di §4:

- niente salto di schema: `lightingFixtures` e `lightingRooms` sono campi **opzionali** (come `quoteLines`), i file vecchi si aprono invariati;
- **proposta dimensionata col punto per punto**: il metodo del flusso (UF tabellare, prudente) dà interasse massimo e stima rapida; la disposizione è la griglia più rada che a calcolo punto per punto raggiunge i lux richiesti. Con un apparecchio forte la griglia minima può restare sopra il valore richiesto: il pannello lo dice;
- **fotometria parametrica** `I = I0·cos^n γ` dal fascio di catalogo (flusso esatto, forma approssimata); nessun file IES pubblicato dal produttore. Luce indiretta: una componente uniforme `Φρ/(A_tot(1−ρ))` con riflettanze 0,7/0,5/0,2; il punto per punto dà valori più alti del metodo del flusso con fasci stretti (nessuna perdita sulle pareti), per questo la tabella UF (riferita ai lumen in uscita dall'apparecchio) è un ordine di grandezza;
- minimo e uniformità escludono la fascia di 0,5 m dai muri; mobili, finestre e luce naturale non sono considerati;
- le luci 3D delle stanze progettate hanno intensità proporzionale ai lumen, **tarata a mano** (`LUMENS_PER_LIGHT_UNIT`): non è una conversione fotometrica;
- **non collegato**: il path tracer del dossier (`services/render3d/export.tsx`) non riceve gli apparecchi progettati; dossier PDF e preventivo non li elencano;
- cambiando la geometria di una stanza gli apparecchi cadono con `recomputeProject` se la stanza cambia id: rigenerare la disposizione.

### Catalogo FAN Europe

Fonte: catalogo pubblico **Intec Indoor 2026** (`https://faneurope.it/wp-content/uploads/2026/06/cat_intec_indoor.pdf`, SHA-256 nel manifest). Il sito non ha schede prodotto né file IES pubblici (`robots.txt` consente il resto; l'Area B2B è privata e non è stata toccata). Importer: `scripts/catalog-import/fan-europe-lighting.py` (pdfplumber, da lanciare dalla radice di `STAIANO-3D`, ~2,5 minuti), uscita `catalog-data/generated/fan-europe-lighting.json` più report degli scarti.

- **215 apparecchi** con flusso e potenza scritti nel PDF: 103 incassi (`INC-`), 112 faretti/plafoniere/binario (`LED-`, `SPOT-`). Angolo del fascio quando pubblicato (null altrimenti); ingombri, CCT e CRI **non** acquisiti (il layout non li rende affidabili).
- **416 righe scartate** e riportate nel report: accessori e connettori senza lumen, ~115 articoli con lumen ma senza watt nel PDF (es. `LED-PLANE-*`), 12 con efficacia fuori da 30-200 lm/W (da verificare a mano), 9 senza codice leggibile.
- Fuori ambito per ora: strisce e barre LED (lumen al metro), sistemi lineari, binari, accessori, sospensioni e plafoniere del catalogo decorativo (LAD), specchi (MiBYMi), lampadine (Bulbs), ventilatori con luce (Luce e Aria).
- Il catalogo dichiara i lumen come stampati: non distingue flusso della sorgente e dell'apparecchio. Da confrontare con la scheda del singolo articolo prima di un'offerta.

## 1. Le grandezze

| Grandezza | Simbolo | Unità | Significato |
|---|---|---|---|
| Flusso luminoso | Φ | lm | luce totale emessa dalla sorgente |
| Intensità luminosa | I(γ, C) | cd | luce emessa in una direzione: è la "fotometria" dell'apparecchio |
| Illuminamento | E | lx = lm/m² | luce che arriva su una superficie: **è il numero che le norme prescrivono** |
| Luminanza | L | cd/m² | luce che l'occhio vede da una superficie: serve per l'abbagliamento |
| Efficacia luminosa | η | lm/W | rendimento della sorgente (LED attuali 90-160) |
| Temperatura di colore | CCT | K | 2700 calda, 3000 neutra-calda, 4000 neutra |
| Resa cromatica | CRI / Ra | 0-100 | fedeltà dei colori; R9 per i rossi (carne, cibo) |
| Abbagliamento unificato | UGR | - | indice di fastidio, a tabella per posizione dell'osservatore |

Due leggi reggono tutto il calcolo diretto:

- **Inverso del quadrato e coseno**: su un piano orizzontale sotto una sorgente puntiforme a quota `h` e distanza `d`, `E = I(γ) · cos γ / d² = I(γ) · h / d³`.
- **Additività**: gli illuminamenti di più apparecchi si sommano punto per punto.

Poi c'è la luce che rimbalza su pareti, soffitto e pavimento (componente indiretta), che dipende dalle **riflettanze** ρ: soffitto bianco 0,7-0,8, pareti chiare 0,5, pareti scure 0,2-0,3, pavimento 0,2-0,3.

## 2. Come si progetta

### 2.1 Cosa chiede la norma

UNI EN 12464-1:2021 (posti di lavoro interni) assegna a ogni compito visivo:

- `Ēm`: illuminamento **mantenuto** medio sul piano di lavoro (lx), cioè il minimo che l'impianto deve ancora dare a fine vita, non il valore da nuovo;
- `Uo = Emin/Ēm`: uniformità (tipicamente 0,4 per corridoi e 0,6 per posti di lavoro);
- `UGRL`: limite di abbagliamento (19 ufficio scrittura/lettura, 22-25 aree meno critiche);
- `Ra` minimo (80 per quasi tutti i locali con permanenza; 40 per magazzini e aree di transito).

Valori tipici da verificare: ufficio 500 lx, archivio 200, corridoi 100, scale 150, cucina professionale 500. La revisione 2021 aggiunge richieste su illuminamento di pareti e soffitto e cilindrico (volti).

**Residenziale**: non esiste una norma cogente su lux per l'abitazione. UNI 10380 è ritirata e rimpiazzata dalla 12464-1, che vale per il lavoro. In casa si usano valori di buona pratica (indicativi: soggiorno 100-200 lx generale, cucina 300 generale con 500 sul piano di lavoro, bagno 100-200 con 500 sullo specchio, camera 100 con 300 per la lettura, corridoio 100, studio 300-500). Vanno presentati come **consigliati e modificabili**, non come requisito di legge.

Altre norme vicine, fuori dal primo ambito:

- UNI EN 12464-2: esterni.
- UNI EN 1838 / 11222: emergenza (1 lx lungo le vie di esodo, 0,5 lx antipanico, autonomia 1 h).
- UNI EN 15193: indicatore energetico LENI (kWh/m² anno).
- Regolamento UE 2019/2015: etichetta energetica delle sorgenti (classi A-G su lm/W).
- D.M. 5/7/1975: rapporto aeroilluminante ≥ 1/8 della superficie del pavimento per le abitazioni. È l'unico requisito di illuminazione **naturale** cogente in casa, ed è calcolabile oggi con le aperture già nel progetto.

### 2.2 Metodo A: flusso totale (lumen method)

Risponde a "quanta luce serve e quanti apparecchi".

```
Φ_tot = Ēm · A / (UF · MF)
N     = ceil( Φ_tot / Φ_apparecchio )
```

- `A`: area del locale (già in `room.netAreaM2`).
- `UF` (fattore di utilizzazione): quota di flusso che arriva sul piano di lavoro. Dipende dall'**indice del locale** `K = a·b / (h_m·(a+b))`, dalle riflettanze e dalla fotometria. `h_m` è la distanza apparecchio-piano di lavoro (piano a 0,85 m in casa, 0,75 in ufficio).
- `MF` (fattore di manutenzione) = LLMF × LSF × LMF × RMF (CIE 97): decadimento del flusso, guasti, sporcizia dell'apparecchio e del locale. Per LED in ambiente residenziale pulito 0,8-0,9 è realistico.

Ordine di grandezza di `UF` per riflettanze 70/50/20 e diffusore efficiente (**da sostituire con la tabella del produttore**):

| K | 0,6 | 1,0 | 1,5 | 2,0 | 3,0 | 5,0 |
|---|---|---|---|---|---|---|
| UF | 0,45 | 0,58 | 0,67 | 0,72 | 0,78 | 0,82 |

Esempio: soggiorno 5 × 4 m, h = 2,7 m, 150 lx. `h_m = 2,7 − 0,85 = 1,85`, `K = 20/(1,85·9) = 1,2`, `UF ≈ 0,62`, `MF = 0,8`. `Φ_tot = 150·20/(0,62·0,8) ≈ 6050 lm`. Con faretti da 600 lm servono 10-11 apparecchi (11 con l'UF interpolato, 0,616), circa 60-66 W a 100 lm/W: 3 W/m².

Disposizione: l'interasse massimo è `S ≤ SHR · h_m`, con SHR (spacing-to-height) 1,0-1,5 dato dal produttore. Con SHR 1,25, `S ≈ 2,3 m`. Dal bordo, mezzo interasse.

### 2.3 Metodo B: punto per punto

Risponde a "com'è distribuita la luce", cioè `Emin`, `Uo` e la mappa isolux. Per ogni punto `P` della griglia sul piano di lavoro, per ogni apparecchio `i`:

```
E_dir(P) = Σ_i  I_i(γ_i, C_i) · cos(θ_i) / d_i²
E_ind    ≈ Φ_tot · ρ_m / ( A_tot · (1 − ρ_m) )      (interriflessione media, uniforme)
E(P)     = E_dir(P) + E_ind
```

`ρ_m` è la riflettanza media pesata sulle superfici, `A_tot` la loro area. La radiosità vera costa molto di più e per una stima preliminare non serve: la componente indiretta uniforme dà errori di pochi punti percentuali nei locali domestici.

Dal campo `E(P)` escono `Ēm`, `Emin`, `Uo`, e la mappa a falsi colori. Serve la **fotometria**:

- file **IES** (IESNA LM-63) o **EULUMDAT** (LDT): testo, pubblicati dai produttori, tabella `candela` per angoli verticali e orizzontali, interpolazione bilineare. Un parser IES sono circa 150 righe;
- in assenza, modello parametrico `I(γ) = I0 · cos^n γ` con `n = ln 0,5 / ln cos(beam/2)`, dove `beam` è l'angolo di apertura a metà intensità di scheda. Basta per faretti e plafoniere con scheda povera.

### 2.4 Abbagliamento e il resto

L'UGR (CIE 117) richiede luminanze dell'apparecchio per angolo e posizione dell'osservatore. Si ottiene solo dalla **tabella UGR del produttore** o da un calcolo completo: è una fase tarda. Lo stesso vale per luce naturale (fattore di luce diurna) e illuminazione di emergenza.

### 2.5 Fino a dove arriva un configuratore

Il software resta uno strumento preliminare, come già dichiarato in `hydronic/validation.ts:113`. Non sostituisce DIALux/Relux né il progetto illuminotecnico firmato. Va scritto in interfaccia e nel dossier: **stima preliminare, non certifica la conformità a UNI EN 12464-1**.

## 3. Cosa c'è oggi nel software

Esiste solo scenografia, nessun calcolo:

- `src/configurator/viewer3d/interior-lights.ts`: un faretto ogni ~10 m² (da 1 a 4 per locale, max 10 nel progetto), 0,9 m sotto il soffitto, sul perimetro. È una funzione delle stanze al volo, **non è salvata nel progetto**.
- `InteriorLights.tsx`: `pointLight` con intensità arbitrarie (2,2 raster, 4 foto, 10 path tracer). Nessuna unità fisica, nessun lumen.
- Niente apparecchio illuminante nello schema, nessun catalogo, nessuna riflettanza, nessun target, niente nel preventivo né nel dossier.

Cosa c'è già e si riusa:

| Serve | Già presente |
|---|---|
| Geometria locale | `Room`: `polygon`, `netAreaM2`, `heightM`, `ceilingHeightM`, `ceilingBands` (`src/schemas/project.ts:225`) |
| Tipo di ambiente | `src/domain/room-tone.ts`: deduce soggiorno, camera, cucina, bagno, studio, passaggio da nome e destinazione. Mappa diretta sulle destinazioni d'uso illuminotecniche |
| Aperture (luce naturale, D.M. 1975) | `walls` + aperture `door`/`window` (`project.ts:626`, `domain/geometry/openings.ts`) |
| Conflitti a soffitto | `ceiling-device-placement`, `ceiling-openings`, `beams`, bocchette e cassette |
| Posizionamento in poligono | `pointInPolygon`, `roomLabelPoint`, logica di `perimeterPoints` |
| Riflettanze indicative | `floorFinish`, `componentColors` |
| Visualizzazione | `SceneLighting`, `SkyDome`, `LoadMap.tsx`, `comfort-fields.ts` (precedente per campi in 3D), path tracer `services/render3d` |
| Pattern di modulo | `floor-heating/apply.ts` (+ riga sullo schema), `wall-controls/apply.ts`, `catalogs/stoves.ts` (JSON + Zod + manifest fonti) |
| Calcolo pesante fuori dal thread UI | `radiators/size.worker.ts` |

`three` è alla 0.183: dalla r155 le luci usano unità fisiche (intensità del `PointLight` in candela con `decay = 2`), quindi si può passare da `lm` a `cd` senza fattori arbitrari. **Da verificare** nel renderer e nel path tracer prima di fidarsene.

## 4. Progetto minimo di integrazione

Regole del progetto da rispettare (ADR 001-005): funzioni pure fuori da React, metri e mm, Zod ai confini, dati mancanti `null`, nessun valore inventato nei cataloghi, schema versionato con migrazione esplicita.

```
src/domain/lighting/
  targets.ts        destinazione d'uso → Ēm, Uo, Ra, UGR, fonte, flag "normativo/consigliato"
  lumen-method.ts   K, UF (tabella interpolata), MF, Φ_tot, N, verifica a ritroso
  layout.ts         disposizione in poligono rispettando S ≤ SHR·h_m e i vincoli a soffitto
  photometry.ts     parser IES/LDT + modello parametrico cos^n
  point-by-point.ts griglia, E diretto + indiretto, Ēm, Emin, Uo, mappa
  apply.ts          upsertLightingLayout / removeLightingLayout (stile floor-heating)
  validate.ts       conformità al target, avvisi
```

Schema (versione 19, migrazione con default vuoto, come `wallControls`):

- `Room.lighting?`: `{ use, targetLux, workPlaneM, maintenanceFactor, reflectances? }`, con `use` dedotto da `room-tone` e correggibile.
- `Project.lightingFixtures`: `{ id, roomId, floorId, position, elevationM, rotation, aim?, productId | generic{lm, W, beamDeg, cctK, cri}, catalogVersion, dimming, locked }`.
- Nuovo tipo di impianto `lighting` in `installations.ts` solo se si vuole nel preventivo con le stesse regole degli altri; altrimenti le righe restano separate.

Catalogo apparecchi (fase 2): `catalog-data/` con JSON + schema Zod + fonte e SHA nel manifest, solo dati da scheda tecnica: flusso, potenza, CCT, CRI, apertura, UGR, IP, dimmerabilità, foro di incasso, file IES. Campo non pubblicato = `null`. Prima bisogna decidere i produttori.

Interfaccia:

- pannello **Illuminazione** per stanza, accanto a `RoomConditioning`/`RadiantFloorPanel`: destinazione d'uso, lux target, risultato del metodo A, pulsante "Proponi disposizione", elenco apparecchi, esito (Ēm, Uo, W/m²);
- mappa isolux sul 2D e a pavimento nel 3D, falsi colori con scala in lux, pattern di `LoadMap`;
- in 3D e nei render, i faretti derivano da `lightingFixtures` (lumen reali) al posto del posizionamento decorativo. Per progetti senza luci progettate resta il comportamento attuale, per non rompere i progetti salvati e i render già approvati;
- dossier PDF: pagina "Verifica illuminotecnica" per locale; preventivo: righe apparecchio.

**Sinergia con il lato HVAC**: la potenza elettrica delle luci diventa calore nel locale. Oggi `designLoadW` è `volume × 37 W/m³` e ignora gli apporti interni. Con `W/m²` installati si può mostrare l'apporto di illuminazione e, a valle, usarlo nel dimensionamento del raffrescamento. Non è un obiettivo del primo giro, ma è il motivo per cui questa funzione vale più qui che in un programma di sola illuminazione.

## 5. Fasi

| Fase | Contenuto | Dipende da |
|---|---|---|
| 1 | Destinazioni d'uso e target, metodo A, apparecchio generico (lm, W, beam), disposizione automatica, pannello, luci 3D da lumen reali. Test su esempio §2.2 | nulla |
| 2 | Catalogo con IES, punto per punto, mappa isolux 2D/3D, dossier, preventivo | scelta produttori |
| 3 | UGR da tabella, rapporto aeroilluminante 1/8 e luce diurna, emergenza EN 1838, LENI, scenari/dimmer, apporto termico verso HVAC | fasi 1-2 |

La fase 1 è piccola: nessun catalogo, nessun parser, il calcolo è una formula e una tabella.

## 6. Rischi e decisioni aperte

1. **Mercato**: abitazioni (nessuna norma cogente, valori consigliati) o anche terziario (12464-1 vincolante)? Cambia le tabelle e il tono dell'avviso.
2. **Catalogo**: quali produttori di apparecchi e con quale fonte dati? Senza IES si resta sul modello parametrico, con errori sulla forma del fascio.
3. **Accuratezza di UF**: la tabella di §2.2 è generica; ±15% sul numero di apparecchi è plausibile. Il punto per punto dà il valore affidabile, e deve poter correggere il numero proposto.
4. **Responsabilità**: stima preliminare dichiarata, mai "conforme".
5. **Compatibilità**: progetti esistenti senza luci devono caricarsi identici (migrazione con default vuoto) e non cambiare aspetto in 3D.
6. **Verifica**: per AGENTS.md ogni modifica a luci e 3D si chiude con screenshot guardato davvero, anche per la mappa isolux (scala, orientamento, colori).
7. **Convenzioni**: apparecchi a soffitto condividono lo spazio con bocchette, cassette e travi; il posizionamento deve evitarli, non solo sovrapporli.
