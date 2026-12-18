<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Aggiornamenti

- Dopo ogni aggiornamento, ricompilare e riavviare il server Staiano. Verificare che risponda con la nuova build prima di dichiarare il lavoro completato.
- Il server è gestito dall’attività Windows «Staiano HVAC». Dopo la build, riavviare l’attività con `schtasks /End /TN "Staiano HVAC"` e `schtasks /Run /TN "Staiano HVAC"`. Verificare `.cache/production-server.json` e la risposta HTTP sulla porta 3015. Compilare nella directory alternativa a quella attiva (`.next` o `.next-update`) per preservare gli asset durante la compilazione.
- Attendere che l’attività risulti `Ready` dopo l’arresto. Se `/Run` non aggiorna l’ultima esecuzione, usare `Start-ScheduledTask -TaskName 'Staiano HVAC'` e verificare nuovamente PID e build. Non serve registrare nuovamente l’attività.

## Verifica visiva obbligatoria (regola generale)

- Ogni modifica a UI, 3D, render, materiali, luci, planimetria o dossier si chiude solo dopo un **controllo visivo** del risultato: screenshot del canvas/pagina o immagine renderizzata, aperta e guardata davvero. I test verdi non bastano.
- Se lo screenshot mostra un difetto (rumore, z-fighting, geometria che attraversa i muri, colori sbagliati, asset mancanti/404), è un bug: correggerlo e ripetere il controllo finché l'immagine è pulita.
- Salvare le anteprime in `tmp/preview/` (gitignorata) e mostrarle all'utente quando chiede il risultato o quando la modifica è visiva.
- Se il controllo visivo non è possibile (niente browser, GPU o asset), dichiararlo esplicitamente nel riepilogo finale.

## Verifica di plenum e percorsi (non solo test verdi)

Una modifica a plenum, attacchi o flessibili **non si chiude con unit test e `tsc`**. Prima di dichiararla fatta:

- Caricare `tmp/celentano-live.hvacproj` ed estrarre, per ogni plenum toccato: dimensioni del corpo, attaccante (macchina o bocchetta), distanza e faccia di contatto, quota, lato e numero degli stacchi. Confrontare i numeri **prima e dopo** il commit.
- Il corpo del plenum non può superare l'ingombro dell'attaccante oltre le quote di catalogo o un valore scelto dall'operatore: aggiungere un test che confronti le due misure.
- Estrarre lunghezza e waypoint di ogni flessibile collegato e confrontarli con il commit precedente. Un percorso che raddoppia, gira attorno alla macchina o passa sopra il plenum è un errore da correggere prima della consegna.
- Verifica visiva obbligatoria in 3D sull'EXE installato (vista ibrida, screenshot) per plenum e flessibili. La suite verde non sostituisce il controllo visivo e geometrico sul progetto reale.
- Se la modifica cambia geometria già presente nel progetto dell'utente, elencare le differenze nel riepilogo finale.

## Sviluppo rapido (modifiche piccole)

- **Test mirati, non tutta la suite.** Durante l'iterazione non lanciare `npm test` né `npm run test:e2e`: esegui solo i test che coprono la modifica.
  - unit: `npx vitest run src/<cartella>/<file>.test.ts`;
  - browser/e2e, solo se il flusso toccato è coperto lì: `npx playwright test tests/<file>.spec.ts`;
  - se nessun test copre la modifica, bastano `npx tsc --noEmit` e una verifica HTTP sulla pagina interessata.
- La suite completa (`npm test` + `npm run test:e2e`) si esegue una sola volta, alla chiusura: `compila.bat` esegue già `npm test` prima di creare l'EXE, quindi non duplicarla a mano a ogni modifica. Costa circa due minuti (1622 test) e sotto carico i test PDF possono andare in timeout, mentre un file mirato si esegue in 10-30 secondi.
- `compila.bat` salta `npm ci` se il lockfile è invariato e i quattro test di routing su progetti reali (circa 4 minuti in meno) se, dall’ultima revisione collaudata (`.cache/release-tests-ok`), non è cambiato codice da cui dipendono. Per forzare la suite completa cancellare quel file.
- **Correzione urgente da portare sul client:** test mirati + `npx tsc --noEmit`, commit, poi `compila.bat notest` (salta la suite completa, ~2 minuti in meno). A fine pubblicazione lo script avvia subito l'attività «Staiano HVAC Update» e aspetta la nuova build sulla 3015: niente attesa dei 5 minuti. Dal browser, il pulsante «Forza aggiornamento» in testata fa lo stesso controllo (`POST /api/version`), attende la build nuova e ricarica la pagina.
- **Confezione del pacchetto, circa un minuto:** dopo `next build` il runtime diventa un contenitore binario (`STAIANO-ARCHIVE-2`: indice zstd, poi i file compressi uno per uno) al posto del vecchio JSON in base64 compresso due volte. Scrittore in `scripts/build-executable.mjs`, lettore in `openArchive` di `deploy/executable.cjs`: il formato non è retrocompatibile, quindi i due file vanno modificati insieme. Il bytecode dei moduli del server resta non compresso (`compress: false` in bytenode) perché lo comprime già il contenitore: riattivarlo costa minuti di brotli. Misura del 27/11/2026 sullo stesso albero: 50 s e 346 MB contro 191 s e 354 MB; la copia di `public/` nella cartella temporanea non si fa più, il contenitore legge i file dal repository.
- Il giro completo (build, riavvio dell'attività, verifica HTTP) serve quando la modifica deve arrivare all'utente o al pacchetto EXE; per il lavoro quotidiano basta il controllo mirato qui sopra.
- Se la sessione dell'agente gira in sandbox `workspace-write`, `npm run dev`, `npm run build` e `vitest` falliscono con `spawn EPERM` (la sandbox blocca i processi figli con pipe): in quel caso serve una sessione con accesso completo, non ritentare la stessa strada.
- Con il server di sviluppo già aperto (porta stampata all'avvio), l'agente salva i file e verifica con una richiesta HTTP: la ricompilazione è automatica e non serve riavviare nulla.
- `npm run pulisci` rimuove log, screenshot, download, vecchi EXE e test temporanei accumulati in `.cache` senza toccare chiavi, licenze, auth, fixture e runtime .NET; `npm run pulisci -- --tutto` rimuove anche `.next` e `.next-update`. Usarlo quando `.cache` supera qualche centinaio di MB.

## Documenti tecnici dei produttori

- `catalog-data/sources` (PDF, HTML, listini: oltre 1 GB) **non è in Git**: serve solo a rigenerare il catalogo e a rispondere alle schede tecniche. In Git c'è l'elenco esatto dei documenti citati, `catalog-data/sources-manifest.json` (produttore, URL di origine, SHA-256), rigenerabile con `npm run catalog:sources:list`; `compila.bat` si ferma se non è allineato ai cataloghi.
- Recupero su una postazione nuova: `npm run catalog:sources:missing` elenca gli assenti, `npm run catalog:sources:fetch` li riscarica e verifica lo SHA-256 (i documenti modificati vengono rifiutati dall'app). In alternativa si copia la cartella dalla copia di sviluppo.
- L'EXE, a ogni avvio, confronta la cartella dati con il manifest e scrive `catalog-data\ISTRUZIONI-DOCUMENTI.txt` nelle cartelle dati con i documenti mancanti, l'URL di ciascuno, il comando `robocopy` e il comando di verifica; il file sparisce quando la cartella è completa. Stato in `.cache\catalog-documents.json`. `STAIANO_CATALOG_SOURCE` in `.env.local` (trasferito dall'installer) indica l'origine da copiare.

## Licenza

- Il Worker `licenses` è universale: le licenze includono `productId`; per questa app usare `staiano-hvac`. Le chiavi `LIC-` e le storiche `STAIANO-` sono compatibili. Protocollo: `INTEGRATION.md` nel progetto `staiano-license-server`.
- Pubblicazione: `compila.bat` nella radice del progetto compila, collauda e pubblica il pacchetto (fa il push su GitLab se servono commit; `installa` lo installa anche qui, `nopublish` prova senza pubblicare). Richiede albero pulito, Node 24.22.3 e `GITLAB_TOKEN` + `LICENSE_PUBLISH_TOKEN` in `.env.local`. Il workflow in `deploy/ci/` resta un'alternativa non usata.
- Quando è installato, il programma gira come EXE: il record effettivo è `C:\local-software\StaianoHVAC\application\data\.cache\production-server.json`; verificare anche `X-Staiano-Build` sulla porta 3015. Il repository resta una copia di sviluppo, non è necessario al programma installato.
- Il pannello supporta passkey WebAuthn. La prima registrazione richiede accesso amministratore esistente e conferma dell'autenticatore da parte dell'utente. Non creare passkey amministrative sintetiche in produzione; usare autenticatore virtuale solo nei test locali.

- Il controllo è **attivo** su questa postazione: `LICENSE_ENFORCE=1` in `.env.local` (gitignorato), insieme a `LICENSE_SERVER_URL` e `LICENSE_PUBLIC_KEY_FILE`. Il token amministratore è stato revocato su richiesta dell'utente dopo la registrazione della passkey e rimosso dalla configurazione locale. Il pannello usa ora soltanto passkey; non ripristinare automaticamente `ADMIN_TOKEN`. Senza il flag l’app si comporta come prima e la sezione _Licenza_ resta solo informativa.
- Il server è il Worker Cloudflare **https://licenses.ivanbuonocore.dev** (codice nel progetto separato `Progetti/staiano-license-server` (GitHub ImHivanzh/staiano-license-server), dati in D1 `licenses`); chiavi e token stanno in `.cache/`, la chiave privata vive solo come segreto del Worker.
- `deploy/start-production.ps1` riavvia il processo solo se la build è più recente del processo in ascolto: dopo una modifica alle sole variabili d’ambiente occorre ricompilare nella directory alternativa (o usare `deploy/update-project.ps1 -SkipPull`, che però esegue anche `npm ci` e richiede privilegi elevati).

## Repository GitLab e distribuzione

- Repository sorgente canonico: https://gitlab.com/imhivanzh/Staiano3D, ramo `main`, progetto nella sottocartella `STAIANO-3D/`. Eseguire npm e gli script da questa sottocartella. Per decisione dell'operatore (2026-12-09) lo stesso `main` viene aggiornato anche su GitHub (https://github.com/ImHivanzh/Staiano, remote `github`): pushare i sorgenti su entrambi i remote; la distribuzione EXE resta su GitLab.
- `origin` punta a GitLab; sorgenti, release e pacchetti EXE usano esclusivamente questo progetto.
- Dopo la registrazione della release, `scripts/publish-executable.mjs` conserva nel registro pacchetti solo gli ultimi due EXE `staiano-hvac`, come autorizzato dall'utente. I pacchetti più vecchi vengono eliminati definitivamente; commit e tag Git restano disponibili.
- Pubblicazione EXE: `compila.bat`; accesso GitLab (scope `api`) per il canale EXE tramite Git Credential Manager oppure `GITLAB_TOKEN`. `LICENSE_PUBLISH_TOKEN` resta locale e corrisponde al segreto `PUBLISH_TOKEN` del Worker. Il server di sviluppo resta gestito da Next; il pacchetto EXE viene collaudato su una porta separata.
