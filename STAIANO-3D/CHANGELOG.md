# Changelog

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
