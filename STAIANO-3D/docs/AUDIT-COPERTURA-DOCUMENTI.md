# Audit di copertura dei documenti tecnici

**Data dell'audit:** 27 novembre 2026
**Ambito:** `catalog-data/sources-manifest.json`, `catalog-data/sources/`, `catalog-data/generated/*.json`, `src/domain/catalogs/*`, `docs/`, `README.md`.
**Tipo di lavoro:** sola verifica. Nessun catalogo, codice o dato è stato modificato; nessun commit è stato creato. Gli script di analisi sono in `.cache/` (cartella non versionata) e non fanno parte del repository.

L'audit verifica **copertura, provenienza, hash, revisioni e riferimenti incrociati**. Non ripete il confronto dei valori tecnici (potenze, portate, rese, ingombri), già oggetto degli altri report.

---

## 1. Sintesi

Il quadro è nel complesso solido: **tutti i 672 documenti del manifest esistono in locale e tutti i 672 hash SHA-256 corrispondono**. Non ci sono documenti citati e assenti dal manifest, né documenti del manifest privi di almeno una citazione. Il problema non è la copertura materiale, ma l'**allineamento del manifest ai cataloghi correnti** e la **qualità dei metadati**:

- **98 documenti** (95 Ecoclima + 3 Innova) sono citati **solo dagli snapshot storici** `*-history.json`, non dai cataloghi correnti. Sono tutti HTML; nessun PDF è in questa condizione.
- **95 URL Ecoclima** hanno più hash archived (196 documenti): la stessa pagina prodotto è stata acquisita più volte. Il manifest contiene tutte le versioni, comprese quelle superate.
- **137 citazioni correnti** (84 URL) hanno `documentRevision` che non è una revisione ma il titolo della pagina o l'etichetta "Download", spesso con ritorni a capo.
- **4.109 citazioni correnti** (25,6%) puntano a una pagina diversa da quella memorizzata nel manifest per lo stesso hash: il manifest può rappresentare una sola pagina per documento, mentre il catalogo ne usa molte.
- **195 file Ecoclima** hanno un suffisso esadecimale nel nome che sembra un hash ma **non è lo SHA-256 del contenuto**: è un ID di allegato del publisher. L'hash reale è comunque verificato.
- **7 URL prodotto La Nordica** reindirizzano oggi alla pagina di categoria, non al prodotto; **9 URL Chaffoteaux** non sono raggiungibili per certificato TLS scaduto; **7 URL Gree/Argo** non sono scaricabili con il `fetch` di Node, ma rispondono con `curl`.
- **13 linee prodotto Zehnder** hanno un listino 06/2026 archiviato ma **nessun modello nel catalogo**.

### Riepilogo numerico

| Voce | Valore | Note |
|---|---:|---|
| Documenti nel manifest | **672** | 672 SHA distinti, nessun duplicato di hash |
| `generatedAt` del manifest | 2026-11-20T09:30:49Z | precedente alle ultime rigenerazioni di `ecoclima.json` (26/11) e `ecoclima-prices.json` (27/11); l'insieme dei documenti è comunque invariato |
| File documentali locali (`sources` + `public`) | **6.102** | 5.920 SHA distinti; 1,217 GB nei file documentali, 1,99 GB nell'intera cartella `sources` |
| Documenti del manifest trovati in locale | **672 / 672** | 0 mancanti |
| Hash SHA-256 corrispondenti | **672 / 672** | 0 differenze |
| Copie locali multiple | **182 file in più** | 145 documenti del manifest hanno più di una copia |
| Documenti citati dai cataloghi correnti | **574** | 85,4% del manifest |
| Documenti citati solo dagli snapshot storici | **98** | 95 Ecoclima + 3 Innova; tutti HTML |
| Citazioni correnti | **16.019** | 17 cataloghi correnti |
| Citazioni negli snapshot storici | **82.246** | 8 file `*-history.json` |
| Citazioni totali | **98.265** | |
| Documenti del manifest per tipo | 192 PDF, 381 HTML, 98 XLSX, 1 JSON | tutti i 192 PDF sono correnti |
| Documenti correnti per tipo | 192 PDF, 283 HTML, 98 XLSX, 1 JSON | i 98 HTML storici sono l'unica differenza |
| URL univoci verificati in rete | **571** | 555 raggiungibili, 16 errori, 33 redirect |
| URL con più hash | **95** | 196 documenti: 95 storici + 101 correnti; tutti Ecoclima |
| Documenti con più pagine citate | **47** | il manifest ne memorizza una sola |
| Citazioni con pagina diversa dal manifest | **4.109** | 25,6% delle citazioni correnti |
| `documentRevision` null nei cataloghi correnti | **1.919** | 1.713 righe listino Ecoclima, 170 citazioni HTML stufe (169 prodotti), 25 famiglie Ecoclima, 9 famiglie commerciali, 2 citazioni PDF stufe |
| `documentRevision` non valida (titolo/"Download") | **137 citazioni / 84 URL** | 28 PDF con "Download", 95 HTML Ecoclima + 14 PDF HVAC con titoli di sezione |
| `page` null su fonte PDF | **12 citazioni / 10 documenti** | schede di famiglia Ecoclima |
| `retrievedAt` null | **3 citazioni** | EGS, EADD, LG round cassette |
| Campi obbligatori mancanti in `sourceMetadata` | **0** | su 98.265 citazioni |
| Pagine citate oltre il numero di pagine del PDF | **0** | su 7.233 citazioni PDF correnti |
| PDF illeggibili / con errori | **0** | 2 PDF LG hanno due byte NUL prima di `%PDF`, ma si leggono |
| File locali non citati | **5.272** | 4.895 JSON (4.812 in `sources` + 83 in `public`), 262 HTML, 94 PDF, 21 XLSX |
| PDF non citati | **94** | 62 derivati Ecoclima, 6 revisioni commerciali Ecoclima, 2 Ecoclima altro, 14 Zehnder, 4 splits, 2 HVAC, 1 Cordivari, 3 Global |
| Documenti usati solo dal listino prezzi | **107** | 98 XLSX + 9 HTML; non sono orfani, ma non hanno una scheda prodotto dedicata |

**Verdetto sintetico:** copertura materiale completa; provenienza verificabile per i PDF; criticità concentrate su (a) manifest alimentato anche dagli snapshot storici, (b) metadati Ecoclima non normalizzati, (c) fonti terze LG/Gree/Lazzarini, (d) URL La Nordica/Chaffoteaux non più raggiungibili, (e) 13 linee Zehnder archiviate ma non modellate.

---

## 2. Metodo e riproducibilità

1. **Manifest**: letto `catalog-data/sources-manifest.json` (versione 1, 672 voci, campi `sha256`, `manufacturer`, `sourceUrl`, `page`).
2. **File locali**: percorsi ricorsivi in `catalog-data/sources` e `public`, con estensioni `.pdf`, `.html`, `.htm`, `.json`, `.xlsx`, `.xls`. Hash SHA-256 calcolato sul contenuto, non sul nome.
3. **Citazioni**: scansione ricorsiva di tutti i `sourceMetadata` nei `catalog-data/generated/*.json`, esclusi `.staging.json`, `.previous.json`, `.report.json`. I file `*-history.json` sono stati classificati separatamente come snapshot storici.
4. **Confronto**: insieme degli hash del manifest vs insieme degli hash citati; confronto per SHA, URL, produttore e pagina; verifica dei campi obbligatori.
5. **Provenienza PDF**: `pypdf` 6.21.1 per numero pagine, prima pagina e leggibilità; controllo che `page` non superi il numero di pagine; controllo dei magic bytes.
6. **Rete**: 571 URL univoci del manifest verificati il 27/11/2026 con `fetch` (Range `bytes=0-0`, timeout 25 s, 10 richieste parallele), più `curl` di controllo sui casi falliti.
7. **Verifica ufficiale del manifest**: `npm run catalog:sources:check` → `manifest aggiornato (672 documenti)`.
8. **Report web**: solo URL ufficiali o pagine ufficiali dei produttori, con data `Last-Modified` o data esplicita della pagina. Nessun URL o hash è inventato.

**Limiti dichiarati:** non è stata fatta OCR; non è stata verificata semanticamente la corrispondenza fra ogni pagina citata e ogni modello (sarebbe un controllo di valore, già coperto dagli altri report). Il controllo pagina-modello è limitato a: pagina esistente, pagina entro il numero di pagine, tipo di file coerente, URL/produttore coerenti.

---

## 3. Inventario per produttore

Le colonne PDF/HTML/XLSX/JSON contano i **documenti del manifest** (non le citazioni). "Solo storico" = documenti del manifest non citati da alcun catalogo corrente. I nomi host sono i documenti correnti distinti, non le citazioni.

| Produttore | Doc manifest | Doc correnti | Solo storico | PDF | HTML | XLSX | JSON | Host correnti (documenti) |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Ecoclima | 316 | 221 | 95 | 19 | 199 | 98 | 0 | www.ecoclima.com (221) |
| La Nordica Extraflame | 113 | 113 | 0 | 1 | 111 | 0 | 1 | www.lanordica-extraflame.com (112), storage.onpage.it (1) |
| Cordivari | 76 | 76 | 0 | 76 | 0 | 0 | 0 | www.cordivari.it (76) |
| Ravelli | 61 | 61 | 0 | 2 | 59 | 0 | 0 | ita.ravelligroup.it (61) |
| LG | 35 | 35 | 0 | 29 | 6 | 0 | 0 | www.climanext.net (27), www.lg.com (8) |
| Zehnder | 21 | 21 | 0 | 21 | 0 | 0 | 0 | www.zehnder.it (21) |
| Innova | 10 | 7 | 3 | 4 | 6 | 0 | 0 | rep.innova.it (4), www.innova.it (3) |
| Chaffoteaux | 9 | 9 | 0 | 9 | 0 | 0 | 0 | www.chaffoteaux.it (9) |
| Gree | 9 | 9 | 0 | 9 | 0 | 0 | 0 | service.argoonline.it (7), gree-bulgaria.com (1), gree.gr (1) |
| Daikin | 8 | 8 | 0 | 8 | 0 | 0 | 0 | www.daikin.es (5), www.daikin.it (3) |
| Mitsubishi Electric | 6 | 6 | 0 | 6 | 0 | 0 | 0 | library.mitsubishielectric.co.uk (3), climatizzazione.mitsubishielectric.it (3) |
| Lazzarini | 3 | 3 | 0 | 3 | 0 | 0 | 0 | docga.plateforme-services.com (3) |
| Aermec | 2 | 2 | 0 | 2 | 0 | 0 | 0 | www.aermec.com (2) |
| Global | 2 | 2 | 0 | 2 | 0 | 0 | 0 | www.globalradiatori.it (2) |
| Olimpia Splendid | 1 | 1 | 0 | 1 | 0 | 0 | 0 | www.olimpiasplendid.it (1) |

**Osservazioni:**

- **Ecoclima** è il produttore con più documenti (316/672, 47,0%) e con più documenti correnti (221/574, 38,5%). Il 30,1% dei suoi documenti (95/316) è costituito da vecchi snapshot HTML.
- **La Nordica Extraflame** ha 113 documenti correnti: 111 pagine HTML, 1 PDF (Isetta CC.165) e 1 JSON (articolo API Isetta). È il secondo produttore per numero di documenti, ma quasi tutto è provenienza HTML.
- **Cordivari** ha 76 PDF correnti, tutti schede tecniche o cataloghi; nessun documento storico.
- **LG** ha 35 documenti correnti, di cui **27 da `climanext.net`** (distributore) e 8 da `lg.com`. La fonte primaria non è la maggioranza.
- **Gree** ha 9 documenti correnti: 7 da `service.argoonline.it` (portale del distributore Argo), 1 da `gree.gr`, 1 da `gree-bulgaria.com`.
- **Lazzarini** ha 3 documenti, tutti da `docga.plateforme-services.com` (portale dealer), nessuno da un dominio Lazzarini.
- **La Nordica** ha 1 documento su `storage.onpage.it` (CDN), gli altri 112 sul dominio ufficiale.
- **Daikin** ha 5 disegni tecnici da `daikin.es` (sito ufficiale spagnolo) e 3 documenti da `daikin.it`.
- **Innova** ha 4 PDF da `rep.innova.it` e 3 HTML da `www.innova.it`; i 3 documenti storici sono pagine AirLeaf superate dal catalogo PDF 2026.

---

## 4. Copertura, hash e riferimenti incrociati

### 4.1 Documenti mancanti localmente

**Nessuno.** Tutti i 672 SHA del manifest sono presenti in `catalog-data/sources` (o `public`) e il contenuto ha lo stesso hash. `npm run catalog:sources:missing` risponde `Documenti attesi: 672 · archiviati: 672 · mancanti: 0`; `npm run catalog:sources:check` conferma l'allineamento del manifest ai cataloghi generati.

### 4.2 Hash: nessuna differenza di contenuto, ma 195 nomi fuorvianti

Il confronto contenuto → SHA-256 dà **672/672 corrispondenze**. Non ci sono file corrotti, sostituiti o di revisione diversa rispetto al manifest.

C'è però un problema di **convenzione dei nomi**: 223 documenti del manifest hanno un suffisso `-<8 esadecimali>` nel nome, e per **195 di essi il suffisso non è il prefisso dello SHA-256**. Sono tutti Ecoclima. Il suffisso è un ID di allegato del publisher (es. `complete-edls-42ab2d1f-1.pdf` ha SHA `7f043fc1…`, non `42ab2d1f…`). I 28 file che invece corrispondono sono quelli con nome generato dal vero hash (tipicamente tramite `catalog:sources:fetch`).

Impatto:

- La verifica del contenuto resta valida (il manifest contiene lo SHA reale).
- Un lettore che tratta il suffisso come hash ottiene un falso negativo.
- `archivedDocument()` cerca i file per prefisso SHA nel nome: se il percorso legacy non esiste, un documento Ecoclima con nome-ID non viene trovato anche se è presente. Oggi i percorsi legacy coprono i casi d'uso, ma è un rischio latente.

**Azione consigliata:** rinominare i file Ecoclima con il vero `sha8`, oppure documentare in `catalog-data/README.md` che il suffisso è un ID di allegato e non un hash.

### 4.3 Documenti citati ma assenti dal manifest

**Nessuno.** Tutti i `sourceMetadata` dei cataloghi generati sono rappresentati nel manifest (0 hash citati e non presenti). Anche i riferimenti documentali in `docs/machine-plenum-sources.md` (Mitsubishi 4173, Gree U-Match) e i disegni Daikin FBA sono nel manifest.

### 4.4 Documenti del manifest non citati dai cataloghi correnti: 98

Sono **98 documenti HTML** citati solo dagli snapshot storici: 95 da `ecoclima-history.json` e 3 da snapshot Innova. Non sono documenti mancanti: sono **versioni superate** di pagine ancora citate nella versione corrente, tranne le 3 pagine Innova che non hanno più un corrispettivo corrente.

- 95 Ecoclima: ogni URL ha un documento corrente con hash diverso; il vecchio hash resta nel manifest per via dello snapshot storico.
- 3 Innova: `airleaf-sl`, `airleaf-sli`, `airleaf-sls`; il catalogo corrente usa il PDF `INNOVA_CATALOGO AIRLEAF_2026`.

**Azione consigliata:** escludere i file `*-history.json` dalla generazione del manifest (o separare `documents` da `historicalDocuments`). Il manifest scenderebbe a **574 documenti**, tutti correnti, senza perdere alcun PDF. In alternativa, marcare i 98 come `historical: true` e non richiederli all'avvio dell'EXE.

Tabella completa in **Appendice A**.

### 4.5 URL con più revisioni: 95 URL, 196 documenti

Tutte le 95 URL sono Ecoclima. In 95 casi esiste un hash storico e uno corrente; in 6 casi esistono due hash correnti per la stessa URL (pagine acquisite in momenti diversi). Il manifest contiene entrambi, ma `catalog:sources:fetch` non può scaricare due revisioni dalla stessa URL: la seconda verrebbe rifiutata dal controllo SHA.

Esempi (l'asterisco indica un hash presente solo negli snapshot storici):

| URL | Hash (primi 8) | Documenti |
|---|---|---:|
| https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/eblf-bocchette-lineari-a-barre-orizzontali-fisse-senza-cornice | 0d67f427*, 275ebb90, d16e43cb | 3 |
| https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edls-edlsb-diffusori-lineari-multiferitoia-a-scomparsa | 1635a555, 8e85e9dc*, fada7a4e | 3 |
| https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egq-griglie-a-maglia-quadra | 2a45ae8b, 71958c35*, 75fe08f6 | 3 |
| https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/eadd-diffusore-daria-in-abs | 63d56f28, ecb91b0e*, f811f60b | 3 |
| https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egs-griglie-stampate-di-aspirazione | 7667789a, 9c60aecc, a118d79a* | 3 |
| https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egq-push-griglia-di-ripresa-a-maglia-quadra-13x13-mm-con-filtro | ad9ebf04, ec21b349, fa6fa036* | 3 |
| https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/ede2-ede2r-diffusori-a-getto-elicoidale-regolabile | 00be8ed8*, 1fba0c6f | 2 |
| https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/ears-pn-raccordo-per-attraversamento-solaio | 01c637b2, d93f7e2a* | 2 |
| https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edflb-fl-diffusori-lineari-di-ripresa-a-feritoie-con-filtro | 047171db, 73eade75* | 2 |
| https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/ega-one-griglia-per-plenum-one-box | 048889aa, 5df95c5a* | 2 |
| https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egf-push-griglia-forellinata-con-filtro | 04b8096a, 6b1769af* | 2 |
| https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/ebv-bocchette-di-mandata-in-acciaio-passo-20-mm | 06480bb0, 3ec56882* | 2 |
| https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/eag-inox-griglia-con-protezione-antipioggia | 0927e093, 9a93ffb7* | 2 |
| https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edqf3-diffusori-quadrati-forellinati | 0a50cb36, 1d73fdbe* | 2 |
| https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edmp-c-diffusori-a-microugelli-orientabili-per-canali-circolari | 0cf31a23, f61f4b07* | 2 |
| https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/ede5-diffusori-a-getto-elicoidale-regolabile | 0d208813, e2e62195* | 2 |
| https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/ebcv-bocchette-di-mandata-per-canali-circolari | 12992d25*, 519ecb46 | 2 |
| https://www.ecoclima.com/catalogo-generale/diffusione/griglie/ega-1-4-griglie-di-ripresa-in-alluminio-passo-25-mm-con-filtro | 135ce4ef, 8de8603d* | 2 |
| https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/eagf-griglia-forellinata | 14d73386, 2948c5ab* | 2 |
| https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egz100-griglie-di-ripresa-in-acciaio-passo-100-mm | 16c76ab3, 6a689cd0* | 2 |

**Azione consigliata:** conservare le revisioni storiche solo come archivio locale, non nel manifest operativo; per le 6 URL con due hash correnti, tenere quello effettivamente citato dal catalogo corrente e spostare l'altro in `revisions/`.

### 4.6 Documenti locali non citati: 5.272

| Categoria | File | Note |
|---|---:|---|
| JSON di estrazione in `sources` | 4.812 | 4.674 tabelle/pagine + 138 `*.pages.json`; materiale di lavoro, non documenti |
| HTML | 262 | 177 snapshot storici stufe, 59 Ecoclima, 5 splits, 5 heat-pumps, 16 vari |
| PDF | 94 | vedi Appendice B |
| XLSX | 21 | listini commerciali Ecoclima non citati |
| JSON in `public` | 83 | snapshot `catalog-history` e manifest immagini; fuori ambito documenti |

I **94 PDF non citati** si dividono così:

- **62 derivati Ecoclima** `complete-*`: estratti o varianti di documenti già citati; non sono schede mancanti.
- **6 revisioni commerciali Ecoclima** in `ecoclima-commercial-official/` e `revisions/`: archivio storico.
- **2 Ecoclima altro**: `EGQ-0.pdf` e `EGQ-5aa04e92-0.pdf`, varianti della scheda EGQ-PUSH.
- **14 Zehnder**: 13 linee prodotto con listino 06/2026 + 1 listino finiture 04/2024. **Qui c'è la vera lacuna di copertura** (vedi §6).
- **4 splits**: 2 manuali di servizio Mitsubishi AY, 1 guida DX Mitsubishi 2025, 1 scheda Gree PULAR 2025 (superata dalla brochure 2026).
- **2 HVAC**: catalogo Gree EU e manuale di servizio Gree U-Match (documenti generali, non citati).
- **1 Cordivari**: `cordivari-accessory-finishes.pdf` (finiture/accessori, non è una scheda prodotto).
- **3 Global**: listino giugno 2026 + 2 certificati.

### 4.7 Documenti usati solo dal listino prezzi: 107

Sono 98 XLSX e 9 HTML citati solo da `ecoclima-prices.json`, non da una scheda prodotto. Non sono orfani: rappresentano i listini scaricati per famiglia. Tuttavia non hanno un collegamento diretto a un modello, e la loro revisione è spesso null (1.713 citazioni). Il catalogo `ecoclima-prices.json` ha però una revisione globale `15-2026`, che non viene ripetuta nelle singole righe.

### 4.8 Tabella riepilogativa dei documenti non allineati

| Categoria | Produttore | Documenti | URL / pagina | Stato | Azione consigliata |
|---|---|---:|---|---|---|
| Solo snapshot storici | Ecoclima | 95 | URL in Appendice A; pagina `null` | hash vecchio non citato dai cataloghi correnti | escludere `*-history.json` dal manifest o marcare `historical` |
| Solo snapshot storici | Innova | 3 | `airleaf-sl`, `airleaf-sli`, `airleaf-sls`; pagina `null` | superati dal catalogo PDF 2026 | archiviare come storici |
| URL non più prodotto | La Nordica | 7 | URL in §7.2; pagina `null` | 200 -> pagina di categoria | aggiornare l'URL o marcare archiviato |
| TLS scaduto | Chaffoteaux | 9 | PDF 2022; pagine 4–5 | non scaricabile con verifica TLS | copia locale, contattare il produttore, `availability: archived` |
| `fetch` Node fallito | Gree/Argo | 7 | PDF Argo; pagine varie | `curl` 200, `fetch` KO | fallback o URL alternativo |
| Più revisioni stessa URL | Ecoclima | 95 URL / 196 doc | pagine varie | manifest con vecchi e nuovi hash | separare gli storici; una sola revisione corrente per URL |
| Suffisso nome ≠ SHA | Ecoclima | 195 | file locali; pagine varie | hash contenuto OK, nome fuorviante | rinominare con `sha8` o documentare |
| Revisione non valida | Ecoclima, HVAC | 137 cit. / 84 URL | pagine varie | titolo pagina o "Download" | normalizzare `documentRevision` |
| Più pagine per documento | tutti | 47 doc | pagine varie | manifest con una sola pagina | aggiungere `pages` o non usare `page` del manifest |
| Scheda senza modello | Zehnder | 13 linee / 14 PDF | pagine varie | listino 06/2026 non citato | aggiungere modelli o dichiarare fuori ambito |
| PDF non citati | vari | 94 | Appendice B | non usati | valutare caso per caso |
| Listino non citato | Global | 1 | 32 pagine | giugno 2026 | aggiungere come fonte prezzi |

---

## 5. Metadati dei cataloghi

La tabella conta le **citazioni**, non i modelli. Un modello può avere più `sourceMetadata` (famiglia + supporting source). I cataloghi storici sono esclusi.

| Catalogo | Citazioni | Doc distinti | Rev. null | Pagina null | PDF senza pagina | `retrievedAt` null |
|---|---:|---:|---:|---:|---:|---:|
| cordivari-comfort.json | 2776 | 70 | 0 | 0 | 0 | 0 |
| cordivari-range.json | 473 | 1 | 0 | 0 | 0 | 0 |
| cordivari.json | 135 | 5 | 0 | 0 | 0 | 0 |
| ecoclima-commercial.json | 9 | 9 | 9 | 9 | 0 | 0 |
| ecoclima-prices.json | 8488 | 151 | 1713 | 8458 | 0 | 0 |
| ecoclima.json | 148 | 104 | 25 | 132 | 12 | 2 |
| fan-coils.json | 154 | 10 | 0 | 8 | 0 | 0 |
| flexible-ducts.json | 1 | 1 | 0 | 0 | 0 | 0 |
| global.json | 19 | 2 | 0 | 0 | 0 | 0 |
| heat-pumps.json | 157 | 27 | 0 | 0 | 0 | 0 |
| hvac.json | 42 | 10 | 0 | 0 | 0 | 0 |
| lazzarini.json | 63 | 3 | 0 | 0 | 0 | 0 |
| split-series-presentation.json | 26 | 12 | 0 | 2 | 0 | 0 |
| splits.json | 2699 | 32 | 0 | 18 | 0 | 1 |
| stoves-technical.json | 175 | 174 | 172 | 171 | 0 | 0 |
| vrv.json | 25 | 1 | 0 | 0 | 0 | 0 |
| zehnder.json | 629 | 21 | 0 | 0 | 0 | 0 |

### 5.1 Campi obbligatori

Su 98.265 citazioni totali (16.019 correnti), **nessun `sourceMetadata` manca di `manufacturer`, `sourceUrl`, `sourceType`, `documentRevision`, `retrievedAt`, `importedAt`, `sha256` o `page`**. I null sono ammessi dallo schema Zod per revisione, recupero e pagina. Non ci sono URL non valide, hash di lunghezza errata o produttori vuoti.

### 5.2 Revisioni non normalizzate (137 citazioni / 84 URL)

È il difetto di metadati più evidente. In `ecoclima.json` (123 citazioni) e `hvac.json` (14 citazioni) `documentRevision` contiene:

- **28 citazioni PDF** con il testo `… Download` (es. `Scheda tecnica EDLS-EDLSB rev 3-2025 IT Download`);
- **95 citazioni HTML Ecoclima** con il titolo della pagina e ritorni a capo (es. `EBA \n Bocchette di mandata in alluminio passo 20 mm`);
- **14 citazioni PDF HVAC** con titoli di sezione (es. `PEAD-M35/50/… DIMENSIONS; D(Duct), 178(Duct), 15; …`).

La revisione vera è spesso nel nome del file o nella prima pagina del PDF (`AGGIORNAMENTO 01/2023`, `Listino 06/2026`, `SCHEDA TECNICA [2025_11]`), non nel campo. **Azione:** derivare `documentRevision` dal nome file/intestazione PDF, non dal testo dell'ancora HTML; eliminare `Download` e i ritorni a capo.

### 5.3 Revisione nulla (1.919 citazioni)

- **1.713** righe di `ecoclima-prices.json` (listino prezzi HTML): la revisione è nota solo a livello di catalogo (`15-2026`).
- **169** prodotti stufe con scheda HTML (La Nordica/Ravelli), 170 citazioni HTML perché una scheda è citata due volte: `documentRevision` null. È accettabile per una pagina web, ma manca un'etichetta di versione o una data di consultazione (il `retrievedAt` c'è).
- **25** famiglie Ecoclima con fonte HTML.
- **9** famiglie `ecoclima-commercial.json` (listino HTML).
- **2** citazioni PDF stufe (la stessa scheda Isetta citata due volte).

### 5.4 Pagina nulla su PDF (12 citazioni / 10 documenti)

Sono schede di famiglia Ecoclima: EDLS, EBLF, ETA, EGQ, EVVMC, EBL, EBLR, EBLS, EDE1, EDE2. La pagina non è indispensabile per una scheda di famiglia, ma la citazione perde il riferimento puntuale. **Azione:** se il PDF ha una pagina di dati, valorizzarla; altrimenti documentare `page: null` come scelta.

### 5.5 `retrievedAt` null (3 citazioni)

- `ecoclima.json`, famiglia **EGS** (HTML);
- `ecoclima.json`, famiglia **EADD** (HTML);
- `splits.json`, **LG round cassette UT36F NY0** (PDF LG).

### 5.6 Una pagina per documento vs molte pagine citate

Il manifest memorizza **una sola pagina per SHA**. Nei cataloghi correnti:

- **47 documenti** sono citati su più pagine;
- **4.109 citazioni** (25,6%) indicano una pagina diversa da quella del manifest.

I casi maggiori (tabella completa in Appendice C):

| Produttore | Documento | Pagine citate | Pagina nel manifest | Elenco pagine |
|---|---|---:|---:|---|
| Mitsubishi Electric | https://library.mitsubishielectric.co.uk/pdf/download_full/1050 | 44 | 57 | 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 49, 50, 51, 52, 53, 54, 55, 57 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/Catalogo-Radiatori-e-Scaldasalviette-IT-2025.pdf | 19 | 107 | 55, 57, 61, 63, 65, 67, 69, 71, 75, 77, 81, 83, 89, 91, 93, 95, 99, 105, 107 |
| Daikin | https://www.daikin.it/content/dam/DACI-Internet/Download/residenziale/20251117%20Tabelle%20di%20Combinazione%202025_%2017-11.pdf | 18 | 31 | 5, 6, 7, 8, 10, 12, 14, 15, 18, 19, 20, 21, 26, 27, 28, 29, 30, 31 |
| Daikin | https://www.daikin.it/content/dam/DACI-Internet/Download/catalogo-generale-2025/202501%20Catalogo%20Residenziale%2020250429.pdf | 17 | 117 | 47, 49, 51, 54, 55, 57, 90, 107, 108, 111, 117, 137, 160, 166, 174, 190, 193 |
| Mitsubishi Electric | https://library.mitsubishielectric.co.uk/pdf/download_full/5518 | 7 | 49 | 48, 49, 50, 51, 53, 54, 55 |
| LG | https://www.lg.com/gr/business/download/airsolution/Multi_Split_Leaflet%5B20210524_181956643%5D.pdf | 7 | 16 | 9, 10, 11, 12, 13, 14, 16 |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SCP/Free_Match_UE_scheda_prodotto_2026.pdf | 7 | 15 | 7, 8, 9, 11, 13, 15, 17 |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SCP/GREE_Brochure_VersatiV_2025.pdf | 6 | 20 | 8, 10, 12, 14, 16, 20 |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SER/service%20manual%20for%20new%20free%20match%2014-28K_rev01.pdf | 5 | 8 | 4, 5, 6, 7, 8 |
| Zehnder | https://www.zehnder.it/download/e80c0bebc9654d1ea2faa5304a36fc4c | 5 | 28 | 6, 12, 18, 24, 28 |

Non è un errore: il manifest è un elenco di documenti, non di riferimenti puntuali. Ma se il manifest viene usato per rispondere a una scheda, la pagina è insufficiente. **Azione:** aggiungere un array `pages` (o lasciare la pagina solo nel catalogo) e non trattare `page` del manifest come riferimento canonico.

### 5.7 Controlli di integrità PDF

- **7.233 citazioni PDF correnti**, 192 PDF distinti: **0 pagine oltre il numero di pagine**, **0 PDF illeggibili**.
- Due PDF LG (`lg-round.pdf`, `lg-multi.pdf`) hanno due byte NUL prima di `%PDF`; `pypdf` li legge correttamente (6 e 34 pagine). Non è un errore, ma il magic byte non è pulito.
- Il file JSON `nordica-isetta-cc165-article.json` non è un PDF: è un articolo API, correttamente citato come `json`.
- Nessun `sourceType` è incoerente con l'estensione reale del file: 7.233 `pdf→pdf`, 3.555 `html→html`, 5.230 `excel→xlsx`, 1 `json→json`.

---

## 6. Modelli e schede

### 6.1 Modelli senza alcuna fonte

**Nessuno.** Tutti gli oggetti con `id`/`model` nei cataloghi correnti hanno un `sourceMetadata` proprio o ereditato dalla famiglia. Non ci sono modelli privi di URL, hash o produttore.

Fanno eccezione, per progetto, due cataloghi derivati:

- `models3d.json`: 18 modelli 3D con `sourceUrl`/`sourceSha256` del file OBJ/GLB, non con `sourceMetadata` documentale. Non sono schede tecniche.
- `radiator-finishes.json`: 19 famiglie con fotografie/finiture, non schede tecniche.

### 6.2 Modelli con sola pagina HTML (nessuna scheda PDF)

| Catalogo / gruppo | Modelli o entità | Fonte | Nota |
|---|---:|---|---|
| `stoves-technical.json` | 169 prodotti | pagine HTML La Nordica/Ravelli | 1 solo prodotto ha PDF (Isetta CC.165); 169 su 170 sono solo HTML |
| `ecoclima.json` | 100 famiglie | pagine HTML Ecoclima | 19 famiglie HTML hanno anche un PDF di supporto; 8 famiglie hanno PDF primario |
| `fan-coils.json` | 8 prodotti | pagine HTML Innova Filomuro | nessun PDF di supporto nel catalogo |
| `splits.json` | 12 unità LG | pagine HTML `lg.com/it` | 6 interne + 6 esterne; nessun PDF di supporto |
| `ecoclima-commercial.json` | 9 famiglie | pagine HTML listino | nessuna revisione |
| `innova` storico | 3 pagine | HTML AirLeaf SL/SLI/SLS | superate dal catalogo PDF 2026 |

In totale, **298 entità correnti** (senza contare le 3.556 varianti Ecoclima che ereditano la famiglia) hanno solo una pagina HTML come fonte. Non è un errore formale: la pagina è una fonte valida e archiviata. È però una **tracciabilità più debole**: manca una revisione, manca una pagina, e il documento può cambiare senza che l'hash del PDF lo segnali.

### 6.3 Schede presenti ma senza modello

1. **98 documenti storici** (Appendice A): nessun modello corrente li usa.
2. **13 linee Zehnder** con listino 06/2026 archiviato ma nessun prodotto in `zehnder.json`:

| Linea | File | Revisione | MB |
|---|---|---|---:|
| alban | `sources\zehnder-alban.pdf` | Listino 06/2026 | 1.6 |
| archibald | `sources\zehnder-archibald.pdf` | Listino 06/2026 | 1.3 |
| aura | `sources\zehnder-aura.pdf` | Listino 06/2026 | 2.0 |
| chime | `sources\zehnder-chime.pdf` | Listino 06/2026 | 1.0 |
| foliobelt | `sources\zehnder-foliobelt.pdf` | Listino 06/2026 | 3.1 |
| foliohybrid | `sources\zehnder-foliohybrid.pdf` | Listino 06/2026 | 1.6 |
| pera | `sources\zehnder-pera.pdf` | Listino 06/2026 | 2.7 |
| quaro | `sources\zehnder-quaro.pdf` | Listino 06/2026 | 5.6 |
| ribbon | `sources\zehnder-ribbon.pdf` | Listino 06/2026 | 5.2 |
| rodatwist | `sources\zehnder-rodatwist.pdf` | Listino 06/2026 | 2.7 |
| tetris | `sources\zehnder-tetris.pdf` | Listino 06/2026 | 2.4 |
| Accessori/valvole (finitura) | `sources\zehnder-valve-finishes.pdf` | Listino 04/2024 | 1.9 |
| vitalobar | `sources\zehnder-vitalobar.pdf` | Listino 06/2026 | 1.7 |
| vitalospa | `sources\zehnder-vitalospa.pdf` | Listino 06/2026 | 0.9 |

Il quattordicesimo PDF, `zehnder-valve-finishes.pdf`, è un listino finiture/valvole 04/2024, non una linea prodotto.

Le 13 linee sono: Alban, Archibald, Aura, Chime, Foliobelt, Foliohybrid, Pera, Quaro, Ribbon, Rodatwist, Tetris, Vitalobar, Vitalospa. `zehnder.json` copre 59 famiglie e 629 prodotti, ma non queste. **Azione:** aggiungerle al catalogo (con prezzi/dimensioni) oppure dichiararle fuori ambito in modo esplicito; oggi sono documenti ufficiali presenti e non sfruttati.

3. **64 PDF Ecoclima derivati** (`complete-*`) e **6 revisioni commerciali**: non hanno un modello corrente, ma sono materiale di acquisizione o archivio storico.
4. **4 PDF splits** (manuali di servizio Mitsubishi AY, guida DX, scheda Gree PULAR 2025): documenti generali o superati, non collegati a un modello.
5. **2 PDF HVAC** (catalogo Gree EU, manuale di servizio U-Match): documenti generali.
6. **1 PDF Cordivari** (finiture/accessori) e **3 PDF Global** (listino giugno 2026 + certificati): non sono schede modello.

### 6.4 Densità di copertura

| Catalogo | Prodotti / varianti | Documenti distinti | Prodotti per documento |
|---|---:|---:|---:|
| `cordivari-comfort.json` | 2.776 | 70 | 39,7 |
| `cordivari-range.json` | 473 | 1 | 473,0 |
| `cordivari.json` | 135 | 5 | 27,0 |
| `zehnder.json` | 629 | 21 | 30,0 |
| `ecoclima.json` | 3.556 varianti (127 famiglie) | 104 | 34,2 |
| `global.json` | 19 | 2 | 9,5 |
| `lazzarini.json` | 63 | 3 | 21,0 |
| `vrv.json` | 25 | 1 | 25,0 |
| `heat-pumps.json` | 157 | 27 | 5,8 |
| `hvac.json` | 21 | 10 | 2,1 |
| `fan-coils.json` | 131 + 3 controlli | 10 | 13,4 |
| `splits.json` | 123 interne + 104 esterne | 32 | 7,1 |
| `stoves-technical.json` | 170 | 174 | 1,0 |

La densità alta non è un difetto: molti cataloghi citano la stessa scheda di famiglia per più modelli. Diventa un problema solo quando la pagina non è indicata (HTML) o quando il manifest memorizza una sola pagina (PDF multi-modello).

---

## 7. Verifica in rete: documenti ufficiali e revisioni

### 7.1 Revisioni ufficiali trovate

| Produttore | Documento | URL ufficiale | Revisione / data | Situazione nel catalogo | Azione |
|---|---|---|---|---|---|
| Cordivari | Catalogo Radiatori e Scaldasalviette | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_Cat-Rdt-e-Scaldasalviette-IT-2025-_R-04-2026.pdf | **R-04-2026**, 20.855.572 byte, `Last-Modified` 2026-01-20 | il catalogo cita la versione 2025 (16.904.532 byte, 2025-06-03) | acquisire la R-04-2026 come nuova revisione, senza sovrascrivere la 2025; confrontare le 19 pagine usate dal catalogo (intervallo 55–107) |
| Daikin | Catalogo Residenziale 2026 | https://www.daikin.it/content/dam/global-assets/DACI-Internet/Download/residenziale/Catalogo%20Residenziale%202026_%2009-04.pdf | **2026_09-04**, 55.524.500 byte, `Last-Modified` 2026-04-21; elencato nella pagina ufficiale "Cataloghi Residenziale" | il catalogo cita il Catalogo 2025 (61.008.971 byte, 2025-05-06) | acquisire il 2026 come nuova revisione; rimappare le 153 citazioni della versione 2025 |
| Daikin | Tabelle di Combinazione 2025 | https://www.daikin.it/content/dam/global-assets/DACI-Internet/Download/residenziale/20251117%20Tabelle%20di%20Combinazione%202025_%2017-11.pdf | **2025_17-11**, 1.717.735 byte, 2025-11-18; ancora l'ultima nella pagina ufficiale | già citata (18 pagine diverse) | nessuna azione: non risulta una versione 2026 |
| Ecoclima | Scheda tecnica EDLS-EDLSB | https://www.ecoclima.com/attach/Scheda%20tecnica%20EDLS-EDLSB%20rev%203-2025%20IT/attachment-translations/scheda-tecnica-edls-edlsb-rev-3-2025-it.pdf | **rev. 3-2025**, 1.830.399 byte, `Last-Modified` 2026-03-20; la pagina IT la indica ancora come corrente | già citata | nessuna azione per l'IT. Esiste però una versione EN **rev. 3-2026** (1.828.932 byte, 2026-03-20) non linkata dalla pagina IT: verificare se esiste la corrispondente IT e se sostituisce la 3-2025 |
| Zehnder | Listini tecnici radiatori | https://www.zehnder.it/it/radiatori-decorativi/downloads | **06/2026** (ultimo documento 19/08/2026; 94 risultati) | i 21 PDF citati riportano già "Listino 06/2026" | nessuna azione; aggiungere le 13 linee mancanti (§6.3) |
| LG | Brochure Residenziale 2026 | https://prodmedialgbusiness.alkemy.digital/wp-content/uploads/2026/03/LG_Brochure_Residenziale_2026.pdf | **2026**, 8.639.521 byte, 2026-03-17 | il catalogo usa 8 documenti `lg.com` (6 pagine prodotto + 2 leaflet 2021/2023) + 27 schede `climanext.net` 2026/09 | aggiungere la brochure ufficiale 2026 come fonte di famiglia; mantenere le schede individuali, ma dichiarare che `climanext.net` è un distributore |
| LG | Brochure THERMA V 2026 | https://prodmedialgbusiness.alkemy.digital/wp-content/uploads/2026/03/LG_Brochure_THERMA_V_2026.pdf | **2026**, 12.438.461 byte, 2026-03-17 | le schede Therma V citate sono 2025_11 / 2026_02 | aggiungere come fonte di famiglia; verificare le differenze con le schede 2026 |
| La Nordica Extraflame | Pocket 1.2026 Tradizionale | https://api.lanordica-extraflame.com/documents/LN-EX_Pocket-1.2026_Tradizionale_IT.pdf | **1.2026**, 3.942.854 byte, 2026-02-04 | il catalogo usa 111 pagine prodotto HTML; nessun catalogo PDF | aggiungere come fonte di supporto/revisione per le stufe a legna; verificare l'equivalente Pellet 2026 |
| Olimpia Splendid | Scheda Bi2 | https://www.olimpiasplendid.com/downloadfile/IT_Bi2 | 3.301.045 byte, **2026-03-05** | è esattamente il documento citato (`IT_Bi2`, 50 pagine) | nessuna azione: la scheda è aggiornata |
| Innova | Catalogo AirLeaf 2026 | https://rep.innova.it/downloads/cataloghi/INNOVA_CATALOGO%20AIRLEAF_2026_260515170522.pdf | **2026**, 35.623.104 byte, 2026-05-15 | già citato (pagine 40–43) | nessuna azione |
| Gree | Brochure Residenziale 2026 | https://service.argoonline.it/area_riservata/WebDocTec/gree.argoclima.com/Brochure_RESIDENZIALE_Gree_2026_web.pdf | **2026**, 1.693.859 byte, `Last-Modified` 2026-07-06 (verificato con `curl`) | già citata (3 pagine) | nessuna azione sulla revisione; il download con Node fallisce (vedi §7.2) |
| Chaffoteaux | ARIANEXT PLUS M LINK R32 | https://www.chaffoteaux.it/professionnel/arianext-plus-m-link | la pagina ufficiale del prodotto riporta **"fuori produzione"** (titolo della pagina; il sito ha TLS scaduto); i 9 PDF citati risalgono al 2022 | 9 documenti correnti, tutti locali | valutare `availability: archived` o la rimozione dal catalogo; conservare i PDF locali perché il TLS del sito è scaduto |
| Mitsubishi Electric | MXZ-F / MSZ-AY | https://climatizzazione.mitsubishielectric.it/sites/default/files/2024-11/Scheda%20tecnica%20MXZ-F%20-%20191124.pdf ; https://climatizzazione.mitsubishielectric.it/sites/default/files/2025-08/MSZ_AY_ITA_web.pdf | MXZ-F **2024-11-20**, MSZ-AY **2025-08-29**; nessuna revisione più recente trovata | già citati | nessuna azione |
| Aermec | 2 manuali ventilconvettori | https://www.aermec.com/download?id=22888 ; https://www.aermec.com/download?id=22891 | nessuna data/revisione visibile nella prima pagina; nessun documento più recente trovato | già citati | verificare a mano la revisione sul PDF; non è emerso un URL successivo |
| Lazzarini | 3 schede tecniche (Sanremo, Garda, Empoli) | https://docga.plateforme-services.com/… (URL con token, nel manifest) | nessuna revisione/data nella prima pagina | già citate | chiedere al produttore una revisione/data; il portale è terzo |
| Global | Listino Prezzi Giugno 2026 | file locale `sources/global-listino-2026.pdf`, 2.512 KB, 32 pagine | **Giugno 2026** | **non citato** dal catalogo (che usa le schede VIP/Oscar) | aggiungere come fonte prezzi, se il catalogo deve gestire i listini |
| Ravelli | 61 pagine prodotto | https://ita.ravelligroup.it/prodotto/… | nessuna revisione; pagine HTML aggiornate, `retrievedAt` presente | già citate | nessuna revisione disponibile; la pagina "Cataloghi" non pubblica un PDF (contenuto segnaposto) |

### 7.2 Verifica di raggiungibilità delle URL citate

**571 URL univoci** verificati il 27/11/2026: **555 raggiungibili** (200/206), **16 errori**, **33 redirect**.

| Produttore | URL | Esito | Doc | Dettaglio |
|---|---|---|---:|---|
| Chaffoteaux | https://www.chaffoteaux.it/themes/file_product/pdf47341-20221222151931.pdf | ERR | 1 | fetch failed |
| Chaffoteaux | https://www.chaffoteaux.it/themes/file_product/pdf40475-20220610115628.pdf | ERR | 1 | fetch failed |
| Chaffoteaux | https://www.chaffoteaux.it/themes/file_product/pdf3518-20220517110518.pdf | ERR | 1 | fetch failed |
| Chaffoteaux | https://www.chaffoteaux.it/themes/file_product/pdf48839-20221115120927.pdf | ERR | 1 | fetch failed |
| Chaffoteaux | https://www.chaffoteaux.it/themes/file_product/pdf33208-20221111123536.pdf | ERR | 1 | fetch failed |
| Chaffoteaux | https://www.chaffoteaux.it/themes/file_product/pdf37135-20221222153632.pdf | ERR | 1 | fetch failed |
| Chaffoteaux | https://www.chaffoteaux.it/themes/file_product/pdf49969-20220517110607.pdf | ERR | 1 | fetch failed |
| Chaffoteaux | https://www.chaffoteaux.it/themes/file_product/pdf75652-20221115124105.pdf | ERR | 1 | fetch failed |
| Chaffoteaux | https://www.chaffoteaux.it/themes/file_product/pdf1541-20221115123231.pdf | ERR | 1 | fetch failed |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/gree.argoclima.com/Brochure_PULAR_2026_web.pdf | ERR | 1 | fetch failed |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SER/service%20manual%20for%20versati%20split%20all%20in%20one.pdf | ERR | 1 | fetch failed |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SER/Service%20Manual%20for%20VERSATI%20R32%20SPLIT.pdf | ERR | 1 | fetch failed |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SCP/GREE_Brochure_VersatiV_2025.pdf | ERR | 1 | fetch failed |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SCP/Free_Match_UE_scheda_prodotto_2026.pdf | ERR | 1 | fetch failed |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SER/service%20manual%20for%20new%20free%20match%2014-28K_rev01.pdf | ERR | 1 | fetch failed |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/gree.argoclima.com/Brochure_RESIDENZIALE_Gree_2026_web.pdf | ERR | 1 | fetch failed |
| La Nordica Extraflame | https://www.lanordica-extraflame.com/it/pellet/stufe-pellet/iside-idro-5016 | 200 -> https://www.lanordica-extraflame.com/it/pellet/stufe-pellet | 1 | Reindirizza a categoria, non al prodotto |
| La Nordica Extraflame | https://www.lanordica-extraflame.com/it/legna/stufe-legna/rossella-plforno165-ceramica | 200 -> https://www.lanordica-extraflame.com/it/legna/stufe-legna | 1 | Reindirizza a categoria, non al prodotto |
| La Nordica Extraflame | https://www.lanordica-extraflame.com/it/legna/stufe-legna/termorossella-plus-dsa16-cera | 200 -> https://www.lanordica-extraflame.com/it/legna/stufe-legna | 1 | Reindirizza a categoria, non al prodotto |
| La Nordica Extraflame | https://www.lanordica-extraflame.com/it/legna/stufe-legna/isetta-cc165 | 200 -> https://www.lanordica-extraflame.com/it/legna/stufe-legna | 1 | Reindirizza a categoria, non al prodotto |
| La Nordica Extraflame | https://www.lanordica-extraflame.com/it/legna/stufe-legna/trossplus-forno-dsa16-petra | 200 -> https://www.lanordica-extraflame.com/it/legna/stufe-legna | 1 | Reindirizza a categoria, non al prodotto |
| La Nordica Extraflame | https://www.lanordica-extraflame.com/it/legna/stufe-legna/trossplus-forno-dsa16-ceram | 200 -> https://www.lanordica-extraflame.com/it/legna/stufe-legna | 1 | Reindirizza a categoria, non al prodotto |
| La Nordica Extraflame | https://www.lanordica-extraflame.com/it/legna/stufe-legna/termorossella-plus-dsa16-petr | 200 -> https://www.lanordica-extraflame.com/it/legna/stufe-legna | 1 | Reindirizza a categoria, non al prodotto |

**Dettagli:**

- **Chaffoteaux (9 URL):** il certificato TLS di `www.chaffoteaux.it` è **scaduto** (`SEC_E_CERT_EXPIRED`). Con `curl -k` il PDF risponde 200, quindi il contenuto è ancora servito, ma un client che verifica il certificato (Node `fetch`, browser, `catalog:sources:fetch`) non lo scarica. I 9 PDF sono presenti solo in locale: su una postazione nuova non sono recuperabili dall'URL citata finché il certificato non viene rinnovato.
- **Gree/Argo (7 URL):** `fetch` di Node fallisce; il campione verificato con `curl` (`Free_Match_UE_scheda_prodotto_2026.pdf`) risponde 200 con PDF e `Last-Modified` 2026-07-06. Non risultano URL morte, ma `catalog:sources:fetch` (che usa `fetch`) non le recupera su questa postazione. Verificare su una postazione pulita e, se necessario, aggiungere un fallback o un URL alternativo.
- **La Nordica (7 URL):** le pagine prodotto `iside-idro-5016`, `rossella-plforno165-ceramica`, `termorossella-plus-dsa16-cera`, `isetta-cc165`, `trossplus-forno-dsa16-petra`, `trossplus-forno-dsa16-ceram`, `termorossella-plus-dsa16-petr` restituiscono 200 ma **reindirizzano alla pagina di categoria** (`/stufe-legna` o `/stufe-pellet`). Il prodotto non è più raggiungibile all'URL registrata; per queste 7 pagine HTML il documento locale è l'unica copia. Per Isetta CC.165 esiste anche il PDF `3010340-001`, quindi la copertura tecnica non dipende solo dall'HTML. Aggiornare l'URL o marcare il documento come archiviato.
- **Redirect benigni (26):** Aermec aggiunge `/`; Daikin sposta i DAM sotto `global-assets`; Zehnder reindirizza al CDN `picturepark.com` che serve il documento. Non richiedono azioni, ma i URL del manifest potrebbero essere normalizzati per evitare un redirect a ogni fetch.

---

## 8. Raccomandazioni

### P0 — da fare prima di un nuovo rilascio

1. **Escludere `*-history.json` dal manifest** (o separare i documenti storici). Oggi il manifest contiene 98 HTML superati che l'EXE richiede all'avvio e che `catalog:sources:fetch` proverà a scaricare da URL che nel frattempo sono cambiate. Il manifest operativo scenderebbe a 574 documenti, tutti correnti, senza perdere PDF.
2. **Normalizzare `documentRevision`**: 137 citazioni / 84 URL contengono titoli di pagina, "Download" o ritorni a capo. Derivare la revisione dal nome file o dall'intestazione del PDF; per le pagine HTML usare un'etichetta esplicita (es. `scheda online`) o `null`, non il titolo.
3. **Gestire i 7 URL La Nordica non più raggiungibili**: aggiornare l'URL o marcare la fonte come archiviata. Il PDF/HTML locale è l'unica copia: non cancellarlo.
4. **Chaffoteaux**: il TLS è scaduto; i 9 PDF sono recuperabili solo dalla copia locale o aggirando la verifica del certificato. Documentare il caso in `ISTRUZIONI-DOCUMENTI.txt` o contattare il produttore. Se il prodotto è "fuori produzione", valutare `availability: archived`.
5. **Gree/Argo**: verificare `catalog:sources:fetch` su una postazione pulita; il `fetch` di Node fallisce su 7 URL che `curl` raggiunge. Se il problema è TLS/HTTP2, aggiungere un fallback.

### P1 — qualità e copertura

6. **Acquisire le nuove revisioni** trovate: Cordivari R-04-2026, Daikin Catalogo 2026, LG Brochure 2026 (Residenziale e THERMA V), La Nordica Pocket 1.2026, Ecoclima EN 3-2026 (previa verifica IT). Conservare le versioni precedenti in `revisions/` e non sovrascrivere gli hash.
7. **Zehnder**: aggiungere le 13 linee con listino 06/2026 o dichiararle fuori ambito. Oggi ci sono 14 PDF ufficiali presenti e non citati.
8. **Global**: aggiungere il listino Giugno 2026 come fonte prezzi, se il catalogo deve gestire i listini; oggi è locale ma non citato.
9. **Stufe**: 169 prodotti su 170 hanno solo la pagina HTML. Aggiungere una scheda PDF dove esiste (es. Pocket 2026) o accettare esplicitamente la fonte HTML con un'etichetta di revisione.
10. **Ecoclima**: 100 famiglie su 127 non hanno un PDF di supporto. Verificare se esiste una scheda tecnica ufficiale per queste famiglie; altrimenti documentare che la pagina HTML è la fonte primaria.
11. **Provenienza terza**: 27 documenti LG da `climanext.net`, 7 Gree da `service.argoonline.it`, 3 Lazzarini da `docga.plateforme-services.com`. Aggiungere un campo `sourcePublisher`/`provenance` o una nota nel catalogo; preferire l'URL ufficiale quando esiste.
12. **Convenzione dei nomi**: 195 file Ecoclima hanno un suffisso che sembra SHA ma non lo è. Rinominare con il vero `sha8` o documentare la convenzione in `catalog-data/README.md`.
13. **`generatedAt`**: il manifest è del 20/11, ma `ecoclima.json` è stato rigenerato il 26/11 e `ecoclima-prices.json` il 27/11. L'insieme dei documenti non è cambiato, quindi `check` passa; rigenerare e committare il manifest dopo l'assestamento dei cataloghi per allineare la data.

### P2 — manutenzione

14. **47 documenti multi-pagina**: il manifest memorizza una pagina sola. Aggiungere `pages` o togliere `page` dal manifest se non è un riferimento canonico.
15. **182 copie duplicate**: deduplicare o documentare i duplicati; non incidono sulla correttezza, ma gonfiano la cartella.
16. **2 PDF LG con NUL iniziale**: normalizzare i file o ignorare il prefisso nel controllo magic.
17. **`ecoclima-prices`**: la revisione globale `15-2026` non è ripetuta nelle 1.713 righe con `documentRevision` null. Propagarla o aggiungere un campo di revisione a livello di catalogo.
18. **`retrievedAt` null (3)**: EGS, EADD, LG round cassette. Valorizzare la data di consultazione.

---

## Appendice A — 98 documenti solo negli snapshot storici

Tutti HTML. La colonna "SHA corrente" indica il documento oggi citato per la stessa URL; "—" significa che non esiste un corrispettivo corrente (solo le 3 pagine Innova).

| # | Produttore | URL | Pag. | SHA storico | SHA corrente | Revisione |
|---:|---|---|---:|---|---|---|
| 1 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/ede2-ede2r-diffusori-a-getto-elicoidale-regolabile | — | `00be8ed81448` | `1fba0c6f6c70` | EDE2 - EDE2R Diffusori a getto elicoidale regolabile |
| 2 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/eblf-bocchette-lineari-a-barre-orizzontali-fisse-senza-cornice | — | `0d67f42747de` | `d16e43cbfc1e` | — |
| 3 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/ebcv-bocchette-di-mandata-per-canali-circolari | — | `12992d250d2c` | `519ecb46616f` | EBCV Bocchette di mandata per canali circolari |
| 4 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edrcs-therm-edrcs-pqr-therm-diffusori-termostatici-a-geometria-variabile | — | `178391cf7ada` | `d76bc5d9d41a` | EDRCS THERM - EDRCS-PQR THERM Diffusori termostatici a geometria variabile |
| 5 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edrf-edrfq-diffusori-a-geometria-fissa | — | `1a75075f9c2b` | `3411b08caa8a` | EDRF - EDRFQ Diffusori a geometria fissa |
| 6 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edflna-edflbna-diffusori-a-feritoie-con-deflettori-rotativi-in-alluminio | — | `1b09eff1ef89` | `2be177ca93c3` | EDFLNA - EDFLBNA Diffusori a feritoie con deflettori rotativi in alluminio |
| 7 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/evvrc-evvrb-valvole-di-ventilazione-per-lestrazione-dellaria | — | `1bee86dca5d9` | `ee486b69f8fd` | EVVRC - EVVRB Valvole di ventilazione per l'estrazione dell'aria |
| 8 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/easy-box-plenum-in-abs-per-distribuzione-dellaria | — | `1bef0251cea1` | `3bb68b1626b4` | 15-2026 |
| 9 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edfl-edflb-diffusori-lineari-a-feritoie-con-deflettori | — | `1c0c2207b4b7` | `e0e90e555f17` | EDFL - EDFLB Diffusori lineari a feritoie con deflettori |
| 10 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/ebp-t-ebp-tr-griglie-pedonabili | — | `1cdc7540326b` | `5c3186da4f15` | EBP-T EBP-TR Griglie pedonabili |
| 11 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edqf3-diffusori-quadrati-forellinati | — | `1d73fdbeafee` | `0a50cb36d5da` | EDQF3 Diffusori quadrati forellinati |
| 12 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/ebls-bocchette-lineari-a-barre-orizzontali-fisse-con-corpo-centrale-removibile-e-cornice-a-scomparsa | — | `1e275bc89b84` | `9e3578844c78` | EBLS Bocchette lineari a barre orizzontali fisse con corpo centrale removibile e cornice a scomparsa. |
| 13 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/evvbor-valvole-regolabili-per-la-mandata-e-estrazione-dellaria | — | `233b26948a8e` | `cf1d6686b064` | — |
| 14 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egqr-griglie-a-maglia-quadra-con-cornice-da-15-mm | — | `23a355106c31` | `e0ca18998f9c` | EGQR Griglie a maglia quadra con cornice da 15 mm |
| 15 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/ebp-ebp-r-griglie-pedonabili | — | `2833870a35c9` | `91a9c598c7ae` | EBP EBP-R Griglie pedonabili |
| 16 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/eagf-griglia-forellinata | — | `2948c5abab13` | `14d73386e72a` | — |
| 17 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edsc-c-edsc-cc-edsc-q-diffusori-a-scomparsa-per-controsoffitto-in-cartongesso | — | `2aef168ca633` | `bfccbd1b62a0` | — |
| 18 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edu-f-diffusori-a-ugello-orientabili-a-lunga-gittata-con-attacco-per-canale-circolare-o-flessibile | — | `3536cb4f5963` | `9d51b8676504` | EDU-F Diffusori a ugello orientabili a lunga gittata con attacco per canale circolare o flessibile |
| 19 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edmp-p-diffusori-a-microugelli-orientabili-su-pannello-rettangolare | — | `35a0e53b4f5f` | `fc0168f373f6` | EDMP-P Diffusori a microugelli orientabili su pannello rettangolare |
| 20 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/emv-bvs-griglia-circolare-con-collare | — | `35e8ef19ba89` | `2424bf86094b` | — |
| 21 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/ega-griglie-di-ripresa-in-alluminio-passo-25-mm | — | `3ce63c244eeb` | `76088777f8f7` | — |
| 22 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/ega50-griglie-di-ripresa-in-alluminio-passo-50-mm | — | `3e71da2dc57d` | `ae172ad713f2` | EGA50 Griglie di ripresa in alluminio passo 50 mm |
| 23 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/ebv-bocchette-di-mandata-in-acciaio-passo-20-mm | — | `3ec56882df96` | `06480bb07898` | EBV Bocchette di mandata in acciaio passo 20 mm |
| 24 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/eag-al-griglia-in-alluminio-con-rete-verniciata-bianca | — | `3ef3ca7f944d` | `9d6a4739f7ce` | — |
| 25 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edcf-diffusori-circolari-forellinati | — | `43ec1af85104` | `dccf1d60fbbe` | EDCF Diffusori circolari forellinati |
| 26 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edub-diffusori-a-ugello-orientabili-a-lunga-gittata | — | `4862bac1b1e5` | `eeda91179815` | EDUB Diffusori a ugello orientabili a lunga gittata |
| 27 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edc-1-6-diffusori-multidirezionali-ad-alette-curve | — | `4eb9724c1975` | `c5f394cb1a9a` | EDC 1-6 Diffusori multidirezionali ad alette curve |
| 28 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/emv-350-griglie-di-transito | — | `4fb7e1b400df` | `e3334dff0524` | — |
| 29 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/ega6-griglie-di-ripresa-in-alluminio-passo-25-con-filtro | — | `540899049eaa` | `cfc028afd620` | EGA6 Griglie di ripresa in alluminio passo 25 con filtro |
| 30 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edqf1-diffusori-quadrati-forellinati | — | `57c879b2ae26` | `90f9f22e6aff` | EDQF1 Diffusori quadrati forellinati |
| 31 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/edlsv-edlsvb-diffusori-lineari-a-scomparsa | — | `5d3dd32d7dd7` | `c2a1e63965f5` | — |
| 32 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/ede2s-diffusori-a-getto-elicoidale-regolabile | — | `5d78c611c9b4` | `5d2d162db3bf` | EDE2S Diffusori a getto elicoidale regolabile |
| 33 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/ega-one-griglia-per-plenum-one-box | — | `5df95c5a5c58` | `048889aaa89a` | — |
| 34 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edra-edra-pq-diffusori-circolari-a-coni-regolabili | — | `5fe507e2ffbb` | `8ed3d9bdaf0f` | EDRA - EDRA-PQ Diffusori circolari a coni regolabili |
| 35 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/one-box-box-di-distribuzione-in-epp | — | `60cc970084bc` | `d2d0287ab8aa` | 15-2026 |
| 36 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/ebia-bocchette-industriali-in-alluminio-passo-40-mm | — | `63981f2e4579` | `85ac7c7d3d0e` | EBIA Bocchette industriali in alluminio passo 40 mm |
| 37 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egz100-griglie-di-ripresa-in-acciaio-passo-100-mm | — | `6a689cd0ce8a` | `16c76ab3cd63` | EGZ100 Griglie di ripresa in acciaio passo 100 mm |
| 38 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/ebl-bocchette-lineari-a-barre-orizzontali-fisse | — | `6adc1b315258` | `c170b60c468d` | EBL Bocchette lineari a barre orizzontali fisse |
| 39 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egf-push-griglia-forellinata-con-filtro | — | `6b1769af882e` | `04b8096a35a3` | EGF-PUSH Griglia forellinata con filtro |
| 40 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edfds-diffusori-circolari-da-pavimento | — | `6cbdc28bd67e` | `f5aeeb64f808` | EDFDS Diffusori circolari da pavimento |
| 41 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egq-griglie-a-maglia-quadra | — | `71958c35e397` | `2a45ae8bca42` | — |
| 42 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egf-griglie-forellinate | — | `73c78038983e` | `75c86c8ecda5` | EGF Griglie forellinate |
| 43 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edflb-fl-diffusori-lineari-di-ripresa-a-feritoie-con-filtro | — | `73eade75aff2` | `047171dba9d0` | EDFLB-FL Diffusori lineari di ripresa a feritoie con filtro |
| 44 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/eba-bocchette-di-mandata-in-alluminio-passo-20-mm | — | `747f76acb813` | `fddc7f82d78e` | EBA Bocchette di mandata in alluminio passo 20 mm |
| 45 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/bocchette/eblr-bocchette-lineari-a-barre-orizzontali-fisse-con-cornice-da-15-mm | — | `76fb08e20a31` | `29fd7ca47d00` | EBLR Bocchette lineari a barre orizzontali fisse con cornice da 15 mm |
| 46 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/ede1-ede1r-diffusori-a-getto-elicoidale-regolabile | — | `79f7b7bdd550` | `fb546c05a24c` | EDE1 - EDE1R Diffusori a getto elicoidale regolabile |
| 47 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egqr-push-griglia-di-ripresa-a-maglia-quadra-13x13-mm-con-filtro-e-cornice-interna-da-15-mm | — | `7bb4ede79c06` | `d843321c92f6` | EGQR-PUSH Griglia di ripresa a maglia quadra 13x13 mm con filtro e cornice interna da 15 mm |
| 48 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/ega50-3s-griglie-di-aspirazione-o-espulsione-in-alluminio-passo-50-mm-con-serranda-di-sovrapressione | — | `7c12ec4bb053` | `1b86a0131e4c` | EGA50-3S Griglie di aspirazione o espulsione in alluminio passo 50 mm con serranda di sovrapressione |
| 49 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/ega50-3f-ega50-4f-griglie-di-ripresa-in-alluminio-passo-50-mm-con-filtro-spessore-48-mm | — | `7db975e007d8` | `8a20694b3821` | EGA50-3F EGA50-4F Griglie di ripresa in alluminio passo 50 mm con filtro spessore 48 mm |
| 50 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/ega-1-4-griglie-di-ripresa-in-alluminio-passo-25-mm-con-filtro | — | `8de8603d561d` | `135ce4efaa78` | EGA 1-4 Griglie di ripresa in alluminio passo 25 mm con filtro |
| 51 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edls-edlsb-diffusori-lineari-multiferitoia-a-scomparsa | — | `8e85e9dc76f1` | `1635a555ad48` | — |
| 52 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edcc-diffusori-circolari-con-piastra-di-fondo-chiusa | — | `8e97088f4e4b` | `5e2c44c2321d` | EDCC Diffusori circolari con piastra di fondo chiusa |
| 53 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/evvair-valvole-regolabili-per-la-mandata-e-estrazione-dellaria | — | `9030735ccf2c` | `d262eab35591` | — |
| 54 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edu-edu-m-diffusori-a-ugello-orientabili-a-lunga-gittata | — | `94fcc1cc92c7` | `c6c6de26d0d0` | EDU - EDU-M Diffusori a ugello orientabili a lunga gittata |
| 55 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/eag-inox-griglia-con-protezione-antipioggia | — | `9a93ffb745ab` | `0927e093eb50` | — |
| 56 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egff-griglie-forellinate-senza-cornice | — | `9c966582a201` | `6778a1c1927a` | EGFF Griglie forellinate senza cornice |
| 57 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edrfb-edrfqb-diffusori-a-geometria-fissa | — | `9f404d8fd0e8` | `bab0b8e76f0e` | EDRFB - EDRFQB Diffusori a geometria fissa |
| 58 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egfr-push-griglia-forellinata-con-filtro-e-cornice-interna-da-15-mm | — | `9fc03c4af6d9` | `9d5597b56240` | EGFR-PUSH Griglia forellinata con filtro e cornice interna da 15 mm |
| 59 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egs-griglie-stampate-di-aspirazione | — | `a118d79a1805` | `7667789aae54` | — |
| 60 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/ege-griglie-di-distribuzione-aria-per-easy-box | — | `a250835490d0` | `272b2522a49f` | — |
| 61 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/eam-vrfn-valvole-di-mandata-e-ripresa-in-acciaio-inox | — | `a33655e70414` | `57434bbd02b0` | EAM-VRFN Valvole di mandata e ripresa in acciaio inox |
| 62 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/emv-pfs-diffusore-a-coni-fissi-in-abs | — | `a4707a41b791` | `378e0fb700b9` | — |
| 63 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edqv-edqv-pq-diffusori-quadrati-a-4-vie | — | `a9f797a8faae` | `e76a4f70a84f` | EDQV EDQV-PQ Diffusori quadrati a 4 vie |
| 64 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/evali-bocchette-di-estrazione-autoregolabili | — | `acc190c46567` | `5647dadc9883` | — |
| 65 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egqif-griglie-a-maglia-quadra-inclinata-senza-cornice | — | `ae0a2c679cfc` | `dd28177ad1ad` | EGQIF Griglie a maglia quadra inclinata senza cornice |
| 66 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edea-sd-diffusori-circolari-a-coni-fissi-con-serranda | — | `b418f985aa89` | `2a9e461e3e0e` | EDEA-SD Diffusori circolari a coni fissi con serranda |
| 67 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edmf-s-diffusori-a-microugelli-orientabili-su-pannello | — | `b79640515e6c` | `5e32a81dc8ac` | EDMF-S Diffusori a microugelli orientabili su pannello |
| 68 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/ede-fb-diffusori-a-getto-elicoidale-a-geometria-fissa | — | `b8691e0af31f` | `e147317b9d11` | EDE-FB Diffusori a getto elicoidale a geometria fissa |
| 69 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edqc1-diffusore-quadrato-con-piastra-di-fondo-chiusa | — | `bf8fdabd46fa` | `d0bca6ffd1fe` | EDQC1 Diffusore quadrato con piastra di fondo chiusa |
| 70 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egz50-griglie-di-ripresa-in-acciaio-passo-50-mm | — | `c2f4790375e6` | `9a253f6ea281` | EGZ50 Griglie di ripresa in acciaio passo 50 mm |
| 71 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/eag-griglia-di-ripresa | — | `c4edf22e6978` | `904975328afe` | — |
| 72 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edcs-edcs-pq-diffusori-circolari-a-singolo-cono-regolabile | — | `c66371202023` | `6af0725a346d` | EDCS - EDCS-PQ Diffusori circolari a singolo cono regolabile |
| 73 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/epsp-plenum-realizzato-in-polistirolo-stampato | — | `c7e65780726c` | `3dd92e474bcc` | 15-2026 |
| 74 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/ebox-n-box-di-distribuzione-in-acciaio-zincato-o-verniciato-ral-9016 | — | `ca56d48ad5cb` | `d13990ff75c8` | 15-2026 |
| 75 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edqmc-diffusori-multi-ugello-a-geometria-circolare | — | `cf20321ddabd` | `e17e4b1be9ee` | EDQMC Diffusori multi-ugello a geometria circolare |
| 76 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/evpmc-valvole-di-mandata-e-estrazione-dellaria-in-abs | — | `d0c044443115` | `34d7435d3e42` | EVPMC Valvole di mandata e estrazione dell'aria in ABS |
| 77 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edu-lfs-diffusori-a-ugello-orientabili-a-lunga-gittata-con-serranda-ed-attacco-per-canale-circolare-o-flessibile | — | `d660c900485d` | `27ba32367841` | EDU-LFS Diffusori a ugello orientabili a lunga gittata con serranda ed attacco per canale circolare o flessibile |
| 78 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/emv-j-griglia-di-sovrapressione | — | `d72e4f112049` | `b2a7e787b57f` | — |
| 79 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/ears-pn-raccordo-per-attraversamento-solaio | — | `d93f7e2a4078` | `01c637b20bea` | 15-2026 |
| 80 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/eal-griglia-a-barre-orizzontali-fisse | — | `de5e57a0a6ec` | `d4ed7b4a5b52` | — |
| 81 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/egfc-griglia-forellinata-a-scomparsa-per-cartongesso | — | `de6abfe8dd25` | `6a0435d4b96d` | — |
| 82 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/ede5-diffusori-a-getto-elicoidale-regolabile | — | `e2e62195c5d8` | `0d2088136977` | EDE5 Diffusori a getto elicoidale regolabile |
| 83 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edu-s-edu-sm-diffusori-a-ugello-orientabili-a-lunga-gittata-con-serranda | — | `e627f70deab7` | `c656a2cd6e4e` | EDU-S - EDU-SM Diffusori a ugello orientabili a lunga gittata con serranda |
| 84 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egfr-griglie-forellinate-con-cornice-da-15-mm | — | `e8701622c90f` | `e73dff2fc804` | EGFR Griglie forellinate con cornice da 15 mm |
| 85 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/emv-s-emv-vs-griglia-piana | — | `ebdd339ba40c` | `ef316be78431` | — |
| 86 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/eadd-diffusore-daria-in-abs | — | `ecb91b0e37ad` | `63d56f28b64b` | — |
| 87 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edqmq-diffusori-multi-ugello-a-geometria-quadrata | — | `edb5cb78ede0` | `22084437bf5a` | EDQMQ Diffusori multi-ugello a geometria quadrata |
| 88 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/evrea-diffusore-daria-in-abs | — | `edde89af5bdc` | `44910bebf18d` | — |
| 89 | Ecoclima | https://www.ecoclima.com/catalogo-generale/vmc-ventilazione-meccanica-controllata/bocchette-griglie-e-plenum/eamv-v-bocchette-di-mandata-o-di-ripresa-in-plastica | — | `f0ca182e0579` | `d2464ed2ffad` | — |
| 90 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edrc-edrcs-edrc-pqr-edrcs-pqr-diffusori-a-geometria-variabile | — | `f40ab1025dd8` | `db0ee4fad5c6` | EDRC - EDRCS - EDRC-PQR - EDRCS-PQR Diffusori a geometria variabile |
| 91 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edmp-c-diffusori-a-microugelli-orientabili-per-canali-circolari | — | `f61f4b07eb12` | `0cf31a23df86` | EDMP-C Diffusori a microugelli orientabili per canali circolari |
| 92 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/ebl3-200-griglie-lineari-a-barre-orizzontali-fisse-con-filtro | — | `f801d620d9ae` | `a6390efe3482` | EBL3 20/0° Griglie lineari a barre orizzontali fisse con filtro |
| 93 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/diffusori/edlh-edlhb-diffusori-lineari-multiferitoia-a-scomparsa | — | `f8ee0c5b9c20` | `9a2231235567` | EDLH - EDLHB Diffusori lineari multiferitoia a scomparsa |
| 94 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egq1-4-griglie-a-maglia-quadra-con-filtro | — | `fa6c4afb548d` | `c19db01fc6f0` | EGQ1-4 Griglie a maglia quadra con filtro |
| 95 | Ecoclima | https://www.ecoclima.com/catalogo-generale/diffusione/griglie/egq-push-griglia-di-ripresa-a-maglia-quadra-13x13-mm-con-filtro | — | `fa6fa0362aef` | `ec21b3499cf5` | EGQ-PUSH Griglia di ripresa a maglia quadra 13x13 mm con filtro |
| 96 | Innova | https://www.innova.it/prodotti/fancoils/airleaf/airleaf-sls/ | — | `63948c4f3516` | — | Pagina prodotto acquisita 07/10/2026 |
| 97 | Innova | https://www.innova.it/prodotti/fancoils/airleaf/airleaf-sli/ | — | `89c6885acfd5` | — | Pagina prodotto acquisita 07/10/2026 |
| 98 | Innova | https://www.innova.it/prodotti/fancoils/airleaf/airleaf-sl/ | — | `e2187d369e77` | — | Pagina prodotto acquisita 07/10/2026 |

---

## Appendice B — 94 PDF locali non citati

I 62 "Ecoclima derivato" sono estratti/varianti `complete-*` di documenti già citati; non sono schede mancanti. Le 13 linee Zehnder sono la lacuna di copertura più rilevante.

| # | Categoria | File | MB | Pag. | Titolo / prima riga |
|---:|---|---|---:|---:|---|
| 1 | Cordivari | `sources\cordivari-accessory-finishes.pdf` | 2.7 | 10 | — |
| 2 | Ecoclima commerciale | `sources\ecoclima-commercial-official\EDLS-42ab2d1f.pdf` | 7.9 | 12 | EDLS - EDLSB Diﬀusori lineari multiferitoia a scomparsa \| Descrizione |
| 3 | Ecoclima commerciale | `sources\ecoclima-commercial-official\EDSC-29c7607a.pdf` | 4.5 | 4 | EDSC-C - EDSC-CC - EDSC-Q Diﬀusori a scomparsa per controsoﬃtto in \| cartongesso |
| 4 | Ecoclima commerciale | `sources\ecoclima-commercial-official\EDSC-96ed3c92.pdf` | 4.5 | 4 | EDSC-C - EDSC-CC - EDSC-Q Diﬀusori a scomparsa per controsoﬃtto in \| cartongesso |
| 5 | Ecoclima commerciale | `sources\ecoclima-commercial-official\revisions\EDLS-42ab2d1f-7f2a836ff490d8c50cabd435149a5890997932c6be6c738e153b5c5df2bbf10a.pdf` | 7.9 | 12 | EDLS - EDLSB Diﬀusori lineari multiferitoia a scomparsa \| Descrizione |
| 6 | Ecoclima commerciale | `sources\ecoclima-commercial-official\revisions\EDSC-29c7607a-18a20649bb17f556cc53ae7df4396de2f3b5f6a4244f4d78909a96a5d4e22fb8.pdf` | 4.5 | 4 | EDSC-C - EDSC-CC - EDSC-Q Diﬀusori a scomparsa per controsoﬃtto in \| cartongesso |
| 7 | Ecoclima commerciale | `sources\ecoclima-commercial-official\revisions\EDSC-96ed3c92-161898eed8bb5ed1ed497fadf7180e99ad20722649a08e2c68b9cd67ff8fd473.pdf` | 4.5 | 4 | EDSC-C - EDSC-CC - EDSC-Q Diﬀusori a scomparsa per controsoﬃtto in \| cartongesso |
| 8 | Ecoclima altro | `sources\ecoclima\EGQ-0.pdf` | 1.1 | 5 | PAG 1 - GRIGLIE DI RIPRESA A MAGLIA QUADRA 13X13 mm CON \| FIL TRO SERIE EGQ-PUSH - AGGIORNAMENTO 01/2024 |
| 9 | Ecoclima altro | `sources\ecoclima\EGQ-5aa04e92-0.pdf` | 1.1 | 5 | PAG 1 - GRIGLIE DI RIPRESA A MAGLIA QUADRA 13X13 mm CON \| FIL TRO SERIE EGQ-PUSH - AGGIORNAMENTO 01/2024 |
| 10 | Ecoclima derivato | `sources\ecoclima\complete-eam-vrfn-3a8012d5-0.pdf` | 0.2 | 1 | PAG 1 - VALVOLE DI MANDATA E RIPRESA IN ACCIAIO INOX \| SERIE EAM-VRFN - AGGIORNAMENTO 01/2023 |
| 11 | Ecoclima derivato | `sources\ecoclima\complete-eam-vrfn-7e29636f-0.pdf` | 0.2 | 1 | PAG 1 - VALVOLE DI MANDATA E RIPRESA IN ACCIAIO INOX \| SERIE EAM-VRFN - AGGIORNAMENTO 01/2023 |
| 12 | Ecoclima derivato | `sources\ecoclima\complete-easy-fc30baa1-0.pdf` | 3.3 | 5 | PAG 1 - VMC VENTILAZIONE MECCANICA CONTROLLATA \| SERIE EASY BOX / EGE - AGGIORNAMENTO 01/2024 |
| 13 | Ecoclima derivato | `sources\ecoclima\complete-eba-c073fea7-0.pdf` | 12.4 | 9 | ACCESSORI \| REGOLATORI |
| 14 | Ecoclima derivato | `sources\ecoclima\complete-ebcv-557346ea-0.pdf` | 1.2 | 3 | PAG 1 - BOCCHETTE DI MANDATA PER CANALE CIRCOLARE \| SERIE EBCV - AGGIORNAMENTO 01/2024 |
| 15 | Ecoclima derivato | `sources\ecoclima\complete-ebia-ec8b8c9c-0.pdf` | 1.9 | 4 | PAG 1 - BOCCHETTE INDUSTRIALI DI MANDATA PASSO 40 mm \| SERIE EBIA - AGGIORNAMENTO 02/2024 |
| 16 | Ecoclima derivato | `sources\ecoclima\complete-eblf-f82eef53-0.pdf` | 6.8 | 8 | MADE \| IN ITALY |
| 17 | Ecoclima derivato | `sources\ecoclima\complete-ebls-afa50e77-1.pdf` | 1.3 | 7 | ACCESSORI \| REGOLATORI |
| 18 | Ecoclima derivato | `sources\ecoclima\complete-ebv-d3a32466-0.pdf` | 2.9 | 5 | PAG 1 - BOCCHETTE DI MANDATA \| SERIE EBA-EBV - AGGIORNAMENTO 02/2023 |
| 19 | Ecoclima derivato | `sources\ecoclima\complete-edc-3cce0fb7-0.pdf` | 2.4 | 5 | PAG 1 - DIFFUSORI MUL TIDIREZIONALI AD ALETTE CURVE \| SERIE EDC - AGGIORNAMENTO 01/2023 |
| 20 | Ecoclima derivato | `sources\ecoclima\complete-edcc-0bc40027-0.pdf` | 1.5 | 7 | PAG 1 - DIFFUSORI CIRCOLARI CON PIASTRA DI FONDO CHIUSA \| SERIE EDCC - AGGIORNAMENTO 01/2022 |
| 21 | Ecoclima derivato | `sources\ecoclima\complete-edcf-0ce36e75-0.pdf` | 1.6 | 7 | PAG 1 - DIFFUSORE CIRCOLARE FORELLINATO \| SERIE EDCF - AGGIORNAMENTO 01/2021 |
| 22 | Ecoclima derivato | `sources\ecoclima\complete-edcs-0025fa83-0.pdf` | 1.0 | 5 | PAG 1 - DIFFUSORI CIRCOLARI A CONI REGOLABILI \| SERIE EDCS / EDCS-PQ - AGGIORNAMENTO 01/2021 |
| 23 | Ecoclima derivato | `sources\ecoclima\complete-ede-fb-cd5d52f9-0.pdf` | 0.6 | 3 | PAG 1 - DIFFUSORI A GEOMETRIA FISSA \| SERIE EDE-FB - AGGIORNAMENTO 01/2021 |
| 24 | Ecoclima derivato | `sources\ecoclima\complete-ede2s-38fa3f46-0.pdf` | 1.3 | 5 | PAG 1 - DIFFUSORI A GETTO ELICOIDALE REGOLABILE \| SERIE EDE2S - AGGIORNAMENTO 01/2021 |
| 25 | Ecoclima derivato | `sources\ecoclima\complete-ede5-7f940c92-0.pdf` | 1.4 | 6 | PAG 1 - DIFFUSORI A GETTO ELICOIDALE REGOLABILE \| SERIE EDE5 - AGGIORNAMENTO 01/2021 |
| 26 | Ecoclima derivato | `sources\ecoclima\complete-edea-sd-e564c219-0.pdf` | 0.2 | 5 | EDEA-SD \| Diffusori circolari a coni fissi con serranda |
| 27 | Ecoclima derivato | `sources\ecoclima\complete-edfds-bfb886c1-0.pdf` | 0.5 | 2 | PAG 1- DIFFUSORI CIRCOLARI DA PAVIMENTO \| SERIE EDFDS - AGGIORNAMENTO 01/2023 |
| 28 | Ecoclima derivato | `sources\ecoclima\complete-edflna-04628549-0.pdf` | 1.1 | 7 | PAG 1 - DIFFUSORI LINEARI A FERITOIE CON DEFLETTOTI ROTATIVI IN ALLUMINIO \| SERIE EDFLNA - AGGIORNAMENTO 01/2021 |
| 29 | Ecoclima derivato | `sources\ecoclima\complete-edlh-12ecbf8b-0.pdf` | 14.9 | 20 | MADE \| IN ITALY |
| 30 | Ecoclima derivato | `sources\ecoclima\complete-edlh-12ecbf8b-1.pdf` | 3.5 | 11 | ACCESSORI \| REGOLATORI |
| 31 | Ecoclima derivato | `sources\ecoclima\complete-edls-42ab2d1f-0.pdf` | 14.9 | 20 | MADE \| IN ITALY |
| 32 | Ecoclima derivato | `sources\ecoclima\complete-edmf-s-c12080bf-0.pdf` | 1.0 | 4 | PAG 1 - DIFFUSORI A MICRO UGELLI ORIENTABILI SU PANNELLO \| SERIE EDMF-S - AGGIORNAMENTO 01/2025 |
| 33 | Ecoclima derivato | `sources\ecoclima\complete-edmp-c-ba091999-0.pdf` | 0.6 | 4 | PAG 1 - DIFFUSORI A MICRO UGELLI ORIENTABILI SU PANNELLO \| SERIE EDMP - AGGIORNAMENTO 01/2021 |
| 34 | Ecoclima derivato | `sources\ecoclima\complete-edmp-p-f694e191-0.pdf` | 0.6 | 4 | PAG 1 - DIFFUSORI A MICRO UGELLI ORIENTABILI SU PANNELLO \| SERIE EDMP - AGGIORNAMENTO 01/2021 |
| 35 | Ecoclima derivato | `sources\ecoclima\complete-edqc1-57793333-0.pdf` | 0.9 | 6 | PAG 1 - DIFFUSORE QUADRATO CON PIASTRA DI FONDO CHIUSA \| SERIE EDQC 1 - AGGIORNAMENTO 01/2024 |
| 36 | Ecoclima derivato | `sources\ecoclima\complete-edqf1-ea0e04e1-0.pdf` | 1.5 | 6 | PAG 1 - DIFFUSORI QUADRATI FORELLINATI \| SERIE EDQF 1 - AGGIORNAMENTO 01/2021 |
| 37 | Ecoclima derivato | `sources\ecoclima\complete-edqf3-345b40d2-0.pdf` | 0.9 | 4 | PAG 1 - DIFFUSORI QUADRATI FORELLINATI \| SERIE EDQF 3 - AGGIORNAMENTO 01/2021 |
| 38 | Ecoclima derivato | `sources\ecoclima\complete-edqmc-72f3a18f-0.pdf` | 1.1 | 5 | PAG 1 - DIFFUSORI MUL TI-UGELLO A GEOMETRIA QUADRATA O CIRCOLARE \| SERIE EDQM - AGGIORNAMENTO 01/2021 |
| 39 | Ecoclima derivato | `sources\ecoclima\complete-edqmq-70a836ec-0.pdf` | 1.1 | 5 | PAG 1 - DIFFUSORI MUL TI-UGELLO A GEOMETRIA QUADRATA O CIRCOLARE \| SERIE EDQM - AGGIORNAMENTO 01/2021 |
| 40 | Ecoclima derivato | `sources\ecoclima\complete-edqv-b3ec9cbf-0.pdf` | 0.8 | 4 | PAG 1 - DIFFUSORI QUADRATI A 4 VIE \| SERIE EDQV EDQV-PQ - AGGIORNAMENTO 02/2024 |
| 41 | Ecoclima derivato | `sources\ecoclima\complete-edr-0cbd5275-0.pdf` | 0.6 | 4 | PAG 1 - TUBO SPIRO E RACCORDI \| SERIE EDR - AGGIORNAMENTO 01/2019 |
| 42 | Ecoclima derivato | `sources\ecoclima\complete-edr-0cbd5275-1.pdf` | 0.4 | 6 | 1 \| INSTALLAZIONE SERVOMOTORE SU SERRANDA |
| 43 | Ecoclima derivato | `sources\ecoclima\complete-edra-90b29d07-0.pdf` | 1.1 | 6 | PAG 1 - DIFFUSORI CIRCOLARI A CONI REGOLABILI \| SERIE EDRA / EDRA-PQ - AGGIORNAMENTO 01/2021 |
| 44 | Ecoclima derivato | `sources\ecoclima\complete-edrc-57846358-0.pdf` | 1.3 | 6 | PAG 1 - DIFFUSORI A GEOMETRIA VARIABILE \| SERIE EDRC - EDRCS - EDRC-PQR - EDRCS-PQR - AGGIORNAMENTO 01/2021 |
| 45 | Ecoclima derivato | `sources\ecoclima\complete-edrcs-6bb5bdc1-0.pdf` | 1.3 | 6 | PAG 1 - DIFFUSORI A GEOMETRIA VARIABILE \| SERIE EDRCS THERM - EDRCS-PQR THERM - AGGIORNAMENTO 01/2021 |
| 46 | Ecoclima derivato | `sources\ecoclima\complete-edrf-91af43f6-0.pdf` | 1.4 | 5 | PAG 1 - DIFFUSORI A GEOMETRIA FISSA \| SERIE EDRF - EDRFQ - AGGIORNAMENTO 01/2021 |
| 47 | Ecoclima derivato | `sources\ecoclima\complete-edrfb-fd67b8d4-0.pdf` | 1.5 | 5 | PAG 1 - DIFFUSORI A GEOMETRIA FISSA \| SERIE EDRFB - EDRFQB - AGGIORNAMENTO 01/2021 |
| 48 | Ecoclima derivato | `sources\ecoclima\complete-edsc-c-29c7607a-0.pdf` | 3.9 | 11 | ACCESSORI \| REGOLATORI |
| 49 | Ecoclima derivato | `sources\ecoclima\complete-edsc-c-29c7607a-1.pdf` | 2.9 | 12 | ACCESSORI \| REGOLATORI |
| 50 | Ecoclima derivato | `sources\ecoclima\complete-edsc-c-96ed3c92-0.pdf` | 3.9 | 11 | ACCESSORI \| REGOLATORI |
| 51 | Ecoclima derivato | `sources\ecoclima\complete-edsc-c-96ed3c92-1.pdf` | 2.9 | 12 | ACCESSORI \| REGOLATORI |
| 52 | Ecoclima derivato | `sources\ecoclima\complete-edu-s-381f4e08-0.pdf` | 1.2 | 4 | PAG 1 - DIFFUSORI A UGELLO ORIENTABILI A LUNGA GITTATA CON SERRANDA \| SERIE EDU/S - EDU/SM - AGGIORNAMENTO 01/2023 |
| 53 | Ecoclima derivato | `sources\ecoclima\complete-edub-67f21c59-0.pdf` | 0.3 | 2 | PAG 1 - DIFFUSORI A UGELLO ORIENTABILI A LUNGA GITTATA \| SERIE EDUB - AGGIORNAMENTO 01/2024 |
| 54 | Ecoclima derivato | `sources\ecoclima\complete-ega-52b2b5ac-0.pdf` | 1.5 | 3 | PAG 1 - GRIGLIE DI RIPRESA IN ALLUMINIO PASSO 25 mm CON FIL TRO \| SERIE EGA 1-4 - AGGIORNAMENTO 01/2023 |
| 55 | Ecoclima derivato | `sources\ecoclima\complete-ege-27a78c0a-0.pdf` | 3.3 | 5 | PAG 1 - VMC VENTILAZIONE MECCANICA CONTROLLATA \| SERIE EASY BOX / EGE - AGGIORNAMENTO 01/2024 |
| 56 | Ecoclima derivato | `sources\ecoclima\complete-egf-d3ca77e7-0.pdf` | 2.6 | 5 | PAG 1 - GRIGLIA FORELLINATA \| SERIE EGF - AGGIORNAMENTO 01/2023 |
| 57 | Ecoclima derivato | `sources\ecoclima\complete-egf-push-37f87618-0.pdf` | 1.7 | 3 | PAG 1 - GRIGLIA FORELLINATA CON FIL TRO \| SERIE EGF-PUSH - AGGIORNAMENTO 01/2023 |
| 58 | Ecoclima derivato | `sources\ecoclima\complete-egff-2fe3d348-0.pdf` | 5.8 | 13 | PAG 1 - GRIGLIE FORELLINATE SENZA CORNICE \| SERIE EGFF - AGGIORNAMENTO 01/2025 |
| 59 | Ecoclima derivato | `sources\ecoclima\complete-egfr-dfc7c014-0.pdf` | 1.2 | 4 | PAG 1 - GRIGLIA FORELLINATA CON CORNICE DA 15 mm \| SERIE EGFR - AGGIORNAMENTO 01/2025 |
| 60 | Ecoclima derivato | `sources\ecoclima\complete-egfr-push-484da106-0.pdf` | 1.5 | 3 | PAG 1 - GRIGLIA FORELLINATA CON FIL TRO E CORNICE INTERNA DA 15 mm \| SERIE EGFR-PUSH - AGGIORNAMENTO 01/2024 |
| 61 | Ecoclima derivato | `sources\ecoclima\complete-egq-push-5aa04e92-0.pdf` | 1.1 | 5 | PAG 1 - GRIGLIE DI RIPRESA A MAGLIA QUADRA 13X13 mm CON \| FIL TRO SERIE EGQ-PUSH - AGGIORNAMENTO 01/2024 |
| 62 | Ecoclima derivato | `sources\ecoclima\complete-egq1-4-60d8c91b-0.pdf` | 1.7 | 4 | PAG 1 - GRIGLIE A MAGLIA QUADRA CON FIL TRO \| SERIE EGQ1-4 - AGGIORNAMENTO 01/2024 |
| 63 | Ecoclima derivato | `sources\ecoclima\complete-egqr-push-d7e849e1-0.pdf` | 0.8 | 3 | PAG 1 - GRIGLIE DI RIPRESA A MAGLIA QUADRA 13X13 mm CON FIL TRO E CORNICE INTERNA DA 15 mm \| SERIE EGQR-PUSH - AGGIORNAMENTO 01/2024 |
| 64 | Ecoclima derivato | `sources\ecoclima\complete-epsp-a5a66e50-0.pdf` | 1.4 | 3 | PAG 1 - PLENUM REALIZZATO IN POLISTIROLO STAMPATO \| SERIE EPSP - AGGIORNAMENTO 01/2024 |
| 65 | Ecoclima derivato | `sources\ecoclima\complete-erdr-1151004a-0.pdf` | 2.9 | 7 | PAG 1 - REGOLATORE DI PORTATA IN ABS PER CANALE CIRCOLARE \| SERIE ERDR - AGGIORNAMENTO 01/2023 |
| 66 | Ecoclima derivato | `sources\ecoclima\complete-etim-ba093a2c-0.pdf` | 0.2 | 1 | ECOCLIMA srl \| I-35010 CURTAROLO – PD Via Caduti di Russia, 19 tel. ++39.0499620344 fax ++39.0499620348 |
| 67 | Ecoclima derivato | `sources\ecoclima\complete-etim-ba093a2c-1.pdf` | 1.1 | 5 | PAG 1 - TUBO AD INDUZIONE \| SERIE ETIM - AGGIORNAMENTO 0 9/2025 |
| 68 | Ecoclima derivato | `sources\ecoclima\complete-evpmc-5cb0f75f-0.pdf` | 0.2 | 2 | PAG 1 - VALVOLE DI MANDATA E ESTRAZIONE DELL’ARIA IN ABS \| SERIE EVPMC - AGGIORNAMENTO 01/2023 |
| 69 | Ecoclima derivato | `sources\ecoclima\complete-evpmc-f85b3854-0.pdf` | 0.2 | 2 | PAG 1 - VALVOLE DI MANDATA E ESTRAZIONE DELL’ARIA IN ABS \| SERIE EVPMC - AGGIORNAMENTO 01/2023 |
| 70 | Ecoclima derivato | `sources\ecoclima\complete-evvrc-43b3a241-0.pdf` | 0.2 | 2 | PAG 1 - VALVOLE DI VENTILAZIONE PER L’ESTRAZINE DELL’ARIA \| SERIE EVVRC - EVVRB - AGGIORNAMENTO 01/2024 |
| 71 | Ecoclima derivato | `sources\ecoclima\complete-evvrc-83d74ae5-0.pdf` | 0.2 | 2 | PAG 1 - VALVOLE DI VENTILAZIONE PER L’ESTRAZINE DELL’ARIA \| SERIE EVVRC - EVVRB - AGGIORNAMENTO 01/2024 |
| 72 | Global | `sources\global-listino-2026.pdf` | 2.5 | 32 | RADIATORI IN ALLUMINIO \| Listino Prezzi |
| 73 | Global | `sources\global-oscar-certificate.pdf` | 0.7 | 4 | — |
| 74 | Global | `sources\global-vip-certificate.pdf` | 0.4 | 2 | — |
| 75 | HVAC | `sources\hvac\gree-eu-catalogue.pdf` | 13.8 | 53 | — |
| 76 | HVAC | `sources\hvac\gree-service.pdf` | 23.9 | 210 | 1 \| U-Match 6 SERIES UNIT SERVICE |
| 77 | Splits | `sources\splits\gree-pular-sheet-2025.pdf` | 11.6 | 10 | SISTEMA DI PURIFICAZIONE \| COLD PLASMA PLUS |
| 78 | Splits | `sources\splits\mitsubishi-ay-service-15-20.pdf` | 4.2 | 46 | INDOOR UNIT \| SERVICE MANUAL |
| 79 | Splits | `sources\splits\mitsubishi-ay-service-25-50.pdf` | 5.9 | 52 | Models \| MSZ-AY25VG - ET1 |
| 80 | Splits | `sources\splits\mitsubishi-dx-2025.pdf` | 39.4 | 132 | Guida pratica \| all’installazione DX |
| 81 | Zehnder | `sources\zehnder-alban.pdf` | 1.6 | 6 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 82 | Zehnder | `sources\zehnder-archibald.pdf` | 1.3 | 4 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 83 | Zehnder | `sources\zehnder-aura.pdf` | 2.0 | 8 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 84 | Zehnder | `sources\zehnder-chime.pdf` | 1.0 | 4 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 85 | Zehnder | `sources\zehnder-foliobelt.pdf` | 3.1 | 6 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 86 | Zehnder | `sources\zehnder-foliohybrid.pdf` | 1.6 | 4 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 87 | Zehnder | `sources\zehnder-pera.pdf` | 2.7 | 6 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 88 | Zehnder | `sources\zehnder-quaro.pdf` | 5.6 | 6 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 89 | Zehnder | `sources\zehnder-ribbon.pdf` | 5.2 | 6 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 90 | Zehnder | `sources\zehnder-rodatwist.pdf` | 2.7 | 4 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 91 | Zehnder | `sources\zehnder-tetris.pdf` | 2.4 | 6 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 92 | Zehnder | `sources\zehnder-valve-finishes.pdf` | 1.9 | 14 | Listino 04/2024 - Prezzi in Euro Iva esclusa \| 1 |
| 93 | Zehnder | `sources\zehnder-vitalobar.pdf` | 1.7 | 4 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |
| 94 | Zehnder | `sources\zehnder-vitalospa.pdf` | 0.9 | 4 | Listino 06/2026 - Prezzi in Euro Iva esclusa \| 1 |

---

## Appendice C — 47 documenti con più pagine citate

| Produttore | Documento | Pagine citate | Pagina manifest | Elenco pagine |
|---|---|---:|---:|---|
| Mitsubishi Electric | https://library.mitsubishielectric.co.uk/pdf/download_full/1050 | 44 | 57 | 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 49, 50, 51, 52, 53, 54, 55, 57 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/Catalogo-Radiatori-e-Scaldasalviette-IT-2025.pdf | 19 | 107 | 55, 57, 61, 63, 65, 67, 69, 71, 75, 77, 81, 83, 89, 91, 93, 95, 99, 105, 107 |
| Daikin | https://www.daikin.it/content/dam/DACI-Internet/Download/residenziale/20251117%20Tabelle%20di%20Combinazione%202025_%2017-11.pdf | 18 | 31 | 5, 6, 7, 8, 10, 12, 14, 15, 18, 19, 20, 21, 26, 27, 28, 29, 30, 31 |
| Daikin | https://www.daikin.it/content/dam/DACI-Internet/Download/catalogo-generale-2025/202501%20Catalogo%20Residenziale%2020250429.pdf | 17 | 117 | 47, 49, 51, 54, 55, 57, 90, 107, 108, 111, 117, 137, 160, 166, 174, 190, 193 |
| Mitsubishi Electric | https://library.mitsubishielectric.co.uk/pdf/download_full/5518 | 7 | 49 | 48, 49, 50, 51, 53, 54, 55 |
| LG | https://www.lg.com/gr/business/download/airsolution/Multi_Split_Leaflet%5B20210524_181956643%5D.pdf | 7 | 16 | 9, 10, 11, 12, 13, 14, 16 |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SCP/Free_Match_UE_scheda_prodotto_2026.pdf | 7 | 15 | 7, 8, 9, 11, 13, 15, 17 |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SCP/GREE_Brochure_VersatiV_2025.pdf | 6 | 20 | 8, 10, 12, 14, 16, 20 |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/Documents/SER/service%20manual%20for%20new%20free%20match%2014-28K_rev01.pdf | 5 | 8 | 4, 5, 6, 7, 8 |
| Zehnder | https://www.zehnder.it/download/e80c0bebc9654d1ea2faa5304a36fc4c | 5 | 28 | 6, 12, 18, 24, 28 |
| Innova | https://rep.innova.it/downloads/cataloghi/INNOVA_CATALOGO%20AIRLEAF_2026_260515170522.pdf | 4 | 42 | 40, 41, 42, 43 |
| Olimpia Splendid | https://www.olimpiasplendid.it/Downloadfile/IT_Bi2 | 4 | 24 | 12, 20, 22, 24 |
| Zehnder | https://www.zehnder.it/download/068ebfcd677a4efe9cb32a78d990c82d | 4 | 9 | 6, 7, 8, 9 |
| Aermec | https://www.aermec.com/download?id=22888 | 3 | 16 | 14, 15, 16 |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/gree.argoclima.com/Brochure_RESIDENZIALE_Gree_2026_web.pdf | 3 | 14 | 14, 24, 32 |
| Zehnder | https://www.zehnder.it/download/177d3e4b8edd4d8fb9fec3e5a6c2b7e4 | 3 | 8 | 4, 5, 8 |
| Zehnder | https://www.zehnder.it/download/2add8fa6f23d4ca3aa0f01f67f70c8a1 | 3 | 12 | 6, 7, 12 |
| Zehnder | https://www.zehnder.it/download/40793b245fd84b70a3555976f7939880 | 3 | 12 | 6, 7, 12 |
| Zehnder | https://www.zehnder.it/download/3a560e1642af45899ccf6c0022e0fb6f | 3 | 8 | 6, 7, 8 |
| Zehnder | https://www.zehnder.it/download/0713d3770530497f8188f9e410d842b8 | 3 | 6 | 3, 4, 6 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/EN-Cordivari_TEC-Scheda-Tamara-Tandem-Horizontal_N-8-202.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Rosy-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Rosy-Tandem-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Alice-18-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-Alice-18-Tandem-OR_R-04-2026.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Alice-22-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Alice-22-Tandem-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Alice-25-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Alice-25-Tandem-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Doriana-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Giada-18-inox-lucido-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Giada-18-inox-satinato-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Karin-VX-orizzontale_05-2025-1.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Karin-VX-Tandem-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Cordivari | https://www.cordivari.it/wp-content/uploads/2023/10/IT-Cordivari_TEC_Scheda-tecnica-radiatore-Tamara-orizzontale_05-2025.pdf | 2 | 4 | 3, 4 |
| Ecoclima | https://www.ecoclima.com/attach/Scheda%20tecnica%20EDLS-EDLSB%20rev%203-2025%20IT/attachment-translations/scheda-tecnica-edls-edlsb-rev-3-2025-it.pdf | 2 | — | 5 |
| Ecoclima | https://www.ecoclima.com/attach/Scheda%20tecnica%20EGA/attachment-translations/ega-scheda-tecnica-rev-1-2024_it.pdf | 2 | 2 | 2, 3 |
| Gree | https://gree-bulgaria.com/manuals/service/U-Match_6_technical_sales_guide.pdf | 2 | 36 | 35, 36 |
| Lazzarini | https://docga.plateforme-services.com/api/download/variant_documents_5d77b642-bd28-4767-97e2-f5b1c210a8a0/i9j4Xef8em2500zJDfUxx-8YCi0v24OZ | 2 | 4 | 3, 4 |
| Mitsubishi Electric | https://climatizzazione.mitsubishielectric.it/sites/default/files/2025-08/MSZ_AY_ITA_web.pdf | 2 | 19 | 2, 19 |
| Gree | https://service.argoonline.it/area_riservata/WebDocTec/gree.argoclima.com/Brochure_PULAR_2026_web.pdf | 2 | 15 | 14, 15 |
| Mitsubishi Electric | https://climatizzazione.mitsubishielectric.it/sites/default/files/2024-11/Scheda%20tecnica%20MXZ-F%20-%20191124.pdf | 2 | 2 | 1, 2 |
| La Nordica Extraflame | https://storage.onpage.it/ffa738277b3d7a8e068742bad97292ac20221fc6/004305002-000%20CEMI%20ISETTA%20CC.165%5BL271%5D.pdf | 2 | 1 | 1, 4 |
| Zehnder | https://www.zehnder.it/download/95c6f47bc56841ea875caa1cd429643e | 2 | 5 | 4, 5 |
| Zehnder | https://www.zehnder.it/download/3b4d564867ab4c6eb962f50a9c65151c | 2 | 5 | 4, 5 |
| Zehnder | https://www.zehnder.it/download/be80108b6d9845f1809d765587bc1254 | 2 | 7 | 6, 7 |
| Zehnder | https://www.zehnder.it/download/a75f07c10ef342b6977420e8a583751a | 2 | 7 | 6, 7 |

Nota: la riga Ecoclima EDLS conta due valori di pagina, di cui uno `null` (citazione di famiglia); l'elenco mostra solo la pagina numerica. La riga resta nel conteggio dei 47 documenti multi-pagina perché il catalogo usa sia `null` sia la pagina 5.

---

## Appendice D — File di audit e comandi

Gli script e i dump completi sono in `.cache/` (non versionata):

- `.cache/audit-documents.mjs` → `.cache/audit-documents.json` (manifest, file locali, citazioni, incoerenze);
- `.cache/audit_provenance.py` → `.cache/audit-provenance.json` (hash, pagine, magic bytes, copie duplicate);
- `.cache/audit-current.mjs`, `.cache/audit-tables.mjs`, `.cache/make-tables.mjs` (tabelle e classificazione corrente/storico);
- `.cache/url-status.mjs` → `.cache/url-status.json` (571 URL, stato HTTP, redirect);
- `.cache/uncited_pdfs.py` → `.cache/uncited-pdfs.json` (PDF non citati, pagine, titolo).

Comandi di verifica:

```powershell
npm run catalog:sources:check
npm run catalog:sources:missing
node .cache/audit-documents.mjs
python .cache/audit_provenance.py
node .cache/url-status.mjs
```

Nessun comando ha modificato cataloghi, fonti o codice. Il presente report è l'unico file aggiunto al repository.
