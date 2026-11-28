# Fedeltà dei modelli 3D: metodo e controlli

Un modello è "fedele" quando si può dimostrare, non quando convince a occhio. Questo
documento fissa la gerarchia delle fonti, i controlli automatici e le regole imparate
sui modelli già in produzione. Si applica a ogni nuovo asset in `public/models`.

## 1. Gerarchia delle fonti

1. **Geometria del produttore** (OBJ, STEP, mesh CAD): è la verità. Gli elementi
   Cordivari vengono dagli OBJ del produttore; il profilo Ardesia da un elemento
   estratto dagli stessi file.
2. **Foto ufficiali + quote di scheda**: quando la mesh non esiste. Le quote si
   prendono dal catalogo, la forma dalla foto (posizione di griglie, feritoie, raccordi).
3. **Disegno tecnico quotato**: come controllo finale su passi e interassi.

I file di riferimento si archiviano in `assets/references/<data>/` con la fonte, così
la ricostruzione è ripetibile. I CAD/BIM dei portali (3Dfindit, MEPcontent) si possono
usare come metrologia, non si possono ridistribuire dentro l'EXE.

## 2. Controlli misurabili

| Controllo | Soglia | Dove |
| --- | --- | --- |
| Ingombro del GLB contro la quota di catalogo | ≤ 1 mm per asse | `scripts/blender/verify-fidelity.py` |
| Silhouette fronte/lato/tre quarti contro la foto | lettura a occhio sulle viste renderizzate | `output/fidelity/<modello>/` |
| Conteggio degli elementi visibili (alette, fori, imbocchi, raccordi) | uguale alla scheda o alla foto | checklist nella scheda del modello |
| Pulizia | nessuna faccia aperta, normali coerenti, nessun oggetto estraneo o cubo di default | viste renderizzate + ispezione della scena |
| Budget | elemento ≤ 5.000 triangoli, ≤ 200 kB; corpo completo ≤ 1 MB | rapporto JSON |
| Inserimento nell'app | scala corretta sulle quote salvate, nessun avviso di asset mancante | test Vitest + verifica nella vista 3D |

Il controllo dell'ingombro è l'unico automatizzabile senza discutere: tutti gli altri
richiedono una vista e una fonte. Per questo la verifica produce sempre le immagini.

## 3. Regole imparate (errori che costano)

- **`dimensions` in Blender è X, Y, Z.** Un box costruito con `(larghezza, altezza,
  profondità)` nasce ruotato: il modello sembra giusto in fronte e ha l'altezza al
  posto della profondità. È successo con i Ducto al primo giro; il controllo
  dell'ingombro lo ha intercettato subito.
- **La scala del viewer è non uniforme.** `GreeDuctedBody` scala su X, Y, Z del
  prodotto: un imbocco tondo posto su un asse scalato diventa ellittico. Per questo i
  Ducto MULTI hanno un GLB per larghezza, mentre i Ducto standard (attacchi sui fianchi)
  ne bastano uno.
- **L'ingombro di catalogo è un vincolo, non un risultato.** Cornici, guarnizioni e
  attacchi non possono sporgere oltre la quota: o si arretra il corpo, o si portano a
  filo. Nei nuovi modelli il corpo è più corto di quanto sporgono gli accessori.
- **Il dettaglio che non si vede è peso.** Le feritoie da 10 mm sul frontale del FÄRNA
  erano un errore di lettura della foto: la linea reale è il giunto di 1,6 mm. Il
  dettaglio va tarato sulla dimensione di consegna (render del dossier, vista 3D a
  1920 px), non sullo zoom.
- **La perforazione è texture, non geometria.** Un pannello forato a 8 mm su 350 mm
  sono ~1.900 fori: come mesh è insostenibile, come texture pesa pochi kB. Stessa
  tecnica delle lamiere forate Ecoclima.
- **La quota di catalogo può essere sbagliata.** Le 47 varianti Aermec FCZ P/PO
  avevano altezza e profondità scambiate rispetto al disegno quotato: il modello
  costruito su quei numeri sarebbe stato alto e sottile invece che basso e fondo.
  Prima di modellare, l'ingombro va confrontato con il disegno della scheda
  (assi A/B/C/D), non solo con i campi del catalogo.
- **Il cubo di default rompe la scala.** Un oggetto estraneo da 2 m dentro il GLB
  cambia il bounding box e quindi la scala applicata dal viewer. È già successo su 26
  esportazioni: l'export deve contenere solo la selezione della collezione.
- **I modificatori vanno applicati all'export** (`export_apply=True`), altrimenti il
  raccordo non c'è nel GLB e la misura cambia.

## 4. Pipeline

1. Raccogliere la fonte e salvarla in `assets/references/`.
2. Scrivere il generatore in `scripts/blender/<famiglia>.py`: quote come costanti
   nell'header, commento con la fonte, un GLB per forma (o per larghezza quando la
   scala non uniforme deformerebbe un particolare tondo).
3. Esportare con `blender -b --factory-startup --python ...` (dentro l'MCP l'export
   glTF non è affidabile: MCP serve per esplorare e per i render di confronto).
4. Verificare con `verify-fidelity.py`: ingombro, triangoli, byte, viste.
5. Confrontare le viste con la foto: se la silhouette non torna, si corregge il
   generatore, non il file esportato.
6. Collegare il GLB nella mappa TypeScript e aggiungere il caso al test di copertura.
7. Verificare nella vista 3D dell'app (o sull'EXE installato) che il modello si inserisca
   con la scala giusta.

## 5. Cosa resta illustrativo

Quote di ingombro, passi e interassi vengono dal catalogo. Sono ricostruzioni
dichiarate: viti, raccordi, filtri, guarnizioni, spessore delle lamiere, posizione
interna dello scambiatore. Non sono disegni costruttivi e non si usano per la
fabbricazione. Il dettaglio interno si modella solo se è visibile a impianto montato.
