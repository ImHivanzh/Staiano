# Demo su chiavetta USB

Build speciale di Staiano HVAC che gira su un PC qualsiasi, senza licenza,
senza connessione e senza schermata di accesso. Serve per presentazioni dal
vivo quando l'installazione normale non è disponibile o la rete manca.

Non è una build di produzione: **non** va pubblicata sul canale aggiornamenti
né lasciata su un PC condiviso. Il controllo licenza e quello versione sono
disattivati dal flag `demo` scritto dentro l'EXE.

La catena di distribuzione non può prenderla per sbaglio: `compila.bat` e
`scripts/publish-executable.mjs` leggono solo `dist-exe\StaianoHVAC.exe`, e
pubblicazione, installazione e release rifiutano un `release.json` con
`demo: true`. Per distribuire una demo servirebbe copiarla a mano.

## Cosa contiene la cartella

| File | Ruolo |
| --- | --- |
| `StaianoHVAC-demo.exe` | applicazione completa (runtime, asset, catalogo) |
| `AVVIA-DEMO.bat` / `AVVIA-DEMO.ps1` | copia in `%LOCALAPPDATA%\StaianoDemo`, avvia il server su `127.0.0.1:3017` e apre Edge |
| `CHIUDI-DEMO.bat` | ferma il processo |
| `dati-iniziali\` | `.cache\app-auth.json` (password d'emergenza `staiano`) e `.env.local` vuoto |
| `demo\` | il progetto `.hvacproj` della presentazione |
| `edge-profile\` | profilo Edge con il progetto già nell'archivio locale (facoltativo) |
| `demo-release.json` | SHA-256 e buildId attesi dal launcher |
| `LEGGIMI.txt` | istruzioni per chi usa la chiavetta |

L'app usa la porta 3017: non tocca l'installazione normale sulla 3015.

## Come si rigenera

Dalla versione corrente del repository, con Node 24.14.0 e Edge installato:

```powershell
git pull                                     # porta l'albero all'ultima main
.\compila-demo.bat                          # progetto demo predefinito
.\compila-demo.bat tmp/altro.hvacproj        # altro progetto
.\compila-demo.bat senzaprofilo              # senza auto-apertura del progetto
```

Un comando solo: compila Next in `.next-demo` (non tocca `.next` né
`.next-update`, quindi il server in esecuzione resta com'è), crea l'EXE demo in
`dist-demo`, riapre il progetto nel profilo Edge e rifà `dist-demo\usb`.
Tempo: 3–5 minuti. Alla fine stampa build, revisione e dimensione.

Si può lanciare anche da npm: `npm run demo:usb`.

La build demo lascia `next-env.d.ts` e `tsconfig.json` puntati a `.next-demo`
(li riscrive Next stesso): la successiva build normale li riporta a `.next`.
Non è una modifica da committare.

Passaggi equivalenti, se serve farne uno solo:

```powershell
$env:STAIANO_BUILD_DIR='.next-demo'; node scripts/build-executable.mjs --demo
node scripts/build-demo-usb.mjs --auth-only
node scripts/demo-profile.mjs create --project tmp/celentano-live.hvacproj
node scripts/build-demo-usb.mjs --project tmp/celentano-live.hvacproj --profile tmp/edge-demo-profile
```

Verifica che l'auto-apertura funzioni prima di partire:

```powershell
node scripts/demo-profile.mjs check
# guarda tmp/preview/demo-check.png: il progetto deve essere già aperto
```

Il file `dist-demo/app-auth.json` viene creato al primo confezionamento e
riusato dai successivi: contiene il segreto di sessione con cui è firmato il
cookie salvato nel profilo Edge. Se lo cancelli, rigenera anche il profilo.

## Uso sul PC della presentazione

1. Copiare **tutta** la cartella sulla chiavetta (non il solo EXE).
2. Doppio clic su `AVVIA-DEMO.bat`.
3. Primo avvio: 20–90 secondi per copiare e decomprimere il runtime in
   `%LOCALAPPDATA%\StaianoDemo`; poi si apre la finestra Edge con l'app e il
   progetto già caricato.
4. Se il progetto non compare: `File > Apri progetto`, incollare
   `%LOCALAPPDATA%\StaianoDemo\demo` nella barra del percorso e scegliere il
   `.hvacproj`.

## Limiti noti

- **Solo Windows 10/11 x64.** L'EXE è Node SEA x64; niente ARM, niente Mac.
- **Edge o Chromium.** Il launcher usa Edge; senza Edge apre il browser
  predefinito, senza profilo precompilato e senza auto-apertura del progetto.
- **Il profilo Edge è legato alla versione di Edge.** Un PC con Edge molto più
  vecchio può rifiutarlo: in quel caso resta il login d'emergenza (`admin` /
  `staiano`) e l'apertura manuale del progetto.
- **WebGL/GPU richiesti per il 3D.** Su macchine virtuali senza accelerazione
  la vista 3D degrada o non parte; il 2D resta utilizzabile.
- **I progetti restano sul PC**, nell'archivio locale del browser
  (`%LOCALAPPDATA%\StaianoDemo\edge`), non sulla chiavetta.
- **Licenza e aggiornamenti disattivati.** È una demo: non va usata per
  lavorare né lasciata installata.
- **Schede tecniche dei produttori assenti.** I sorgenti PDF/HTML del catalogo
  pesano ~1,9 GB e non sono nella chiavetta: la scheda tecnica apre il
  documento e non lo trova. Cataloghi, listini e calcoli funzionano.
- **Il progetto mostra i suoi controlli reali.** `celentano-live.hvacproj` ha
  18 errori e 35 avvisi (portate, riprese, collisioni di percorso): sono dati
  del progetto, non un difetto della demo. Per una presentazione senza
  segnalazioni rosse usare un progetto che passa i controlli.
- **SmartScreen** può chiedere conferma al primo avvio perché l'EXE non è
  firmato: «Ulteriori informazioni» → «Esegui comunque».

## Se non parte

| Sintomo | Cosa guardare |
| --- | --- |
| Compare un messaggio «La demo non si è avviata» | `%LOCALAPPDATA%\StaianoDemo\demo.err.log` |
| Edge si apre ma la pagina è bianca | porta 3017 occupata da un altro processo; `CHIUDI-DEMO.bat` e riprovare |
| «Accesso non configurato» | manca `dati-iniziali\.cache\app-auth.json`: rifare il confezionamento |
| Il progetto non si apre da solo | profilo Edge non compatibile: aprire il file a mano, poi rifare `demo-profile.mjs create` su un PC con Edge aggiornato |
| SmartScreen blocca l'EXE | «Ulteriori informazioni» → «Esegui comunque»; su un PC nuovo provarlo una volta prima della presentazione |
