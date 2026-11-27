---
version: 1
slug: "src-configurator-systems-catalogadmin-tsx"
primary_target: "src/configurator/systems/CatalogAdmin.tsx"
related_targets: ["src/configurator/systems/CatalogAdmin.module.css","src/configurator/systems/AirTerminalCalculator.tsx","src/configurator/systems/StoveCatalog.tsx","src/configurator/systems/CommercialCatalog.tsx","src/configurator/systems/Models3DPanel.tsx","src/configurator/systems/EasyfattMappings.tsx","src/app/globals.css","public/sistema.css"]
---

# Cataloghi tecnici locali

Modalità: Operate. Revisione UI/UX della pagina raggiunta da «Cataloghi tecnici»; nessun redesign del dominio, dei dati o delle azioni.

## Obiettivo

Rendere leggibile una biblioteca tecnica molto densa: distinguere subito area, catalogo, marca e serie; dare un punto di ingresso alle sezioni lunghe; rendere le tabelle consultabili su PC e iPad; conservare fonti, revisioni, SHA-256, note e tutti i comandi esistenti.

## Struttura consegnata

- Testata di pagina con titolo, finalità e tre fatti verificabili (4 aree, fonti e revisioni tracciate, nessuna connessione richiesta). Il titolo `Cataloghi tecnici locali` resta l’`h2` verificato dai test.
- Indice verticale delle quattro aree al posto della barra di tab sottolineata. Ogni voce ha icona, etichetta, descrizione breve e stato selezionato con bordo e tinta azzurra. Sotto 900 px diventa una striscia orizzontale scorrevole con bersagli da 44 px; la terza voce resta parzialmente visibile per segnalare lo scorrimento.
- Pannello unico bianco per l’area attiva, con introduzione, collegamenti «In questa area» e sezioni separate da filetti. Le vecchie schede bianche annidate sono state appiattite; le schede prodotto sono diventate righe di catalogo con immagine a sinistra, dati a destra e tabella a tutta larghezza sotto.
- Tablist completa: `role="tablist"`, `tab`/`tabpanel`, `aria-controls`/`aria-labelledby`, roving tabindex, frecce, Home ed End. I pannelli inattivi restano come segnaposto `hidden` per rendere validi tutti i riferimenti ARIA. Il cambio area riporta lo scorrimento in cima.
- Tabelle con `<caption>` per i lettori di schermo, `scope="col"`, contenitore `role="region"` focalizzabile e larghezza minima: 460 px per le tabelle a 3–4 colonne, 720 px per quelle a 5–6 colonne. Su iPad le tabelle a 4 colonne entrano nel pannello; le altre scorrono dentro il proprio contenitore, non nella pagina.
- Gerarchia tipografica: `h2` 26 px, `h3` di sezione 20 px, `h4` di marca/serie 15–16 px, `h5` per le serie split e i comandi. Titoli con `text-wrap: balance`, testi con `pretty`, misure e conteggi con numeri tabulari.
- Fonti split raccolte in un disclosure per marca («Fonti ufficiali · n documenti») invece di occupare ogni testata; tutti i link, revisioni, SHA e date restano presenti. I collegamenti «Funzionalità documentate» e «Foto originale» restano visibili su ogni serie.
- Stato vuoto per ogni area quando l’array corrispondente è vuoto: icona, messaggio «Nessun dato locale per …» e indicazione di verificare l’aggiornamento. Nessun dato fittizio.
- Stati di hover, focus, aperto/chiuso dei disclosure, tab selezionata e tabella focalizzata. Le transizioni sono brevi; `prefers-reduced-motion` del foglio condiviso le annulla.

## Decisioni

- L’indice verticale è la scelta principale: su 1920 px il pannello conserva una misura di lettura utile e le quattro aree sono riconoscibili senza aprire nulla. Su iPad e telefono la stessa struttura diventa orizzontale, non un secondo menu.
- Il pannello unico elimina il «riquadro dentro il riquadro» della versione precedente. I prodotti restano distinguibili per filetto e immagine, non per una nuova card.
- Le tabelle hanno un minimo esplicito invece di comprimere sei colonne in 340 px. Il contenitore scorrevole è focalizzabile e ha un nome accessibile.
- I conteggi restano quelli dei cataloghi importati (`hvacCatalog`, `splitCatalog`, `vrvCatalog`, `fanCoilCatalog`, `heatPumpCatalog`, `airTerminalCatalog`, `radiatorCatalogs`); nessun dato è stato ricalcolato o riscritto.
- Il calcolatore aria ora usa un `h3` invece di un `h2`, coerente con l’`h2` di pagina; nessun cambio di formula o comportamento.
- Non è stato aggiunto un filtro di ricerca: la pagina è un indice di consultazione e le quattro aree esistenti sono il filtro primario. Le schede prodotto hanno già disclosure per codici e misure.

## Evidenze

- Baseline: `.impeccable/review/cataloghi/baseline/desktop-top.png`, `tablet-top.png`, `mobile-top.png`, `desktop-bottom.png`, `tablet-bottom.png`, `mobile-bottom.png`.
- Dopo: `.impeccable/review/cataloghi/final-desktop-climatizzazione.png`, `final-desktop-riscaldamento.png`, `final-desktop-diffusione-aria.png`, `final-desktop-modelli-3d-e-easyfatt.png`, `final-mobile-top.png`, `final-tablet-radiatori.png`, `final-mobile-table.png`, `desktop-table-split.png`, `desktop-table-radiatori.png`, `mobile-table-split.png`.
- Stato vuoto: `final-empty-desktop.png`, `final-empty-mobile.png`. Reso con la condizione vuota forzata localmente per la verifica e poi ripristinato; nel codice la condizione è l’array del catalogo vuoto.
- Misure: altezza della pagina 8899 → 8295 px a 1920×1080; 10429 → 9807 px a 1024×768; 15170 → 14210 px a 390×844. Nessun overflow orizzontale di `main` o pannello a 1920, 1024 e 390; le tabelle larghe scorrono solo nel proprio contenitore.
- A11y: axe-core (WCAG 2.0 A/AA) su tutte e quattro le aree, 0 violazioni. Contrasti calcolati: testo su carta 13.2:1, testo tenue su carta 5.95:1, testo fioco su carta 4.76:1, testo tenue su sfondo 5.28:1, tinta su tinta tenue 5.87:1. Tutte le immagini hanno l’attributo `alt`; le tabelle ridisegnate hanno caption e header con `scope`; i componenti esterni mantengono le proprie tabelle. Focus visibile su tab e summary.
- Tastiera: freccia giù/End/Home cambiano area e focus; Tab dalla tab attiva porta al primo collegamento del pannello; Space apre il disclosure; outline 2 px `rgb(54,90,168)`.
- Parità dati: confronto automatico con la build precedente su 3015. Per ogni area, tutte le righe di tabella (Clima 402, Riscaldamento 612, Aria 284), tutti i link e tutti i summary delle fonti sono presenti anche nella nuova pagina; le differenze sono solo aggiunte (jump link e intestazioni).

## Verifiche eseguite

- `npx tsc --noEmit`: superato.
- `npx eslint src/configurator/systems/CatalogAdmin.tsx src/configurator/systems/AirTerminalCalculator.tsx`: superato.
- Playwright su 3018: 8 test superati tra `tests/configurator.spec.ts`, `tests/models3d.spec.ts`, `tests/stove-catalog.spec.ts`; `tests/editor-hardening.spec.ts` (telefono a 390 px) superato. Ripetizione finale dei quattro test chiave: 4/4 superati.
- Due test falliscono sia su 3018 sia su 3015, quindi non attribuibili a questa revisione: `configurator responsive 800 px` (conta 3 muri invece di 5) e `stufa finitura/AR` (model-viewer e QR non disponibili nell’ambiente). Il test AR su 3015 fallisce in un punto leggermente diverso, segno di una fragilità preesistente dell’ambiente.
- Non sono state eseguite la suite completa né build/riavvio della 3015, come da istruzioni.

## Limiti

- I cataloghi sono import statici: non esistono stati di caricamento o errore di rete nella pagina. Lo stato «Apertura archivio locale…» appartiene al guscio Configurator e non è stato modificato. Gli stati di caricamento/errore di Easyfatt restano nel componente esistente.
- Lo stato vuoto è stato fotografato forzando la condizione, non modificando i cataloghi; non è stato lasciato codice di debug.
- La pagina resta lunga (oltre 8.000 px su desktop) perché mostra tutte le serie e le note tecniche. L’indice e i jump link riducono il costo di navigazione, ma non nascondono contenuto.
- Su telefono le tabelle a 5–6 colonne richiedono scorrimento orizzontale dentro il contenitore; è una scelta deliberata per non comprimere i dati. Gli smartphone sono fuori dallo scope principale dichiarato in PRODUCT.md.
- La build di produzione e il server 3015 non sono stati aggiornati; le verifiche visive usano il server di sviluppo separato sulla porta 3018 con `STAIANO_BUILD_DIR=.next-catalog-dev`, `AUTH_FILE` indicato e `LICENSE_ENFORCE=0`.
