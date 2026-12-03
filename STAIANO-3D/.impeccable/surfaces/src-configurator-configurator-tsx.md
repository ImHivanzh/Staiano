---
version: 1
slug: "src-configurator-configurator-tsx"
primary_target: "src/configurator/Configurator.tsx"
related_targets: ["src/app/globals.css","src/configurator/viewer3d/Viewer3D.tsx","src/configurator/viewer3d/Viewer3D.module.css","src/configurator/viewer3d/ProductTools.module.css","src/configurator/properties/inspector.css","src/app/accedi/route.ts"]
---

# Configuratore Staiano HVAC

Modalità: Operate. Priorità confermata: progettazione 2D/3D, spazio al modello e comandi chiari. Sviluppo diretto con verifica desktop e mobile, scelto dall’utente.

## Grounded directions

1. Studio di progettazione: superfici bianche e strumenti compatti; familiare agli operatori, ma vicino alla UI precedente.
2. Pubblicazione architettonica: misure ordinate e ampio respiro; gerarchia precisa, meno densa.
3. Segnaletica Staiano: blu del marchio, accenti ciano e percorsi leggibili; riconoscibile anche senza contenuto.
4. Scheda tecnica di prodotto: superfici fredde, dati tabulari e separatori; utile per cataloghi e proprietà.
5. Segnaletica degli edifici: palette blu e bianco, selezioni nette; orientamento rapido tra piani e stanze.
6. Atlante tecnico degli impianti: blu profondo, bianco e fondo azzurro; l’ambiente selezionato collega navigazione, modello e dati con lo stesso stato cromatico.
7. Indice dei materiali: neutrali minerali e campioni reali; adatto ai prodotti ma meno al disegno quotidiano.

## Direction contract

THESIS: Atlante tecnico. Il modello è lo spazio di lavoro principale; i comandi si raccolgono per compito e non coprono il centro del modello.

OWN-WORLD: Navigazione blu profondo, azioni blu Staiano, selezioni azzurre e superfici bianche. Inter locale per testi e comandi; numeri tabulari per misure. Bordi leggeri, pannelli piatti, ombra soltanto per elementi sovrapposti.

STORY: L’operatore crea o importa la pianta, seleziona un ambiente, modifica i dati e inserisce gli apparecchi senza perdere la vista del progetto. Errori, salvataggio e controlli mantengono significato e visibilità.

FIRST VIEWPORT: Sidebar desktop di 208 px. Intestazione con salvataggio, Avvia/Apri/Riprendi wizard, Nuovo e File. Modifica contiene selezione oggetti, importazione e operazioni; Opzioni 2D raccoglie griglia e agganci. Nel 3D tre menu: Vista 3D, Aspetto e Aggiungi apparecchio. Nessuna barra apparecchi inferiore. Modello centrale, proprietà richiudibili a destra e sotto il canvas su mobile.

FORM: Direzione 6 della lista. Seed 6b4c28d4; direzione scelta su delega esplicita dell’utente. Sviluppo code-led confermato. Firma: selezione coordinata tra ambiente, geometria e proprietà; apertura del pannello prodotti con movimento breve e ridotto con prefers-reduced-motion.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Scope and preservation

Shell, pagina iniziale, accesso, comandi 2D/3D, pannelli prodotti, proprietà e stili condivisi dell’app. Non modificare public/sistema.css, formule, rendering fisico, cataloghi, autenticazione o archiviazione. Conservare modifiche locali precedenti. Nessun raster nuovo richiesto.

## Simplificazione richiesta dall’utente

Feedback: troppi pulsanti in alto e in basso, percorso poco chiaro, pulsante di avvio wizard assente. La configurazione guidata ora si avvia anche senza importare, apre le proprietà e conserva il passaggio già salvato. File raccoglie salvataggio, esportazione e documenti; Modifica raccoglie operazioni sugli oggetti. Menu alternativi si chiudono all’apertura del successivo, con Escape o clic esterno. Palette e dati restano invariati.

## Estensioni consegnate: disegno ed esportazione

Disegno mantiene Muro dritto (L, nome accessibile preesistente “Disegna muro”) e aggiunge Muro curvo (U). Tre clic definiscono inizio, fine e punto di passaggio; l’anteprima accompagna il terzo punto. Escape annulla e Annulla rimuove la curva con una sola operazione. I segmenti condividono curveId per la selezione complessiva e riusano la geometria a corde compatibile con modello, salvataggio, PDF e SKP. Non sono archi analitici per fabbricazione.

File > Scarica modello SKP esporta soltanto il piano attivo e lo sfondo importato calibrato, usando le mesh effettive di architettura, apparecchi, plenum e canali. Il comando mostra lo stato “Preparazione SKP…”; colori geometrici conservati, texture PBR escluse. Il server Windows richiede SketchUp installato e il bridge locale compilato. Il viewer e i render PDF condividono terreno, fondazioni e affinamenti di luce e materiali; la vista cliente segue orbita, zoom e spostamento dell’operatore.

Verifica riferita dal passaggio d’implementazione: 58 test unitari mirati, test browser combinato PDF/SKP/3D/camera e prova disegno/salvataggio/annullamento curva superati. Evidenze visive: `.impeccable/review/curved-walls.png`, `.impeccable/review/customer-view/desktop.png`, `.impeccable/review/customer-view/ipad.png` e `.impeccable/review/scene/house-oak-cutaway.png`. Nessun cambiamento a cataloghi, dati sorgente o calcoli. L’icona Windows deriva dal logo SVG esistente, senza raster generativi.

## Ricostruzione automatica 2D

L'importazione mantiene il mondo visivo esistente e mostra una bozza 2D già selezionata quando il runtime locale Raster2Seq trova una struttura coerente. I muri si allineano alle tracce dell'immagine originale; stanze e superfici usano il motore geometrico del programma. L'operatore conferma una misura reale prima di importare. I varchi visibili restano aperture proposte, con tipo e quote verticali da verificare; tutti gli oggetti restano modificabili. Scanner e dettagli tecnici si richiudono dopo il riconoscimento per lasciare visibili pianta e calibrazione. La chiusura del dialogo annulla il processo locale e rimuove l'immagine temporanea. Senza runtime avanzato resta disponibile il riconoscitore nel browser. Evidenze PC/iPad e importazione: `.impeccable/review/automatic-plan/`. Verifiche: 89 test unitari mirati; importazione di due stanze con aperture, salvataggio/riapertura e annullamento provati nel browser. Nessuna nuova identità, font o immagine generativa.

## Scheda di configurazione dell'elemento 3D

Il dialogo «Configura elemento 3D», che si apre selezionando un plenum o un pilastro nel modello, non è più un foglio da 1440 px con i campi larghi quanto lo schermo. `FullscreenDialog` accetta ora `size="sheet" | "compact"`: la scheda compatta misura 940 px su PC e 820 px su iPad, cresce con il contenuto e tiene una colonna di lettura di 780 px.

La testata porta nome dell'elemento, collegamento e schema del corpo in una cornice; le quote dello schema stanno sotto il disegno come testo a 12.5 px con numeri tabulari, non più come etichetta da 7 px dentro il disegno. Il modulo è diviso in due sezioni dichiarate, «Stacchi» e «Corpo»: i campi numerici stanno a coppie, i campi che spiegano un vincolo portano la spiegazione accanto al controllo, la nota è una textarea a tutta riga e il comando «Applica plenum» resta agganciato in basso come barra primaria blu. Le etichette tornano alla misura del sistema (12.5 px, peso 600, testo pieno) da 11.5 px grigie; su iPad i controlli salgono a 42 px.

Il pannello laterale 2D usa gli stessi gruppi in colonna singola: etichette leggibili, fieldset senza riquadro, azioni dell'elemento (Ruota 90°, Blocca elemento) sulla stessa riga. Il campo «Nota stacchi» è una textarea a due righe.

Verifiche: scheda a 1920×1080 e 1024×768 senza scorrimento orizzontale, campi 380 px, etichette 12.5 px, barra d'azione sticky 48 px, pannello laterale a 339 px con campi 299 px. Test browser superati: `viewer3d-configuration`, `plenum-from-machine`, `fan-coil-ceiling`, `fullscreen-configuration` e `project-sharing`; due asserzioni stantie di `fullscreen-configuration` ed `ecoclima-listino` sono state riallineate al nome reale del popup («Preventivo materiali»). Evidenze: `.cache/ui-audit/dialog-1920.png`, `.cache/ui-audit/dialog-only-1920.png`, `.cache/ui-audit/dialog-1024.png`, `.cache/ui-audit/sidebar-2d.png`. Nessuna modifica a formule, cataloghi, dati o `public/sistema.css`.

## Navigazione 3D e inquadrature

La vista 3D espone ora le tre inquadrature come segmento sempre visibile in testa alla barra (`Prospettiva`, `Interna`, `Alto`), non più dentro il menu «Vista 3D»: stato attivo ciano, etichette nascoste sotto 1100 px (restano tooltip e nomi accessibili «Vista prospettiva/interna/dall'alto»), tasti 1/2/3 come scorciatoia. Il menu conserva solo «Adatta vista» e «Avvicina selezione».

«Vista interna» è una vera prima persona: trascinare guarda intorno (pitch fino a quasi zenit/nadir, yaw libero), WASD cammina, Q/E cambia quota, rotella va avanti/indietro, due dita su iPad pizzicano per avanzare. L'orbita è spenta solo lì; il target resta due metri davanti alla camera per non rompere WASD, posa salvata e Vista Cliente. Uscendo si torna all'orbita o alla vista d'insieme.

La vecchia riga di suggerimenti è diventata una guida contestuale con bussola: la riga cambia con la modalità (orbita, interna, pianta; gesti su puntatore coarse), il pannello «?» elenca tutte le scorciatoie. La bussola ruota con la camera via CSS custom property, senza rirender React; F4 e il render da 15 s restano visibili nella guida. Il comando «Configura percorsi» lascia 196 px alla riga di stato, evitando la sovrapposizione a 1024 px.

Evidenze: `.impeccable/review/3d-navigation/desktop-perspective.png`, `desktop-help.png`, `desktop-interior-up.png`, `desktop-top.png` (faretti accesi), `desktop-f4.png`, `ipad-toolbar.png`, `plenum-straight.png`. Verifiche: `tsc --noEmit` pulito; unitarie `navigation-help`, `interior-look`, `interior-lights`, `camera-move`, `trapezoidal-plenum-shell`, `attached-plenums`, `collisions` (88 test verdi); browser `viewer3d.spec` (vista prospettiva/dall'alto), F4 completato in 15,6 s sul banco di prova 1920×1080.

Correzioni collegate nella stessa consegna: il plenum EDLS/EDLH nasce dritto (il trapezio resta con Forma = Trapezoidale) e la didascalia dell'elemento selezionato dice «Plenum EPI-EDL», non più «Split». Nessun nuovo token, font o raster generativo; `public/sistema.css`, cataloghi, formule e calcoli restano invariati.

Build locale installata su questa postazione: `a0b70ae4` (commit `2740184`). Verifica sull'EXE installato: PL3 EPI-EDL 1000×240×149 è una scatola dritta, non più il trapezio; evidenza `.impeccable/review/3d-navigation/installed-plenum-straight.png`. Il task di aggiornamento confronta il commit del pacchetto pubblicato con quello attivo: finché resta `2740184` non sostituisce questa build locale.

Build locale installata: `e517c9bb` (EXE sha `afb5076f…`, commit `2740184`). Il boot non apre più l'ultimo progetto con il percorso pesante: `getStored` legge il record corrente e `loadStored` lo mostra com'è, caricando solo i cataloghi referenziati; il ricalcolo completo resta per import e modifiche. Misura sul banco installato: 10,1 s dal reload con archivio popolato, contro 31,4 s. La schermata «Apertura archivio locale…» è centrata (`margin: 48px auto`, contenuto centrato) e senza bordo tratteggiato. Evidenza: `.impeccable/review/3d-navigation/boot-final.png`.

## Scheda Aspetto, icone degli apparecchi e ombra al rilascio

La scheda «Aspetto» della vista 3D è divisa in tre gruppi dichiarati — **Vista**, **Pavimento**, **Luce** — separati da un filetto, con titoli a 11 px maiuscoli e righe da 30 px. Il selettore della finitura ha ora un'intestazione («Pavimento»); prima era un «Rovere chiaro» senza contesto. In «Luce», «Studio» è un interruttore a pillola accanto al titolo del gruppo e le stagioni sono una griglia 2×2 con stato selezionato azzurro: i pulsanti nativi, privi di stato e con «Inverno» che andava a capo, non spiegavano cosa facessero. Sotto le stagioni una riga dice «Sole per stagione: ora e nord qui sotto», e la riga di stato finale distingue «Sole 42° sopra l'orizzonte · ombre reali dalle aperture» da «Luce da studio: il sole è spento». Nomi accessibili invariati (`Studio`, stagioni, `Ora del giorno`, `Rotazione del nord`, `Finitura pavimento`), così i test browser esistenti continuano a trovarli. Sotto 640 px righe e stagioni salgono a 36 px.

Le icone degli apparecchi (`EquipmentIcon`) sono state ridisegnate perché a 22 px non si distinguevano: macchina canalizzata con i due canali in linea, radiatore a elementi, cassetta con ventola e aria sui quattro lati, split con flusso verso il basso, VRV con due ventole, pompa di calore verticale con scambio termico, plenum con attacco tondo e canale rettangolare, bocchetta a lamelle. Tratto portato a 2 e lato a 24 px; «Trave» e «Finto pilastro» non riusano più l'icona del pilastro ma hanno forme proprie (`beam`, `drywall`). Nella barra verticale degli strumenti (`≥1100 px`, puntatore fine) il nome del comando compare accanto al pulsante appena lo si punta, con `content: attr(aria-label)`: si legge cosa fa senza attendere il tooltip del browser.

Nella barra laterale dell'applicazione le icone di navigazione sono passate a `weight="bold"`, con tono `--nav-icona` (#e2edf6) per le voci spente, e in modalità compatta il credito «made by ivanbuonocore.dev» non sborda più nella colonna da 60 px. Il token `nav-icona` è registrato in DESIGN.md.

Per l'ombra: durante un trascinamento la mappa del sole resta ferma (`shadow.autoUpdate = false`) e si rifà una volta al rilascio con `needsUpdate` e `invalidate()`; la chiave delle ContactShadows usa `committedShadowKey`, aggiornata solo quando il preview è chiuso. Un `pointerup`/`pointercancel` su finestra chiude il preview se il rilascio cade fuori dalla scena. Le icone sono state confrontate su un foglio di prova a 24 e 48 px e la scheda resa a 268 px in stato Studio e Sole; `tsc` pulito sui file toccati e Prettier applicato. Nessuna modifica a formule, cataloghi o `public/sistema.css`.

## Scheda plenum nella colonna 2D

La colonna laterale del plenum è ora una scheda tecnica. Il nome sta a 17 px con la targhetta del codice e del modello («PL1 · EPI-EDL»); sotto, la relazione con la bocchetta e la nota di quotazione a 12.5 e 11.5 px, con «Apri la bocchetta» come chip secondario nella stessa riga d'azione. Lo schema del corpo vive in una cornice (`--carta-2`, bordo `--bordo`, raggio `--r`) e la quota `600 × 200 mm · h 200` sta sotto un filetto, non più appesa al disegno.

Le sezioni «Stacchi», «Corpo» e «Percorso» hanno intestazioni maiuscole da 11 px, 700, tracking 0.06em. I campi numerici stanno a coppie (larghezza/altezza, numero/diametro stacchi) in una griglia a due colonne; select, checkbox e note occupano la riga intera. «Applica plenum» è una barra blu da 40 px agganciata in fondo alla colonna mentre si scorre, con ombra soft verso l'alto; «Elimina plenum» resta l'uscita secondaria a fondo scheda. Il dialogo compatto 3D conserva la sua scheda: targhetta condivisa, titolo a 19 px e comando primario da 48 px.

Evidenze: `tmp/preview/sidebar-1920.png`, `sidebar-1024.png`, `sidebar-sticky.png`, `sidebar-scroll-0/1/2.png`. Verifiche: `tsc --noEmit` pulito; 65 test unitari mirati; flussi Playwright temporanei per apertura pannello a 1920×1080 e 1024×768, applicazione dal comando agganciato (portCount 2 esportato) e posizione sticky a filo del pannello. Nessun nuovo token, font o raster; `public/sistema.css` invariato.

## Barra laterale e scheda della parete

La barra laterale conserva il blu profondo #183249 e la larghezza di 208 px, con contenuto e voci invariati: il marchio sta su un filetto (rgb(255 255 255 / 10%)), il sottotitolo scende a 10.5 px al 72%, il credito passa dal marchio al pie' di pagina (nascosto nella modalita compatta e sotto 900 px, dove esiste gia' la barra orizzontale). Le etichette di gruppo sono maiuscole da 10 px, 620, tracking 0.08em, con 18 px sopra e 6 sotto. Le voci di navigazione scendono a 36 px con icone a 18 e testo 13 px; l'attivo e' una tinta ciano rgb(105 202 250 / 16%) con icona #7ad4ff e testo #f3f9fe, l'hover e' bianco al 7%. Il contatore Controlli e' una pillola da 18 px con numeri tabulari. Il selettore piano e' un campo da 32 px su bianco al 6%, "Aggiungi piano" una riga da 30 px; gli ambienti sono una riga da 32 px con icona 16, nome 12.5 troncato e superficie 10.5 tabulare a destra; l'ambiente scelto ha la stessa tinta ciano con bordo rgb(105 202 250 / 35%). Il pie' di pagina porta nome utente 12 px 600, "Archivio sul dispositivo" 10.5 e il credito 9.5 al 55%.

La scheda della parete (.proprieta dentro .pannello-progetto) segue la grammatica della scheda plenum: testata da 17 px 650 con sottotitolo 11.5; la riga "Blocca elemento" scende a 12 px; le sezioni richiudibili hanno summary 12.5 px 600 con segno a 18 px; il corpo ha un titolo di gruppo "Dimensioni" da 10.5 px maiuscolo e il form campi-muro in griglia a due colonne, con lunghezza a tutta riga, tipo e spessore a coppia, nota 11.5 e "Applica parete" blu su tutta la colonna. "Estremi, angolo e divisione muro" passa dopo i campi principali. Il dialogo compatto resta invariato.

Aggiunta: la falsa trave cava puo' nascere da due o piu' muri selezionati ("Falsa trave sui muri" nel menu Modifica): un segmento per muro sul filo interno, stesso chainId, un solo codice TRV, selezione di gruppo in pianta.

Evidenze: tmp/preview/sidebar-new-1920.png, sidebar-new-1024.png, sidebar-mobile.png, sidebar-compact.png, wall-inspector.png, wall-inspector-3d.png, beam-chain.png, beam-chain-3d.png. Verifiche: tsc pulito, 16 test unitari mirati (beam-chain, selezione, codici, default bocchette), Playwright su 3016 per TRV1 su tre segmenti senza stanza nuova e schermate a 1920/1024/820/compatta. public/sistema.css invariato.

## Barra 2D, scheda ventilconvettore e bilancio aeraulico

La barra superiore del 2D è ora tre gruppi dichiarati separati da filetti: Comandi (Modifica, Opzioni 2D come menu quieti con caret, Flessibili come interruttore), Vista (segmento 2D/3D/Ibrida con attivo blu) e Schermo (Trasparenza con etichetta, Proprietà, Vista cliente). A 1600 px stanno su una riga, a 1280 la descrizione sparisce, a 1024 restano su una riga con le sole icone per Proprietà e Vista cliente. Altezza 48 px, bottoni 32 px, gruppi mai sotto i 44 px di bersaglio su puntatore coarse. `aria-label` di Proprietà e Trasparenza invariati; «Vista cliente» ha ora anche un nome accessibile esplicito.

La scheda del ventilconvettore segue la grammatica della scheda plenum: testata con codice modello e targhetta famiglia (17 px), relazione stanza · produttore · posa, dati di catalogo in tabella a due colonne (resa, portata, rumore, massima velocità), nota geometria. «Posizione · misure interne» è aperta per default e porta il sottotitolo «Quota, ingombri e allineamento al soffitto»; la posa è un segmento A parete/A soffitto, X e Y a coppia (una colonna sotto 1200 px), quota a tutta riga con le quote consentite. L'allineamento al soffitto è un riquadro tinto con la quota consigliata e il comando «Allinea al soffitto»; quando la quota coincide mostra «Allineato al soffitto» in verde con icona, senza un bottone disabilitato. «Aggiorna posizione» chiude il form a tutta larghezza; lo schizzo di sezione sta in cornice sotto il form, la foto di catalogo in «Ingombri, foto e scheda tecnica».

Il bilancio aeraulico non è più una frase: identità macchina (codice e modello) a sinistra, due contatori Mandata/Ripresa con barra di copertura, valore installato/richiesto e stato «Mancano X m³/h» in ambra o «Portata coperta» in verde. Il plenum mancante è una riga di avviso con icona. `role="status"` resta sul contenitore.

Evidenze: `tmp/preview/ui-prod-2d.png`, `ui-prod-topbar.png`, `ui-prod-topbar-1280.png`, `ui-prod-topbar-1024.png`, `ui-prod-panel.png`, `ui-prod-panel-lower.png`, `ui-prod-align-enabled.png`, `ui-prod-align-done.png`, `ui-prod-panel-1024.png`. Verifiche: build di produzione su `.next-update` (commit `ui-check`), `tsc --noEmit` pulito, prove Playwright sul server 3017 (allineamento da 2,72 a 2,70 m con aggiornamento del campo, pannello a 1600 e 1024, barra a 1600/1280/1024, stato «Allineato» e «Mancano»). I test E2E del progetto non sono eseguibili su questa postazione: la generazione fixture con `--import tsx` fallisce con `TransformError` (limite locale di esbuild, non del codice). Nessun nuovo token, font o raster; `public/sistema.css` invariato.

## Banco da disegno e impostazioni a metà pagina

Il piano vuoto (nessuna stanza) non nasconde più gli strumenti dentro un menu che si apriva in linea: la barra è un banco da disegno su una riga, con tre gruppi separati da filetti (puntatore; muro dritto, muro curvo, trave, falsa trave, falso pilastro; misura e sposta vista) e la creazione della stanza in fondo, con bordo proprio perché è un comando e non un modo. Ogni strumento ha lo stesso stato (fondo ciano tenue, bordo azzurro, testo blu) indipendentemente dalla classe del bottone: prima «Seleziona» e «Muro dritto» sembravano attivi insieme. La scorciatoia è un tasto da 18 px (bordo, raggio 4, numeri tabulari) che sparisce prima delle etichette; sotto 1200 px restano le icone, con la barra su una riga sola. Le tre icone dei corpi strutturali sono ora distinte (rettangolo pieno per la trave, cornice per la cassa vuota, colonne per il falso pilastro): prima tre comandi diversi avevano la stessa icona. Il menu resta nel binario strumenti della pianta con stanze.

Le impostazioni progetto sono un foglio unico largo metà pagina (max(680px, 50vw)) con le sezioni separate da filetti al posto di tre schede a tutta larghezza e dei riquadri dentro i riquadri; campi a due colonne, azioni dei muri su righe senza bordi, elenco piani senza cornice. Il foglio è un contenitore: sotto 760 px di foglio (non di finestra) campi, muri e piani passano a una colonna, così a 1024 px non si spezza il testo. In testa c'è il comando «Indietro» (freccia, etichetta, nome accessibile «Torna al progetto») che riporta all'editor.

Verifiche: `tsc --noEmit` pulito; `tests/plan-settings-chrome.spec.ts` (barra a 1920 e 1024, stati premuto/hover, foglio entro metà pagina a 1920, nessuno scorrimento orizzontale a 390, ritorno all'editor) e 65 test unitari dei ventilconvettori verdi. Evidenze: `.impeccable/review/strumenti-1920.png`, `strumenti-stati-1920.png`, `strumenti-1024.png`, `impostazioni-1920.png`, `impostazioni-1024.png`, `impostazioni-390.png`.

Nella stessa consegna, la taglia consigliata del ventilconvettore divide il carico dell'ambiente per gli apparecchi presenti (`shareUnits` in `sizeFanCoils`): due ventilconvettori nella stessa stanza prendono una taglia a testa anche quando il primo copre già tutto il carico, e l'etichetta dice «Taglia consigliata · 2 apparecchi». Copre `tests/fan-coil-share.spec.ts` con il flusso reale del pannello.

## Render F4, plenum verdi e cornice dell'esportazione

Nel render F4 i plenum isolati escono verdi (`#8fbe6d`, metallo 0.05, rugosità 0.82) invece di lamiera chiara: vale per plenum attaccati alla bocchetta, trapezoidali EDLS/EDLH, collo fino alla griglia e corpo del plenum macchina. Il plenum in ripresa resta zincato; la vista di modifica non cambia.

Il pavimento della vista non mostra più l'ombra di macchine, plenum e flessibili, che stanno sopra il controsoffitto. `withPathScene(..., { cleanFloor: true })` marca `castShadow = false` sui materiali degli impianti (`NO_PATH_SHADOW` su `DeviceMeshes` e `DuctMeshes`) e rende opaco il pavimento durante la cattura (`PATH_FLOOR` su `RoomFloor`: rugosità 1, metallo 0, clearcoat 0, `envMapIntensity` 0). Il render del dossier mantiene ombre e riflesso.

«Salva immagine» compone il PNG in una cornice di carta (`photo-brand.ts`): passe-partout pari su tre lati, filetto attorno alla fotografia, fascia con logo, STAIANO / POINT a sinistra e telefono 351 805 1095, expo@staianopoint.com, Via Scafati 311 · Sant'Antonio Abate (NA) a destra. Il nome del file resta `staiano-render-*.png`; se la composizione fallisce scarica il PNG del canvas.

Verifiche: `tsc --noEmit` pulito; unitari `path-scene` (flag ombra e pavimento, ripristino) e `photo-brand` (proporzioni, recapiti); F4 completo sul progetto reale in 1,7 minuti con export a 1684×1050. Evidenze: `tmp/preview/f4-branded.png`, `f4-floor-crop.png`, `f4-footer-zoom.png`.


Nel render F4 il pulsante Salva immagine resta disabilitato finche il denoise non ha prodotto il frame definitivo; l'HUD dichiara denoise OIDN oppure denoise bilaterale, cosi il metodo non e ambiguo. La sezione usata nel render alza i muri tagliati a 1,5 m (0,74 m nella vista normale): le pareti si leggono senza chiudere gli ambienti. Evidenze: tmp/preview/f4/photo-walls.png, test tests/photo-still.spec.ts.


Bocchette di ripresa: la misura consigliata si dimensiona sul totale macchina (portata residua), non sulla quota del singolo ambiente; la mandata resta per ambiente. Il pannello mostra installati/richiesti/restano e avvisa quando la ripresa della macchina e coperta. Fra le taglie che coprono sceglie sempre la piu piccola per superficie; a parita di superficie preferisce il rapporto 3:1. Un test su tutte le famiglie di ripresa verifica che la misura consigliata al rumore mostrato copra sempre la portata richiesta.


Per le famiglie lineari, in testa al pannello Bocchette compare la lunghezza totale teorica necessaria nella stanza con il modello e la larghezza feritoia scelti (es. 4,007 m), con il dettaglio per punto quando i punti sono piu di uno e la nota che e una lunghezza teorica prima dei moduli commerciali e degli sfridi. Test: src/configurator/systems/RoomAirTerminals.test.ts.


Plenum: il pannello offre Apri la bocchetta per le bocchette col flessibile (il loro simbolo in pianta puo finire sotto il corpo) e la voce Bocchetta diretta include anche quelle gia sul flessibile, cosi si passa da flessibile a corpo senza flessibile. Elimina plenum lascia la bocchetta in pianta senza corpo. Test: src/configurator/properties/PlenumProperties.test.ts.
