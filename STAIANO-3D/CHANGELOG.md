# Changelog

## 2026-12-10

### Dossier: scelta dello scenario e scenario finale predefinito

- Uno scenario si marca come **finale** da **Impostazioni → Scenari** ("Imposta come finale" / "Rimuovi finale"); il contrassegno "Finale" resta visibile accanto allo scenario.
- Nel menu **File → Documento** un selettore sceglie lo scenario del dossier da generare. La precedenza è: scelta esplicita nel menu > scenario finale > scenario attivo > progetto completo (nessun filtro). La scelta "automatica" applica questa precedenza senza fissare uno scenario.
- Il dossier (testo/distinta nel PDF) e i render 3D usano lo stesso scenario risolto, così immagini e contenuto restano coerenti.
- Il nome del file PDF include il suffisso `-scenario-<label>` quando il dossier è filtrato per uno scenario.
- Schema dati di progetto **v14**: aggiunge `finalScenarioId` (null = nessuno scenario finale). I progetti v13 vengono migrati automaticamente alla v14 all'apertura, con `finalScenarioId` null; nessun dato viene perso.
- Finché non viene rilasciata una build con lo schema v14, i progetti salvati in v14 non sono leggibili dalle build v13 (e viceversa la v14 resta compatibile in lettura con i progetti v13 migrati).
- La distinta autonoma e il PDF dei plenum restano sullo scenario attivo e non seguono la scelta del dossier.

### Sessioni, archivio locale e progetti condivisi

- Revoca sessione per famiglia (`src/server/auth.ts:renewedSessionToken`, `revokeSessionToken`): il rinnovo conserva lo stesso nonce della sessione originale, quindi il logout da un token (anche più vecchio, rinnovato da un'altra scheda) revoca tutti i token rinnovati della stessa sessione; la revoca scade al più tardi tra scadenza del token e una durata di sessione piena. Rimane valida una sessione indipendente.
- Intestazioni progetto atomiche (`src/services/project/repository.ts:IndexedDbProjectRepository.listHeaders/save/delete`): l'header leggero vive ora nello store `meta` (`header:<id>` con la revisione del record) nella stessa transazione di record e revisione; `listHeaders` valida header+revisione nella stessa transazione read-write (backfill incluso) e non mostra header superati dopo scritture concorrenti o di vecchie build. Il DB separato `<nome>-headers` resta mantenuto in sola compatibilità (aggiornato a salvataggi/cancellazioni) per le build già installate, ma non è più la fonte letta.
- Logout più sicuro (`src/services/project/session.ts:prepareLogout`, sostituisce `clearLocalArchiveOnLogout`): il logout salva prima le modifiche in sospeso (`flushSave` in ciclo finché non resta nulla di dirty), conserva gli archivi locali di ogni utente (niente più cancellazione dell'archivio dell'utente che esce) e non procede se il salvataggio fallisce.
- Aperture senza ricalcolo e copie (`src/services/project/shared-repository.ts:openStored/getCopySource`, `src/services/project/repository.ts:getStored`): `openStored` apre il progetto locale/condiviso senza ricalcolare i valori salvati (fallback locale via `getStored`); `getCopySource` legge una copia senza acquisire il lease di modifica condiviso. Gli id condivisi elencati vengono ricordati (`sharedIds`) così un errore di rete su un progetto condiviso noto non ripiega sul locale.

## 2026-12-09

### Scenari A/B nello stesso progetto

- Gli scenari usano lo schema dati v13 (schema dei dati di progetto, non una versione di release del software) e vengono creati da **Impostazioni → Scenari**. I progetti precedenti vengono migrati automaticamente, con i default invariati.
- A ogni impianto si assegna uno scenario (o nessuno). Lo scenario attivo si seleziona dal selettore nell'area laterale (aside).
- Lo scenario attivo filtra la planimetria 2D/3D, la vista **Controlli** e il dossier/distinta. Non filtra il commit: il commit avviene sempre sul progetto completo. Gli impianti senza scenario restano sempre visibili in ogni scenario.
- Nota: hit-test e snap 2D restano sul completo, non sul solo scenario attivo.

### Consumi stagionali (Controlli)

- La vista **Controlli** mostra le righe di consumo stagionale per scenario.
- Le assunzioni si impostano in **Impostazioni → Metodo termico**: prezzo €/kWh, ore equivalenti, fattori di carico e COP/EER di riserva.
- COP/EER reali sono usati solo per le pompe di calore (PdC). I radiatori senza generatore contano solo il consumo termico. Il carico estivo è approssimato.
- I valori sono una stima di consumi, non una certificazione.

### Termico beta — UNI 12831 semplificato

- Si attiva in **Impostazioni → Metodo termico**, con un radio separato dal metodo convenzionale. Il default resta il metodo convenzionale: se non viene attivato, il calcolo si comporta in modo identico a prima.
- I parametri riguardano trasmittanze U, temperature e ricambi d'aria; il loro significato è indicato accanto ai campi nelle impostazioni. Nelle proprietà di una stanza è disponibile il breakdown del calcolo termico stanza per stanza.
- Limiti dichiarati della beta: niente ponti termici, niente apporti solari e niente apporti interni; la quota di tetto/pavimento non coperta dai piani adiacenti è gravata come esterna; la geometria è ridotta al suo clip convesso.

### Commenti e approvazioni

- Il bottone **Commenti** in testata apre la sezione commenti. Un commento può essere ancorato al progetto, a una stanza o a un impianto, e la lista si può filtrare.
- Risoluzione ed eliminazione sono riservate all'autore del commento o all'amministratore.
- Le approvazioni di scenario registrano stato, autore e data. L'ultima revisione mostra una sezione di diff rispetto alla revisione precedente.
- Nota per i progetti condivisi: vale la lease di modifica; le ancore che puntano a elementi rimossi vengono normalizzate al caricamento e visualizzate come "elemento rimosso".

### Proponi impianto (beta)

- La funzione sta nell'area laterale (aside) ed è a opt-in rigoroso: la proposta viene generata solo al click su **Genera proposta** e le bozze vengono create in pianta solo al click su **Crea bozze in pianta**.
- Sono disponibili le strategie esistenti, più la regola automatica di scelta. La PdC è proposta per piano; i piani non coperti sono segnalati in una nota. Il canalizzato non è disponibile.
- Passo successivo: configurare le bozze create dai pannelli esistenti.

### Migrazione

- I progetti esistenti si aggiornano da soli allo schema dati v13 conservando il comportamento convenzionale; nessun dato viene perso.
