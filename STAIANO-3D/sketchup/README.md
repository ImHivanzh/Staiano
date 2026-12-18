# Staiano Live Sync per SketchUp — prototipo sperimentale

Il Live Sync non è più un'estensione separata: fa parte di **Auris 3D Utilities** (sorgenti in `C:\local-software\pbr-bridge\sketchup\pbr_bridge_link\staiano_sync\`, test in `pbr-bridge\tuning\test_staiano_sync*.rb`). Se è installata la vecchia estensione «Staiano Live Sync (sperimentale)», disinstallarla.

Il prototipo collega un progetto Staiano a un modello SketchUp sullo stesso PC. Le rappresentazioni sono **schematiche**: apparecchi e plenum sono parallelepipedi, i canali hanno sezioni schematiche. Non riproducono le geometrie dettagliate, texture o finiture multiple del visualizzatore Staiano. Gli apparecchi incompleti o senza una posa risolvibile possono essere esclusi.

Sono rappresentate unità esterne HVAC e idroniche, unità interne, radiatori, ventilconvettori, terminali, comandi, plenum, percorsi aeraulici risolvibili, muri rettilinei e loro porte/finestre. Posizione, quota e rotazione delle unità esterne sono modificabili in entrambe le direzioni. Per gli altri apparecchi è supportato lo spostamento in pianta solo se il risultato esatto rispetta i vincoli di Staiano; quota e rotazione restano determinate dal progetto. I percorsi con punti intermedi salvati espongono maniglie modificabili in SketchUp, una alla volta: gli estremi restano collegati. I percorsi automatici senza punti salvati sono visibili, ma non modificabili da SketchUp. Le tubazioni idroniche non sono sincronizzate.

I muri sono rappresentati come volumi pieni con i fori di porte e finestre (pieno sotto il davanzale e sopra l'architrave inclusi) sotto il tag dedicato «Staiano · muri», sempre visibile e indipendente dalle alternative. Le due maniglie agli estremi spostano un solo vertice alla volta (i giunti con i muri vicini seguono in Staiano); i muri bloccati non hanno maniglie e non riportano modifiche. Le aperture sono solo geometria visibile nel gruppo del muro: trascinarle lungo la parete non è supportato in questa versione, si spostano da Staiano. Sono esclusi i muri curvi; nel payload sono inviati al massimo i primi 1000 muri in ordine di elenco (il progetto ne ammette fino a 5000, ma il corpo della sincronizzazione ha un limite di 1 MB).

Il colore RGB assegnato **all'intero gruppo** può essere sincronizzato come preferenza visiva separata dalle finiture di catalogo; non modifica codici o opzioni commerciali. Il colore iniziale dei gruppi senza una preferenza salvata è neutro e non riproduce le finiture originali. Nel gruppo del canale la geometria generata è bloccata: non modificare facce, spigoli o materiali interni; applicare il colore al gruppo esterno. Modifiche arbitrarie alla geometria, creazione, duplicazione e cancellazione da SketchUp non sono supportate.

## Installazione e uso

1. Installare in SketchUp l'estensione **Auris 3D Utilities** (`pbr-bridge-sketchup.rbz`), poi aprire e salvare una copia di un modello dedicato alla prova.
2. Aprire Staiano sullo stesso PC (ad es. `https://hvac.internal.staianopoint.com` sul dominio interno, oppure `http://127.0.0.1:3015` in locale) e caricare un progetto modificabile. L'origine da usare in SketchUp è quella che vedi nella barra degli indirizzi del browser quando apri Staiano (es. `https://hvac.internal.staianopoint.com`).
3. In SketchUp scegliere **Estensioni → Auris 3D Utilities → Staiano Live Sync: avvia**. La finestra mostra il codice temporaneo e l'origine di Staiano predefinita (`http://127.0.0.1:3015`): sostituirla con l'origine esatta vista al punto 2 (in alternativa, quella mostrata dallo stato in Staiano dopo aver cliccato Live Sync). Copiare il codice.
4. In Staiano aprire **File → Per altri programmi → Live Sync SketchUp · sperimentale** e incollare il codice. Usare una sola scheda browser per sessione e mantenere entrambi i programmi aperti. Il servizio ascolta solo su `127.0.0.1:28484`.
5. Per interrompere usare il pulsante in Staiano e **Estensioni → Auris 3D Utilities → Staiano Live Sync: arresta** in SketchUp. Per ricollegarsi arrestare e riavviare il Live Sync e usare il nuovo codice.

Le alternative usano tag identificati dai loro ID. I componenti condivisi restano unici e hanno un tag per il loro insieme di appartenenze. All'avvio e al cambio dell'alternativa attiva in Staiano, vengono mostrati i tag che la comprendono. Regolare manualmente i tag in SketchUp non cambia l'alternativa attiva in Staiano.

Il collegamento si interrompe in caso di conflitti, oggetti bloccati, collisioni, rimozioni, cambio modello/progetto o trasformazioni non supportate, senza risolvere automaticamente le modifiche concorrenti. I gruppi eliminati in Staiano sono conservati in SketchUp e richiedono intervento manuale. Il progetto Staiano e il modello SketchUp devono essere salvati separatamente. Non inserire il codice in siti o applicazioni non attendibili e non esporre la porta in rete.

## Verifica

Il prototipo non sostituisce una verifica su copia: iniziare con un progetto semplice e controllare posizioni, quote, varianti e colori in entrambe le applicazioni prima di utilizzarlo sui dati reali.
