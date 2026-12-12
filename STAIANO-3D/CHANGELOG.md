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

### Dati energetici nei cataloghi (COP/SCOP/SEER/EER, assorbimenti)

- Campi energetici aggiunti ai cataloghi: split (combo e outdoor series MXZ/Gree multi), VRV, canalizzate, fan-coil (`inputW` per velocità, `inputWMax` Ducto), PdC (SCOP stagionale W35/W55, SEER, ηs dove è solo quella l'efficienza pubblicata).
- Copertura: split Mitsubishi/Daikin 2301 combo coperte con multi MXZ a livello outdoor series; Gree 145/145; LG 26/26 combo con buchi dichiarati; VRV 18/18 stagionali; canalizzate 21/21; fan-coil 254/254, con max azzerato per 6 Aermec PO/POR da refuso nella fonte; PdC 157 prodotti con COP/EER completi su 435/435 punti e SCOP su 46, ηs su Chaffoteaux/Gree.
- Provenienza tracciata in `catalog-data/energy-recovery/` (JSON di recupero e `conto-termico-3-regole.md`).
- **Avviso:** una rigenerazione dei cataloghi dagli importer non produce ancora i campi energetici (commenti `shortcut:` negli schemi): vanno riapplicati dopo la rigenerazione.
- Versioni catalogo invariate: i campi energetici sono additivi opzionali, gli storici restano intatti.

### Stima consumi stagionali con efficienze reali

- Precedenza: SCOP/SEER > COP/EER > valori di riserva per famiglia (PdC stagionale per classe W35/W55, split combo/outdoor series con soli rapporti, mai `inputW` assoluti outdoor).
- Per le PdC con sola ηs lo SCOP viene derivato da ηs (ΣF=3 dichiarata).
- I fan-coil senza PdC ora mostrano il consumo di ventilazione da `inputW` (velocità max) invece di null.
- Fallback al catalogo corrente per i soli campi energetici quando lo snapshot storico del progetto non li ha (nota in `efficiencySource`); geometria, capacità e Prated restano alla versione salvata.

### Conto Termico 3.0 (stima per macchina)

- Intervento III.A del DM 7/8/2025. Si configura in **Impostazioni → Metodo termico**: zona climatica A–F, soggetto, spesa ammissibile, dichiarazioni di sostituzione e non-cumulo. In **Controlli** compare una card per macchina con €/anno, totale, massimale e rata unica.
- Formula in breve: Qu = Prated × Quf (zona); Ei = Qu × (1 − 1/SCOP) × kp; Ia = Ei × Ci; durata 2/5 anni alla soglia di 35 kW; importo limitato dal massimale (intensità % × spesa ammissibile).
- Requisiti minimi SCOP/ηs per categoria (split/VRF, aria-acqua BT/MT) e mapping: PdC idroniche BT/MT dai terminali, split/VRF/canalizzate per potenza della singola unità esterna, `fixed-double-duct` escluso in v1.
- Schema progetto v15: migrazione automatica dalla v14, con default zona E e soggetto privato.
- Limiti dichiarati: Prated preso dal punto operativo e non dalla Scheda ErP; ηs derivata da SCOP con ΣF=3 quando assente; la stima non entra in distinta/dossier; richiede sostituzione di un generatore esistente e non-cumulo sulle stesse spese.
- Esempio (oracolo di test): PdC aria-acqua 10 kW in zona E, BT → 2.402,10 €/anno, 4.804,20 € totali.

### Dati Conto Termico dichiarati (produttori e GSE) e verifica importi

- Fonti integrate: autocertificazioni Gree CT3.0 (PdC elettriche), dichiarazione Daikin IIIA (13/10/2026) da daikincontotermico.it, catalogo GSE III.A apparecchi prequalificati (13.613 righe elaborate, 704 match col nostro catalogo). I dati sono ora nei cataloghi come blocco opzionale `contoTermico` (Prated ErP — per le idroniche separati W35/W55 —, SCOP, ηs, GWP, fonte).
- Copertura: heat-pumps 137/157 con blocco (Gree 16, Daikin 31, GSE 90; senza: 20 tra cui Pigma Hybrid e grandi esterne Chaffoteaux), VRV 18/18 (Daikin), canalizzate hvac 11/21, split combo 58/2472 con blocco proprio (le multi MXZ/Gree hanno i valori a livello outdoor di serie, con join in stima).
- Provenienza pagina-per-pagina dei dati: `catalog-data\energy-recovery\conto-termico-{gree,daikin,gse-match}.json`.
- Calcolo CT: i dati dichiarati hanno precedenza (Prated/SCOP/ηs dichiarati > valori recuperati/derivati; derivazione ηs↔SCOP con ΣF=3 solo se manca uno dei due). Correzione ηs Chaffoteaux: la riga GSE «aria/acqua» è W55/MT, quella «a bassa temperatura» è W35/BT; LG assegnate per valore.
- Convenzioni dichiarate: per le multi MXZ il Prated resta la capacità nominale della combinazione (il Prated outdoor di serie non viene applicato alla combo); i canalizzati dichiarati (es. FBA) possono cambiare categoria split/VRF per effetto del Prated dichiarato; la categoria `fixed-double-duct` resta esclusa in v1.
- Fallback energetico-only al catalogo corrente per i progetti salvati con snapshot storici (solo campi energetici/`contoTermico`; geometria, capacità e Prated storici invariati; nota in UI «(SCOP da catalogo corrente)» a fianco del valore stimato).
- Correzioni incluse: classe BT/MT idronica via linkage reale dei terminali (anche radiatori nelle `roomIds`); ventilconvettori canalizzati (`fanCoilId`) esclusi dai generatori DX in CT e in stima stagionale; card CT con segnaposto se scenari presenti ma nessuno attivo (niente somme A+B).
- Verifica: ricalcolo indipendente (script Python esterno al software) su 23 casi (BT/MT, split mono/multi, VRV, canalizzati, LG, cap vincolante, oltre 35 kW/5 anni, sotto-soglia) — scostamento 0,00 € su tutti; fixture realistic-home confermata a 1.458,42 €.
- **Avviso rigenerazione:** gli importer cataloghi non producono ancora i blocchi `contoTermico` (commenti `shortcut:` negli schemi): a ogni rigenerazione vanno riapplicati dai recovery JSON.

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
- Prima del dimensionamento si sceglie esplicitamente la tipologia (split, VRV/VRF, canalizzato, radiatori + PdC, ventilconvettori + PdC), poi l'ambito per piani; la vecchia scelta "automatica" è rimossa, nessun sistema misto viene più proposto nello stesso edificio.
- Per le idroniche il generatore è una sola pompa di calore aria-acqua per l'edificio, dimensionata sul carico totale incluso; se nessun prodotto di catalogo copre il carico, la proposta lo segnala e il generatore va posizionato a mano. Il canalizzato è ora disponibile come bozze (macchina per piano + bocchette) e il VRV è dimensionato a gruppi di max 6 ambienti per sistema.
- Passo successivo: configurare le bozze create dai pannelli esistenti.

### Migrazione

- I progetti esistenti si aggiornano da soli allo schema dati v13 conservando il comportamento convenzionale; nessun dato viene perso.
