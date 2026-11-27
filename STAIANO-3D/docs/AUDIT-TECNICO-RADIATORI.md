# Audit tecnico delle schede radiatori

**Data:** 27 novembre 2026  
**Perimetro:** cataloghi radiatori caricati dall'app in `src/domain/catalogs/radiators.ts`  
**Modalità:** sola lettura. Nessuna modifica a cataloghi, codice o dati; nessun commit.

---

## 1. Sintesi

L'app carica **6 cataloghi radiatori**, per **4 produttori**, **177 famiglie** e **4.095 varianti**:

| Catalogo | Produttore | Varianti | Famiglie | Documenti citati | Revisione |
|---|---|---:|---:|---:|---|
| `cordivari.json` | Cordivari | 135 | 5 | 5 | schede Ardesia 2025 |
| `global.json` | Global | 19 | 3 | 2 | VIP 2024, Oscar 2025 |
| `cordivari-comfort.json` | Cordivari | 2.776 | 71 | 70 | 2025–2026 |
| `cordivari-range.json` | Cordivari | 473 | 31 | 1 | catalogo 2025 |
| `zehnder.json` | Zehnder | 629 | 59 | 21 | listino 06/2026 |
| `lazzarini.json` | Lazzarini | 63 | 8 | 3 | rev. 2021/2023 |
| **Totale** | **4** | **4.095** | **177** | **102** | |

**Esito in una riga:** rese termiche, altezze, profondità, acqua, peso e exponent dei prodotti importati risultano quasi sempre corretti rispetto alle schede; il difetto principale non è il valore termico ma **completezza e metadati** (varianti Zehnder mancanti, un peso corrotto, campi non modellati, codici e finiture incompleti).

### Risultati principali

- **102/102 PDF citati presenti** in `catalog-data/sources`; SHA-256 di tutti e 102 uguale a `sources-manifest.json` e al file locale.
- **0 documenti citati mancanti**; **0 codici prodotto duplicati** nei 4.095 record.
- **217 prodotti confrontati riga per riga** con la tabella della scheda (135 Ardesia + 19 Global + 63 Lazzarini): nessuna differenza su W50, W30, acqua, peso, n, pressione, temperatura.
- **629 prodotti Zehnder** verificati sulla riga del codice nel listino: tutti i valori W50/W30/acqua/peso/n sono presenti nella riga citata.
- **641 prodotti con codice** (578 Cordivari Comfort + 63 Lazzarini) verificati sulla riga del codice: tutti i valori presenti nella riga. I 473 codici del Range sono stati confrontati per codice/pagina e letti dal parser `cordivari-range.py` con asserzioni sui 7 valori di riga.
- **3.512 valori W30** verificati contro la formula `W50 × (30/50)^n`: 0 scostamenti > 3% (massimo 2,1%, effetto degli arrotondamenti di tabella).
- **217 valori W60 pubblicati** (Ardesia, Global, Lazzarini) verificati: scarto massimo 1,1 W (arrotondamento della tabella Global Oscar 1800).
- **1 errore numerico grave:** `Zehnder Orbis Easy verticale doppio ORVD-180-014-S007-9016` ha `weightKg = 8217.9` invece di **17,9 kg**.
- **Almeno 54 codici Zehnder** di famiglie modellate non sono presenti (righe corrotte o scartate); altri **16 codici Nova orizzontale** sono esclusi dichiaratamente.
- **178 codici bianchi 9016** del listino Zehnder 06/2026 non sono nel catalogo: 109 appartengono a famiglie non importate, 69 a righe/famiglie parzialmente importate.
- **2.352/4.095 prodotti senza codice ordine**; **3.804/4.095 senza portata nominale**; **583 senza W30**; **73 famiglie senza mapping finiture**.
- **Chaffoteaux non ha cataloghi radiatori**: i 9 documenti nel manifest sono pompe di calore ARIANEXT/PIGMA, usati dal catalogo pompe di calore, non dal catalogo radiatori.

---

## 2. Metodo, fonti e limiti

### 2.1 Fonti controllate

- `catalog-data/generated/{cordivari,global,cordivari-comfort,cordivari-range,zehnder,lazzarini}.json`
- `catalog-data/sources-manifest.json` (102 documenti radiatori: 76 Cordivari, 2 Global, 21 Zehnder, 3 Lazzarini)
- `catalog-data/sources/*.pdf`, `*.pages.json`, `*.txt`
- `catalog-data/sources/{cordivari,global,zehnder,lazzarini,chaffoteaux}/`
- `catalog-data/generated/radiator-sections.json`, `radiator-finishes.json`
- `src/domain/catalogs/radiator-schema.ts`, `src/domain/catalogs/radiators.ts`
- `src/domain/radiators/size.ts`, `apply.ts`, `size-lattice.ts`
- `scripts/catalog-import/radiators.ts`, `radiators-extended.py`, `cordivari-range.py`, `cordivari_towel*.py`, `cordivari_living.py`, `cordivari_rosy.py`, `cordivari_tandem.py`, `zehnder_series.py`
- `catalog-data/RADIATORS-EXTENDED.md`, `catalog-data/README.md`

### 2.2 Estrazione

- Testo e tabelle estratti con **pdfplumber 0.11.10** e **pypdf** dai PDF originali; per i PDF più grandi sono state lette **solo le pagine citate** e le pagine di tabella immediatamente adiacenti.
  - `cordivari-colours.pdf` (catalogo Cordivari 2025): **376 pagine**; controllate solo le pagine 55–107 citate dal catalogo `cordivari-range`.
  - `zehnder-charleston.pdf`: **36 pagine**; controllate le pagine 5, 6, 12, 18, 24 e 28 (tabelle e limiti batteria).
  - Gli altri listini Zehnder: controllate le pagine citate (3–12).
  - Schede Cordivari: 1–4 pagine ciascuna, lette integralmente.
  - Lazzarini: 3–4 pagine per scheda, lette integralmente.
- Nessun OCR: i PDF hanno testo nativo. Dove il testo è corrotto (Zehnder Orbis p.6, Kleo p.6, AX p.6, Arteplano p.7) la riga è stata verificata visivamente sul rendering della pagina.
- I `.pages.json` e `.txt` locali sono snapshot di lavoro; il confronto probante è stato fatto sul PDF e sullo SHA del manifest.

### 2.3 Limiti dichiarati

- Non è stato riletto l'intero catalogo Cordivari da 376 pagine: solo le pagine citate.
- Non sono state verificate le **perdite di carico** in diagramma: le schede non le pubblicano in forma tabellare utilizzabile; il campo non esiste nello schema.
- Non sono state verificate le varianti **elettriche/miste** (potenza elettrica, kit misto, dual fuel): l'app modella solo corpi idronici.
- Non è stata fatta la verifica legale/commerciale di disponibilità e prezzi; solo tecnica.
- Le versioni storiche in `radiator-history.json` non sono state auditate: l'audit riguarda gli snapshot correnti.

---

## 3. Inventario e copertura

### 3.1 Copertura documentale

| Produttore | Documenti nel manifest | Documenti citati | PDF locali | SHA verificati | Esito |
|---|---:|---:|---:|---:|---|
| Cordivari | 76 | 76 | 76 | 76 | completi |
| Global | 2 | 2 | 2 | 2 | completi |
| Zehnder | 21 | 21 | 21 | 21 | completi |
| Lazzarini | 3 | 3 | 3 | 3 | completi |
| Chaffoteaux | 9 | 0 | 2 | 2 | non radiatori |
| **Totale radiatori** | **102** | **102** | **102** | **102** | **nessun assente** |

> I PDF Cordivari sono presenti sia nelle cartelle per produttore sia come copie normalizzate nella radice di `sources/`; il confronto è stato fatto sullo SHA, non sul nome.

### 3.2 Campi realmente disponibili nello schema

`radiatorVariantSchema` contiene: id, produttore, famiglia, modello, codice, construction, visualShape, foto, colonne, altezza, interasse, profondità, passo, maggiorazione larghezza, conteggi commerciali, resa a ΔT di riferimento, resa a ΔT30, esponente n, coefficiente Km, acqua, peso, portata nominale, pressione max, temperatura max, attacchi, metadati fonte.

**Non contiene:** materiale, finitura, perdita di carico, accessori/valvole, configurazione elettrica/mista, ΔT60/ΔT75 come campi espliciti, orientamento dell'interasse.

---

## 4. Verifica per produttore

### 4.1 Cordivari — Ardesia (135 varianti)

**Fonti:** 5 schede `IT-Cordivari_TEC_Scheda-tecnica-tubolare-Ardesia-{2,3,4,5,6}-colonne...pdf`, revisione 2025, pagina 1.

**Confronto:** tutte le 27 altezze per ciascuna delle 5 colonne, riga per riga.

| Campo | Esito |
|---|---|
| Altezza H | 135/135 corrette |
| Interasse I | 135/135 corretto; `I = H − 56` |
| Profondità | 66/107/148/189/230 mm, corrette |
| Passo 46 mm | corretto |
| Resa W50 | 135/135 corrette |
| Resa W30 | 135/135 corrette |
| Esponente n | 135/135 corretto |
| Acqua | 135/135 corretta |
| Peso | 135/135 corretto |
| Portata nominale | 135/135 corretta (unica famiglia Cordivari che la pubblica) |
| Pressione/temperatura | 10 bar / 110 °C, corretti |
| Attacchi | `1" G`, corretto |
| Codice ordine | **null per 135/135**; la scheda pubblica la composizione `AX 2 19 0207 D01 T01 A` |

**Nota 3D:** `radiator-sections.json` misura profondità 66/107/148/189/230,1 mm e interasse `H−56`; coerente con le schede. La geometria 3D Ardesia è quindi verificata, non solo stimata.

**Difformità:** nessun valore termico o dimensionale errato. Unica lacuna: codice ordine assente.

### 4.2 Cordivari — Comfort (2.776 varianti, 71 famiglie)

**Fonti:** 70 schede 2025–2026 (Lisa, Claudia, Tamara, Arianna, Rosy, Alice, Karin, Doriana, Giada, Elen, Laura, ecc.).

**Confronto:**
- 578 prodotti Cordivari Comfort con codice: tutti i valori W50, W30, acqua, peso, n sono presenti nella **stessa riga** del codice nella pagina citata.
- Famiglie verticali senza codice: altezze e rese verificate per appartenenza alla pagina e contro le asserzioni degli importer (`cordivari_tandem.py`, `cordivari_rosy.py`, `cordivari_living.py`, `cordivari_towel.py`).
- Nessuna resa W50 errata trovata.

**Casi particolari verificati:**

| Famiglia | Esito |
|---|---|
| Tamara verticale | 9 altezze, rese/acqua/peso/n corretti; interasse `H−34` |
| Tamara Tandem verticale/orizzontale | 9 + 52 varianti; valori corretti; assiemi di fabbrica 5–30 elementi |
| Arianna Tandem | 15 altezze; `L = n×56 − 18` (maggiorazione **−18 mm**) è pubblicata, non è un errore |
| Rosy verticale/Tandem | 18 + 18; interasse `H−58`; corretto |
| Rosy orizzontale/Tandem | 108 + 89; interasse `L−58`; acqua/peso = valore per elemento × n, documentato in `widthNote` |
| Belen/Roberta | 28 + 24; valori di tabella corretti |
| Lisa 22/25 e Curvo | 24 + 42 + 24 + 36; valori di tabella corretti |
| Lisa 22/25 cromato | 20 + 24; rese specifiche del cromato, non copiate dal bianco |
| Alessandra CL 50/70 | 24 + 24; 5 bar/110 °C, corretti |
| Laura CL 22 | 24; 8 bar/110 °C, corretti |
| Inox Alessandra/Elen/Laura/Leila/Sandy | rese, acqua, peso, n corretti |
| Fabiana/Federica | 20 + 8; corretti; Federica interasse 50 mm è quello di tabella |
| Gloria 22 cromato/Plus | 17 + 17; corretti |
| Katia VXn Plus | 23; corretti |
| Lucy 18/25 Plus | 14 + 14; corretti |
| Alice 18/22/25 orizzontali e Tandem | 102/107/108/107/108/108; rese e pesi corretti; interassi `L−30` documentati |
| Alice verticali/Tandem verticali | 18/18/18/22; interassi `H−30`; corretto |
| Doriana orizzontale/verticale | 90 + 15; `L−50`, `H−30`; corretto |
| Giada 18 inox orizzontale/verticale | 51/51/15/13; corretto |
| Karin VX orizzontale/Tandem/verticale | 90/83/10/14; corretto |
| Keira verticale/Tandem | 11 + 11; 5 bar; corretto |
| Rosy Max/Mirror | 6 + 2; Rosy Mirror interasse `H−58` (verticale), note corrette |
| Tamara orizzontale | 47; corretto |
| Rosy 70 orizzontale/Tandem/verticale | 396/187/18/18; W50 e n corretti; W30 **null** perché la scheda pubblica solo W30 per metro lineare, non il totale |

**Difformità e lacune:**
- **Rosy 70**: `elementOutput30W` null per 583 varianti. Non è un errore: la scheda 05.2026 pubblica una colonna “RESA PER METRO LINEARE Watt ΔT=30 °C”, non la resa totale del prodotto. L'app non la converte, correttamente.
- **Naike Square 1040×480**: `waterContentL` null. La scheda p.67 stampa `00,00`: valore non valido, non inventato.
- **Codici**: 2.198/2.776 senza codice (famiglie verticali e Rosy 70); le varianti RAL 9010, cromato, inox satinato e colori speciali sono in gran parte assenti come prodotti separati. Per esempio Lisa 22 ha 24 codici R01 importati ma la scheda contiene anche 24 codici RAL 9010 e i kit; Lisa 25 ne contiene 42 R01 e altri codici colore.
- **Finiture**: 22 famiglie Cordivari (Belen, Roberta, Lisa cromato, tutte le inox, Laura ottone/rame, Giada inox) non hanno mapping in `radiator-finishes.json`.

### 4.3 Cordivari — Range (473 varianti, 31 famiglie)

**Fonte:** `Catalogo-Radiatori-e-Scaldasalviette-IT-2025.pdf`, pagine 55–107, revisione 2025.

**Confronto:** tutti i 473 codici della tabella sono presenti nell'app; nessun codice di prodotto mancante. I valori W50/W30/acqua/peso/n sono sulla riga del codice.

| Campo | Esito |
|---|---|
| Altezza/larghezza/interasse | corretti per tutte le famiglie (Claudia Elite, Claudia centrale 50, Claudia Square/Wide, Anna, Naike, Lucy, Gloria, Dory, Daria, Katia, Samira) |
| Resa W50/W30 | corrette |
| Acqua | 471/473; 2 null (Naike Square 1040, sorgente `00,00`) |
| Peso | corretto |
| n | corretto |
| Pressione/temperatura | 5 o 8 bar / 110 °C, coerenti con le pagine |
| Codice | presente per 473/473 |
| Portata nominale | null per 473/473; il catalogo non pubblica una portata tabellare per queste famiglie |
| Attacchi | stringa generica `1/2" G`; il disegno mostra 2 attacchi + 1 sfiato, informazione non codificata |

**Nota:** il catalogo Range è fermo alla revisione 2025. Per alcune famiglie esistono schede 2026 (Alessandra CL, Laura CL, Rosy 70), ma il Range non è stato rigenerato con quelle revisioni.

### 4.4 Global — VIP, OSCAR, OSCAR TONDO (19 varianti)

**Fonti:** `00231_17116211450.pdf` (VIP, rev. `vipIT24`, p.2) e `00232_17447968780.pdf` (Oscar/Oscar Tondo, 2025, p.4).

**Confronto:** tutte le 19 righe di tabella, riga per riga.

| Campo | Esito |
|---|---|
| Altezza/interasse/profondità | corretti (VIP 440–890, Oscar 946–2046) |
| Passo 80 mm | corretto |
| Resa W50/W30 | corrette |
| Esponente n | corretto |
| Coefficiente Km | corretto per tutti e 19; è l'unico produttore che lo pubblica |
| Acqua/peso | corretti |
| Pressione/temperatura | 16 bar / 110 °C, coerenti con la scheda 2025 |
| Attacchi | `1"`, corretto |
| Conteggi elementi | VIP 2–12 per 800/700, 2–14 per 600/500/350; Oscar 2–10; coerenti col listino giugno 2026 |

**Osservazioni:**
- `code` null per 19/19, anche se il listino pubblica codici base (`VP080010..`, `OS080010..`, `OST080010..`).
- Le schede tecniche sono 2024/2025, mentre il listino Global 2026 esiste (`CatalogoIT-26.pdf`, 2026-03-13). Non è stato verificato se il 2026 cambi rese o pressione.
- Un catalogo Global storico (2012/ArchiExpo) riporta **6 bar** per Oscar; la scheda 2025 usata dall'app riporta **16 bar**. L'app segue la scheda 2025, ma la discrepanza tra revisioni va tenuta presente.
- Oscar e Oscar Tondo hanno dati termici identici nella tabella ufficiale; l'app li duplica correttamente.

### 4.5 Zehnder — 629 varianti, 59 famiglie

**Fonte:** listino tecnico 06/2026, 21 PDF; pagine citate 3–28.

**Confronto:** tutti i 629 prodotti hanno codice; per ciascuno i valori W50, W30, acqua, peso, n sono presenti nella riga del codice.

| Gruppo | Varianti | Esito |
|---|---:|---|
| Charleston 2–6 colonne | 156 | corretti; interasse H−58 (2 col) / H−66 (3–6), profondità 62/100/136/173/210; limiti batteria corretti |
| Charleston Turned | 15 | corretti; manca 1 codice (T2150/12) |
| Nova Easy verticale | 32 | corretti; W50/W30/acqua/peso/n da tabella; profondità 47/60/55/113(110) |
| Toga + Toga 50 mm | 47 + 23 | corretti; manca TG-180-043 |
| Zeno | 15 | corretti; pressione/temperatura da scheda |
| Klaro Spa | 3 | corretti |
| Subway | 9 | corretti; versione mista non modellata |
| Metropolitan Spa | 13 | corretti |
| Forma semplice/doppio | 15 + 7 | corretti |
| Sfera semplice/doppio | 9 + 7 | corretti; manca SFD-086-050 |
| Yucca semplice/doppio | 7 + 7 | corretti |
| Yucca Asym semplice/doppio | 9 + 9 | corretti |
| Fina Lean Bar | 9 | corretti |
| Kleo Easy (4 sottofamiglie) | 30 | **mancano 2 codici** (KLV-200-012/014) |
| Orbis Easy (4 sottofamiglie) | 23 | **mancano 5 codici** (ORV/ORVD/ORHD); peso ORVD-180-014 errato (8217,9 kg) |
| AX Easy (3 sottofamiglie) | 17 | **mancano 5 codici** (ZAV/ZAVD) |
| Kleo ritmato semplice/doppio | 8 + 8 | corretti |
| Orbis ritmato semplice/doppio | 8 + 8 | corretti |
| Jet-X (9 sottofamiglie) | 35 | **mancano 25 codici** del listino |
| Arteplano (4 sottofamiglie) | 25 | **mancano 11 codici** (5 semplici, 1 alettato, 5 doppi) |
| Excelsior semplice/doppio | 18 + 12 | corretti; N verticale, ma nota “interasse orizzontale” errata |
| Metropolitan verticale/orizzontale/Bar | 12 + 16 + 14 | corretti |
| Flow Form | 3 | **mancano 3 codici** della serie 190 |
| **Totale** | **629** | |

**Errore numerico:**
- `ORVD-180-014-S007-9016` (Orbis Easy verticale doppio, 1800×266): `weightKg = 8217.9` invece di **17,9 kg**. La cella del PDF è invasa da etichette di disegno (`8217,9` = “82” + “17,9”). È l'unico valore fuori scala nei 4.095 prodotti (rapporto peso/altezza 4,57 contro mediana 0,016 kg/mm).

**Errori di nota/etichetta:**
- Nova: `widthNote` dice “interasse orizzontale 3570”. **3570 è il codice di allacciamento**, non un interasse; la tabella p.4 riporta N = 312/383/455/526.
- Nova: `connections` vale `"3570; sfiato 1/4\""`; manca la parola “Allacciamento” e 3570 non è un diametro.
- Excelsior: `widthNote` dice “Interasse orizzontale”, ma N è **verticale** (560 per H600, 760 per H800); il disegno p.6 e la tabella lo confermano.
- `RADIATORS-EXTENDED.md` afferma che per i prodotti fissi `interaxisMm` è “a horizontal pipe connection, so it can exceed height”. È vero per molti scaldasalviette orizzontali, ma **falso** per Excelsior e Rosy Mirror (interasse verticale) e per Ardesia/Global/Charleston (interasse verticale). Il modello dati non distingue l'orientamento.

**Copertura completa del listino:**
- 178 codici bianchi 9016 del listino 06/2026 non sono nel catalogo:
  - **109** in famiglie non importate: Vitalo 32, Aura 23, Folio 18, Vision 12, Quaro 9, Ribbon 8, Roda 6, Archibald 1.
  - **69** in famiglie modellate: Jet-X 25, Nova orizzontale 16 (esclusione dichiarata), Arteplano 10, Orbis 5, AX 5, Flow Form 3, Kleo 2, Charleston Turned 1, Toga 1, Sfera 1.
- La causa prevalente è il **testo corrotto** del PDF: `zehnder_series.py` scarta le righe che non superano i controlli strutturali (commento riga 6: “Rows whose text layer is corrupted fail these checks and are skipped, never repaired by hand”). Il comportamento è prudente, ma il catalogo resta incompleto e i test sui soli conteggi (629) non lo rilevano.

### 4.6 Lazzarini — Sanremo, Garda, Empoli (63 varianti)

**Fonti:** 3 PDF `docga.plateforme-services.com` (Sanremo rev. 6 2021, Garda rev. 6 2023, Empoli rev. 4 2021).

**Confronto:** tutte le 63 righe, riga per riga.

| Campo | Esito |
|---|---|
| Altezza/larghezza/interasse | corretti |
| Resa W50/W30 | corretti; W60 verificato su 63/63; W42,5 pubblicato ma non memorizzato |
| Esponente n | corretto |
| Acqua/peso | corretti |
| Pressione/temperatura | Sanremo/Garda 10 bar, Empoli 4 bar; 90 °C per tutti; corretti |
| Attacchi | Sanremo 3×1/2", Garda 4×1/2", Empoli 6×1/2"; corretti |
| Codici | 63/63 presenti |

**Osservazioni:**
- Sanremo: `interaxis` = “pipe centre” di tabella (400–700 mm), corretto; profondità 40 mm è **schematica** (profilo collettore 40×30), dichiarata in `geometryNote`.
- Garda: profondità 35 mm dal collettore Ø35, dichiarata “published”; il disegno mostra distanze parete 80–90 mm, non un ingombro totale. Verificare se 35 mm è la profondità corpo o solo il collettore.
- Empoli: `interaxis` 600/750 mm è N1 di tabella; la scheda avverte “N1 = please add the interaxis of the valves (+90 mm)”. L'app non memorizza il +90 mm: chi installa deve aggiungerlo.
- Revisioni 2021/2023: il sito ufficiale attuale (`lazzariniradiatori.it/CLASSIC/SANREMO`) conferma le finiture standard RAL 9016, cromo, RAL 9005, VOV12; non è stato possibile verificare una scheda più recente della rev. 6 usata dall'app.
- Finiture: l'app copre bianco, cromato, antracite/nero; **non copre** le finiture minerali VOV e gli altri RAL della colour chart.

### 4.7 Chaffoteaux — nessun catalogo radiatori

- Nel manifest ci sono **9 documenti Chaffoteaux**, tutti riconducibili alla documentazione **pompe di calore** ARIANEXT/PIGMA.
- I due PDF locali:
  - `pdf40475-20220610115628-50dd1e10.pdf`, 10 pagine: **ARIANEXT PLUS M LINK R32**.
  - `pdf49969-20220517110607-c83e85bb.pdf`, 8 pagine: **ARIANEXT LITE M LINK R32**.
- `radiators.ts` non importa Chaffoteaux; `heat-pump-models.ts` sì. Nessuna scheda radiatore Chaffoteaux da verificare.

---

## 5. Tabella delle difformità

| # | Prodotto / campo | Valore app | Valore scheda | Fonte (pagina/URL) | Gravità |
|---|---|---|---|---|---|
| 1 | `Zehnder Orbis Easy verticale doppio ORVD-180-014-S007-9016` — `weightKg` | **8217,9 kg** | **17,9 kg** | Zehnder Listino Tecnico 06/2026, p.6, tab. “VERSIONE COLORATA DOPPIA”; `https://www.zehnder.it/download/40793b245fd84b70a3555976f7939880` | **Critica** |
| 2 | `Zehnder Nova Easy verticale ZNV/ZNVL/ZNVV/ZNVLV` — `widthNote` | “interasse orizzontale 3570” | N = 312/383/455/526 mm; **3570 è il codice di allacciamento** | Zehnder Listino 06/2026, p.4–5; `https://www.zehnder.it/download/95c6f47bc56841ea875caa1cd429643e` | Media |
| 3 | `Zehnder Nova Easy verticale` — `connections` | `"3570; sfiato 1/4\""` | “Allacciamento 3570”; sfiato 1/4" | ibidem, legenda p.4 | Bassa |
| 4 | `Zehnder Excelsior Easy verticale` — `widthNote` | “Interasse orizzontale” | N è **verticale**: 560 mm per H600, 760 mm per H800 | Zehnder Listino 06/2026, p.6, tab. E1060/E1080; `https://www.zehnder.it/download/a75f07c10ef342b6977420e8a583751a` | Media |
| 5 | `catalog-data/RADIATORS-EXTENDED.md` — affermazione sul modello dati | “fixed products … interaxisMm describes a horizontal pipe connection” | Falso per Excelsior e Rosy Mirror (interasse verticale) e per Ardesia/Global/Charleston (interasse verticale) | `RADIATORS-EXTENDED.md` righe 15–18; schede citate | Media |
| 6 | `Cordivari Range` — `connections` | `1/2" G` (per tutte le 473) | 2 attacchi 1/2" + 1 sfiato 1/2"; per le versioni centrali 50 mm il disegno mostra 3 attacchi | Catalogo Cordivari 2025, pp.55–107, disegni di famiglia | Bassa |
| 7 | `Cordivari Ardesia` — `code` | null per 135/135 | Composizione codice pubblicata (`AX 2 19 0207 D01 T01 A`) | Scheda Ardesia 2 col. 2025, p.1 | Media |
| 8 | `Global VIP/OSCAR/OSCAR TONDO` — `code` | null per 19/19 | Codici base pubblicati (`VP080010..`, `OS200010..`, `OST200010..`) | Listino Global giugno 2026, pp.2–4 | Media |
| 9 | `Cordivari Ardesia` — `sourceMetadata.documentRevision` | “2025 — scheda collegata dal sito ufficiale” | La scheda ha codice revisione `R25-2025` | Scheda Ardesia 2 col. 2025, intestazione | Bassa |
| 10 | `Global OSCAR` — `maxPressureBar` | 16 bar | Scheda 2025: 16 bar; catalogo storico 2012/ArchiExpo: 6 bar | `global-oscar-technical.pdf` p.4; catalogo storico Global | Bassa (conflitto di revisione) |
| 11 | `Lazzarini Sanremo/Garda/Empoli` — revisione | rev. 6 2021 / rev. 6 2023 / rev. 4 2021 | Il sito ufficiale pubblica la scheda corrente; non è stato possibile verificare una revisione successiva | `https://www.lazzariniradiatori.it/CLASSIC/SANREMO` | Bassa (da verificare) |
| 12 | `Cordivari Naike Square 1040×480` — `waterContentL` | null | La scheda stampa `00,00` (refuso PDF) | Catalogo Cordivari 2025, p.67 | Bassa (anomalia della fonte, app corretta) |
| 13 | `Zehnder Orbis` — testo PDF pp.6–7 | — | Celle con etichette di disegno (`8217,9`, `1175 54 605`, `1014 82532`, `1310 678 82 58,323`) che hanno causato righe scartate e un peso errato | Zehnder Listino 06/2026, pp.6–7 | Alta (causa radice) |

> La tabella non elenca come “errore” i valori derivati documentati (interassi `L−30`, `L−58`, `H−34`; acqua/peso per elemento × n; profondità schematiche): sono dichiarati in `widthNote`/`geometryNote` e non sono presentati come dati OEM.

L'errore di peso ORVD-180-014 è visualizzato in “Misure e dati dei radiatori” (`weightKg × elements`) e può far scartare o sovradimensionare staffe/trasporto; **non incide sul calcolo termico**, che usa W50/W30/n.

---

## 6. Varianti mancanti nelle famiglie Zehnder modellate

Conteggi ottenuti confrontando i codici delle tabelle ufficiali (e il listino Climanext 06/2026) con i codici presenti in `zehnder.json`.

| Famiglia | In app | In tabella | Mancanti | Esempi di codici mancanti | Fonte |
|---|---:|---:|---:|---|---|
| Charleston Turned semplice | 15 | 16 | 1 | `T2150/12-3580-9016` | Listino 06/2026 p.3 |
| Toga | 47 | 48 | 1 | `TG-180-043-S035-9016` | p.5 |
| Sfera doppio | 7 | 8 | 1 | `SFD-086-050-3570-9016` | p.5 |
| Kleo Easy verticale semplice | 8 | 10 | 2 | `KLV-200-012-S047-9016`, `KLV-200-014-S047-9016` | p.6 |
| Orbis Easy verticale semplice | 7 | 8 | 1 | `ORV-180-022-S007-9016` | p.6 |
| Orbis Easy verticale doppio | 7 | 8 | 1 | `ORVD-180-018-S007-9016` | p.6 |
| Orbis Easy orizzontale doppio | 3 | 6 | 3 | `ORHD-041-1000-S007-9016`, `ORHD-057-1000-S007-9016`, `ORHD-057-1400-S007-9016` | p.7 |
| AX Easy verticale semplice | 5 | 8 | 3 | `ZAV-180-010`, `ZAV-180-012`, `ZAV-200-012` | p.6 |
| AX Easy verticale doppio | 6 | 8 | 2 | `ZAVD-180-010`, `ZAVD-200-012` | p.6 |
| Arteplano verticale semplice | 3 | 8 | 5 | `ZVZA180-006`, `ZVZA200-004/006/008/010` | p.6 |
| Arteplano verticale semplice alettato | 7 | 8 | 1 | `ZVZLA200-009-3570-9016` | p.6 |
| Arteplano verticale doppio | 3 | 8 | 5 | `ZVZAD180-004/008/010`, `ZVZAD200-004/008` | p.7 |
| Flow Form | 3 | 6 | 3 | `FFZ-190-100/150/200-6290-9016` | p.3 |
| Jet-X (tutte le sottofamiglie) | 35 | 60 | 25 | `ZHX200-006-3570-9016`, `ZHLX200-008-3570-9016`, `ZVXD63-1000-1270-9016` | pp.4–9 |
| **Totale famiglie modellate** | **—** | **—** | **54** | | |

**Fuori dal conteggio, per scelta dichiarata:**
- **Nova Easy orizzontale**: 16 codici `ZNH-*` non importati; `RADIATORS-EXTENDED.md` dichiara “Custom M2M and horizontal Nova sizes are outside this bounded import”.
- **Famiglie Zehnder non importate**: Vitalo 32, Aura 23, Folio 18, Vision 12, Quaro 9, Ribbon 8, Roda 6, Archibald 1 = **109 codici bianchi 9016**.
- **Cordivari**: le varianti di finitura (RAL 9010, cromato, inox satinato, VOV, colori speciali) sono in gran parte assenti come prodotti separati; non è possibile contarle come “missing rows” senza decidere il modello commerciale.

---

## 7. Dati mancanti e fonti ufficiali

| Campo | Prodotti null | Cataloghi/famiglie | La scheda ufficiale lo pubblica? | Fonte / esito |
|---|---:|---|---|---|
| `code` | 2.352 | Ardesia 135, Global 19, Cordivari 2.198 (soprattutto famiglie verticali e Rosy 70) | Sì, in forma di composizione o codice base | Ardesia p.1; Global listino 2026 pp.2–4; schede Cordivari. **Da importare.** |
| `nominalFlowKgh` | 3.804 | tutti tranne Ardesia (135) e Charleston (156) | **No** per la maggior parte: le tabelle pubblicano solo q_ms su Charleston e “Portata nominale” su Ardesia; le altre schede non hanno colonna portata | Ardesia p.1; Charleston pp.6–28; Toga/Orbis/Kleo/AX/Arteplano/Flow Form/Lazzarini/Global: **non trovato** in tabella |
| `elementOutput30W` | 583 | Rosy 70 orizzontale/Tandem orizzontale | Pubblica solo **W30 per metro lineare**, non il totale del prodotto | Rosy 70 05.2026 p.2, colonna “RESA PER METRO LINEARE Watt ΔT=30 °C”; **valore totale non trovato** |
| `waterContentL` | 2 | Naike Square 1040×480 (normale e centrale 50) | Stampa `00,00`, valore non valido | Catalogo Cordivari 2025 p.67; **non trovato un valore valido** |
| `maxPressureBar` / `maxTemperatureC` | 15 / 15 | Charleston Turned semplice | La scheda p.3 non riporta pressione/temperatura; p.2 nemmeno | Zehnder Turned pp.2–3; **non trovato** |
| `coefficientKm` | 4.076 | tutti tranne Global | Solo Global pubblica Km; Cordivari/Lazzarini/Zehnder usano n | Global pp.2/4; Cordivari/Lazzarini/Zehnder: **non trovato** |
| `material` | 4.095 | tutti | Sì: acciaio al carbonio, alluminio, inox | Ardesia p.1; Global p.2; Zehnder schede; Lazzarini p.2. **Campo assente nello schema** |
| `finish` per prodotto | 4.095 | tutti | Sì: RAL, cromato, inox, VOV, colori speciali | `radiator-finishes.json` copre 19 famiglie; **73 famiglie senza mapping** |
| `pressureDrop` | 4.095 | tutti | Solo diagrammi, non tabelle; non convertibile senza lettura grafica | Ardesia p.1 (diagrammi); altre schede: **non trovato in forma tabellare** |
| `accessories` / `valves` | 4.095 | tutti | Sì: kit Kristal, valvole, copritubo, portasalviette, ecc. | Ardesia p.1–2; Global pp.2–4; Zehnder listini; Lazzarini p.2. **Non modellati** |
| `ΔT60` / `ΔT75` | — | tutti | ΔT60 pubblicato da Ardesia/Global/Lazzarini; ΔT75 **non pubblicato da nessuno** | Ardesia W60; Global tabella fino a 60; Lazzarini W60; ΔT75 = calcolo con n, non OEM |

### 7.1 Nota su ΔT 50/60/75

- Tutti i prodotti hanno `referenceDeltaTK = 50`.
- `elementOutputAtDeltaT` calcola `W50 × (ΔT/50)^n`, oppure `Km × ΔT^n` per Global.
- **ΔT60:** verificato su 135 Ardesia + 19 Global + 63 Lazzarini = 217 valori pubblicati; scarto max 1,1 W (arrotondamento Global Oscar 1800).
- **ΔT75:** nessuna scheda esaminata pubblica W75. I valori a ΔT75 visualizzati dall'app sono **calcolati**, non OEM. La formula è corretta, ma non va presentata come dato di scheda.

---

## 8. Finiture, accessori, configurazioni

### 8.1 Finiture

`catalog-data/generated/radiator-finishes.json` contiene 19 famiglie di finitura e 206 finiture. Su 177 famiglie prodotto:

- **104 famiglie** hanno un mapping (direttamente o per alias);
- **73 famiglie non hanno alcun mapping**, quindi il selettore finiture restituisce array vuoto.

Esempi di famiglie senza mapping:
- Global: `OSCAR TONDO` (OSCAR è mappato, TONDO no).
- Cordivari: Belen, Roberta, Lisa 22/25 cromato, tutte le inox (Alessandra, Elen, Giada, Laura, Leila, Sandy), Laura ottone/rame.
- Zehnder: Toga, Zeno, Subway, Metropolitan, Forma, Sfera, Yucca, Kleo, Orbis, AX, Jet-X, Arteplano, Excelsior, Flow Form e altre (in totale 50 famiglie Zehnder).

Questo è un difetto funzionale, non termico: la resa non cambia, ma l'utente non può selezionare la finitura documentata.

### 8.2 Accessori e valvole

Le schede pubblicano:
- Cordivari: kit Kristal Total Color, valvola termostatizzabile, copritubo, portasalviette, kit appendiabiti, fissaggi AX/AW.
- Global: mensole A001/A003/A004/A025/A027/A029, tappi A005/A006/A020, riduzioni A043/A046/A048, valvole A012/A039/A040/A050, portasalviette A201/A202/A207/A208, fiancate A061–A066.
- Zehnder: set valvole OV9 1"/5/4", testa termostatica, mensole, coperture laterali, sifoni, ecc.
- Lazzarini: kit fissaggi, valvola di sfiato, tappi ciechi, accessori Calla/Ibiscus.

L'app **non modella** questi codici né le configurazioni di allacciamento alternative. Le `connections` sono una stringa descrittiva, non un catalogo di configurazioni.

### 8.3 Configurazioni

- Numero colonne: presente per Ardesia e Charleston; null per tutti gli altri (3.804/4.095).
- Numero piastre/piastre radianti: non modellato.
- Versioni elettriche/miste/dual fuel: non modellate; le tabelle Zehnder Toga/Sfera/Subway/Metropolitan hanno colonna “Misto” (potenza elettrica), non importata.
- Versioni con attacchi centrali 50 mm: modellate come famiglie separate per Cordivari Range (`centrale 50 mm`), con `interaxisMm = 50`.
- Versioni con attacchi laterali/verticali/dal basso: non modellate.

---

## 9. Documenti assenti o non verificabili

| Documento | Stato | Nota |
|---|---|---|
| 102 PDF radiatori citati | **presenti tutti** | SHA-256 uguale al manifest e al file locale |
| Chaffoteaux `pdf40475...` | presente | ARIANEXT PLUS, pompa di calore, 10 pp. |
| Chaffoteaux `pdf49969...` | presente | ARIANEXT LITE, pompa di calore, 8 pp. |
| Altri 7 documenti Chaffoteaux del manifest | non locali, verificati via URL | ARIANEXT Compact, Compact S, Plus S, M Flex, M Hybrid, M Hybrid Universal, PIGMA Advance Hybrid: pompe di calore/ibride, **nessun radiatore** |
| Global `CatalogoIT-26.pdf` (2026) | non locale | il catalogo usa schede 2024/2025; aggiornamento non verificato |
| Lazzarini scheda corrente | non locale | usate rev. 2021/2023; il sito ufficiale conferma le finiture standard, non una revisione più recente |
| Cordivari cataloghi 2026 per Range | non locali | il Range usa il catalogo 2025 |
| Diagrammi perdita di carico | non verificabili in tabella | presenti come grafici in alcune schede; nessun valore numerico importabile senza lettura grafica |
| Disegni 3D/BIM | non verificati | solo Ardesia ha section 3D misurate in `radiator-sections.json`; gli altri usano profondità da tabella o schematiche |

**Nessun PDF citato è assente.** Non ci sono quindi “documenti mancanti” nel senso di fonti non reperibili; ci sono invece **famiglie/varianti non importate** e **revisioni non aggiornate**.

---

## 10. Raccomandazioni (in ordine di priorità)

1. **Correggere `ORVD-180-014-S007-9016`**: peso 17,9 kg. Aggiungere un controllo di plausibilità `weightKg` (es. < 250 kg o rapporto peso/altezza) nello schema o nell'importer, perché 8217,9 è passato.
2. **Rigenerare Zehnder con le righe corrotte risolte**: importare `ORVD-180-018`, `ORV-180-022`, `KLV-200-012/014`, `TG-180-043`, `SFD-086-050`, `ZAV/ZAVD` mancanti, `ORHD` mancanti, `FFZ-190`, `Arteplano` mancanti. Verificare visivamente le pagine 6–7 di Orbis/Kleo/AX/Arteplano e la p.5 di Toga.
3. **Aggiungere test di completezza per famiglia**, non solo il totale 629: per ogni famiglia, numero atteso di codici e confronto con la tabella. I test attuali (`[135,19,2776,473,629,63]`) passano anche con 54 righe mancanti.
4. **Distinguere l'orientamento dell'interasse**: aggiungere `interaxisOrientation: "vertical" | "horizontal"` (o due campi) e correggere `RADIATORS-EXTENDED.md`. Oggi lo stesso campo significa cose diverse per Ardesia, Rosy Mirror ed Excelsior.
5. **Popolare i codici ordine** per Ardesia, Global e famiglie Cordivari verticali; il dato è pubblicato o componibile.
6. **Aggiornare le revisioni**: Global 2026, Lazzarini corrente, Cordivari Range 2026; registrare la revisione esatta (es. `R25-2025`, non “2025 — scheda collegata”).
7. **Completare i mapping finiture** per le 73 famiglie; almeno Toga, Zeno, Subway, Metropolitan, Sfera, Yucca, Kleo, Orbis, AX, Jet-X, Arteplano, Excelsior, OSCAR TONDO.
8. **Aggiungere i campi mancanti** solo se servono alla UI: materiale, finitura di default, perdita di carico, accessori/valvole, versione mista. Non inventare valori: lasciare null con nota “non pubblicato”.
9. **Non presentare ΔT75 come dato OEM**: è calcolato. Etichettare chiaramente “calcolato con n” nella UI e nel dossier.
10. **Conservare le pagine PDF citate** (o un hash per pagina) per rendere ripetibile l'audit; oggi c'è lo SHA del documento, non della pagina.

---

## 11. Appendice — Fonti principali

### Cordivari

- Ardesia 2 col.: `https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-tubolare-Ardesia-2-colonne_R25-2025.pdf`, p.1, rev. R25-2025.
- Ardesia 3–6 col.: stesse URL con `3/4/5/6-colonne_05-2025.pdf`, p.1.
- Catalogo Range: `https://www.cordivari.it/wp-content/uploads/2023/10/Catalogo-Radiatori-e-Scaldasalviette-IT-2025.pdf`, pp.55–107, rev. 2025.
- Schede Comfort: 70 PDF citati in `cordivari-comfort.json` (2025–2026), in particolare:
  - Rosy 70 orizzontale 05.2026, p.2;
  - Rosy 70 Tandem orizzontale 05.2026, p.2;
  - Lisa 22 R44.2025, p.2;
  - Claudia 05-2025, p.2;
  - Tamara verticale N-8-2025, p.1;
  - Naike Square, catalogo 2025 p.67 (anomalia `00,00`).
- Sito prodotto Ardesia: `https://www.cordivari.it/prodotto/radiatore-tubolare-ardesia-2-colonne` (verificato: la scheda linkata è la R25-2025 usata dall'app).

### Global

- VIP: `https://www.globalradiatori.it/uploads/blog/00231_17116211450.pdf`, p.2, rev. `vipIT24`.
- Oscar/Oscar Tondo: `https://www.globalradiatori.it/uploads/blog/00232_17447968780.pdf`, p.4, rev. 2025.
- Listino 2026 (conteggi elementi): `catalog-data/sources/global-listino-2026.txt`, pp.2–4.
- Catalogo 2026 pubblico: `https://www.globalradiatori.it/download/CatalogoIT-26.pdf` (non usato dall'app).

### Zehnder

- Charleston: `https://www.zehnder.it/download/e80c0bebc9654d1ea2faa5304a36fc4c`, pp.6–28, listino 06/2026.
- Toga: `https://www.zehnder.it/download/177d3e4b8edd4d8fb9fec3e5a6c2b7e4`, pp.4–5.
- Kleo: `https://www.zehnder.it/download/2add8fa6f23d4ca3aa0f01f67f70c8a1`, pp.6–7.
- Orbis: `https://www.zehnder.it/download/40793b245fd84b70a3555976f7939880`, pp.6–7.
- AX: `https://www.zehnder.it/download/be80108b6d9845f1809d765587bc1254`, p.6.
- Arteplano: `https://www.zehnder.it/download/3a560e1642af45899ccf6c0022e0fb6f`, pp.6–7, 9.
- Flow Form: `https://www.zehnder.it/download/2ff9bdf5731447caa895958ea005f8ed`, p.3.
- Sfera: `https://www.zehnder.it/download/3b4d564867ab4c6eb962f50a9c65151c`, p.5.
- Excelsior: `https://www.zehnder.it/download/a75f07c10ef342b6977420e8a583751a`, pp.6–7.
- Jet-X: `https://www.zehnder.it/download/068ebfcd677a4efe9cb32a78d990c82d`, pp.4–9.
- Nova: `https://www.zehnder.it/download/95c6f47bc56841ea875caa1cd429643e`, pp.4–5.
- Listino Climanext (codici/prezzi): `catalog-data/sources/zehnder-climanext-listino.csv`.

### Lazzarini

- Sanremo: `https://docga.plateforme-services.com/api/download/variant_documents_5d77b642-bd28-4767-97e2-f5b1c210a8a0/i9j4Xef8em2500zJDfUxx-8YCi0v24OZ`, rev. 6 - 02-08-2021, pp.3–4.
- Garda: `https://docga.plateforme-services.com/api/download/variant_documents_2816a35c-5a49-46a0-81e2-7aee4bc61bf1/i9j4Xef8em2500zJDfUxx-8YCi0v24OZ`, rev. 6 - 22-11-2023, p.3.
- Empoli: `https://docga.plateforme-services.com/api/download/variant_documents_8101ed7b-720e-4de1-b70c-f82628f27d21/i9j4Xef8em2500zJDfUxx-8YCi0v24OZ`, rev. 4 - 27-04-2021, p.3.
- Sito ufficiale: `https://www.lazzariniradiatori.it/CLASSIC/SANREMO` (finiture standard RAL 9016, cromo, RAL 9005, VOV12).

### Chaffoteaux

- `catalog-data/sources/chaffoteaux/pdf40475-20220610115628-50dd1e10.pdf`, ARIANEXT PLUS, 10 pp.
- `catalog-data/sources/chaffoteaux/pdf49969-20220517110607-c83e85bb.pdf`, ARIANEXT LITE, 8 pp.
- Manifest: `https://www.chaffoteaux.it/themes/file_product/pdf40475-20220610115628.pdf`, `...pdf49969-20220517110607.pdf`.

---

## 12. Conclusione

I cataloghi radiatori sono **numericamente affidabili sul termico**: le 4.095 varianti hanno altezze, rese W50/W30, exponent e acqua coerenti con le righe delle schede; un peso è macroscopicamente errato (ORVD-180-014); i 217 valori W60 pubblicati coincidono entro 1,1 W; le formule ΔT dell'app sono corrette. Le difformità sono concentrate in:

1. **Un peso corrotto** (Orbis ORVD-180-014, 8217,9 kg invece di 17,9 kg).
2. **Completezza Zehnder**: almeno 54 righe di famiglie modellate mancanti, 178 codici del listino non importati, 109 in famiglie assenti.
3. **Metadati**: 2.352 codici ordine null, 3.804 portate null (non pubblicate), 73 famiglie senza finiture, materiale/Δp/accessori non modellati.
4. **Ambiguità dell'interasse** (verticale vs orizzontale) e note errate su Nova/Excelsior.
5. **Revisioni non aggiornate** (Global 2024/2025, Lazzarini 2021/2023, Cordivari Range 2025).

Nessuna modifica è stata apportata a cataloghi, codice o dati. Il report è l'unico artefatto prodotto.
