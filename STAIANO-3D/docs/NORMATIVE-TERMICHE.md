# Normative termiche: quali servono a Staiano HVAC

Valutazione delle norme citate rispetto a quello che il software fa davvero, e progetto minimo per integrarne la parte utile.

## 1. Cosa calcola oggi il software

Un solo produttore di carico, `calculateRoomThermal` (`src/domain/geometry/ceilings.ts:280`):

```
volumeM3 = area netta × altezza netta (tetto, fasce di ribassamento, controsoffitti)
designLoadW = volumeM3 × coefficientWm3     // default 37 W/m³, editabile per progetto
```

`designLoadW` è poi il contratto unico verso valle: radiatori (`radiators/size.ts`), fan coil, split, VRV, canalizzato, pompe di calore e dossier PDF leggono tutti e solo quel campo. Nessuno ricalcola il carico.

Due cose già corrette e da non toccare:

- i radiatori usano la resa di catalogo con correzione ΔT ed esponente `n` (`radiators/size.ts:36`), cioè la EN 442. Il `ΔT 50` di progetto è coerente.
- `hydronic/validation.ts:113` dichiara già che il calcolo non certifica il dimensionamento idraulico.

Quello che manca è il dato fisico: **nessun U, nessun ponte termico, nessun dato climatico, nessun confine di involucro**. Il muro sa solo `INTERNO/ESTERO`.

## 2. Verdetto

| Norma | Serve? | Dove finisce |
|---|---|---|
| UNI EN 12831-1:2018 | **Sì, è la sola che paga** | sostituisce il volume × 37 nel produttore di `designLoadW` |
| UNI EN ISO 13789:2017 | Sì, ma è gratis | è la struttura della somma: `H_T = ΣUA + ΣΨl + b·UA` |
| UNI EN ISO 6946:2017 | Solo se serve U da stratigrafia | funzione pura, ~40 righe, opzionale |
| UNI EN ISO 10077-1:2017 | Marginale | meglio `Uw` in input (o da catalogo serramenti) |
| UNI EN ISO 14683:2017 | Sì, versione atlante | tabella Ψ per tipo di nodo |
| UNI EN ISO 10211:2017 | **No** | FEM fuori scala per un configuratore |
| UNI EN ISO 13370:2017 | Solo piani a terra | variante semplificata a fattore `b` |
| UNI 10349-1:2016 | Sì, ma solo come dataset | `T_e` di progetto e GG per comune |
| UNI/TS 11300-1:2014 | **No** | è un altro prodotto (APE / Legge 10) |
| UNI EN ISO 52016-1:2018 | **No** | calcolo orario dinamico |

## 3. Perché la 12831 è quella giusta

Il carico di progetto è esattamente il numero che serve per dimensionare terminali e generatore, cioè il mestiere del software. La 12831-1 dà, ambiente per ambiente:

```
Φ_HL,i = Φ_T,i + Φ_V,i + Φ_RH,i
Φ_T,i  = (H_T,ie + H_T,ig + H_T,ia + H_T,ij) · (θ_int,i − θ_e)
H_T,ie = Σ U_k·A_k + Σ Ψ_l·l_l
Φ_V,i  = 0,34 · V̇_i · (θ_int,i − θ_e)
```

Nessun apporto solare, nessun bilancio mensile, nessun fattore di utilizzazione: si calcola con la sola geometria che il software già conosce. Gli apporti interni e la ripresa (`Φ_RH`) sono opzionali nella norma e restano fuori dalla prima versione.

Confronto d'ordine di grandezza, stanza 4×5 m, h 2,7, un muro esterno 5 m con finestra 1,4×1,4, θ_int 20, θ_e −5, n = 0,5:

```
H_T = 0,3·11,54 + 1,4·1,96 + 0,05·10  ≈ 6,7 W/K
H_V = 0,34 · (0,5 · 54)               ≈ 9,2 W/K
Φ   = (6,7 + 9,2) · 25                 ≈ 400 W
```

contro i **1998 W** del metodo volumetrico. Il 37 W/m³ corrisponde a un edificio non isolato con infiltrazioni alte: su un involucro moderno sovradimensiona di 4-5 volte, e con esso si sovradimensionano radiatori, split, canali e pompa di calore, con il costo che ne segue. Questo, non la conformità, è il motivo per integrare la norma.

## 4. Integrazione minima (fase 1)

Tutto il lavoro è in un punto: `calculateRoomThermal`. Se le superfici hanno una trasmittanza nota si usa la 12831, altrimenti si ricade sul volume × coefficiente. Così i progetti esistenti restano identici, `designLoadW` non cambia significato, e **nessun consumatore a valle va toccato**.

Dati nuovi, tutti opzionali nello schema Zod (progetti vecchi validi senza migrazione):

```
projectSettings.climate  { name, tExternalC, gradiGiorno }     // UNI 10349 / TR 10349-2
room.tInternalC          ?                                     // default 20
projectSettings.airChangesAch  ?                               // default 0,5
wall.uValueWm2K          ?   wall.boundary: "external" | "ground" | "unheated" | "adjacent"
wall.bFactor             ?                                     // solo se boundary ≠ external
opening.uValueWm2K       ?
projectSettings.thermalBridges: { junction, lengthM, psiWmK }[] ?
```

Regola di ricaduta, per superficie e non per stanza: se `uValueWm2K` è null si applica il coefficiente volumetrico del progetto a quella quota di volume. Questo permette di raffinare un muro alla volta, senza bloccare il progetto perché manca un dato.

Il nuovo codice sta in `src/domain/thermal/calculate.ts` (esiste già, 20 righe) come `calculateRoomLoad(project, room)`, chiamato da `calculateRoomThermal` solo quando esiste almeno un dato d'involucro. Test: una stanza tipo con risultato atteso a mano, più il caso "nessun U → stesso valore di prima".

UI: nella scheda Stanza, sotto il carico, la riga oggi recita `× 37 W/m³ = …` (`Properties.tsx:438`). Diventa `H_T 6,7 + H_V 9,2 W/K × ΔT 25 K (θ_e −5 °C, UNI EN 12831-1)`, oppure resta il volume quando si usa la stima. Nel PDF la stessa distinzione, così il tecnico sa cosa ha in mano.

## 5. Fase 2, solo se richiesta

- U da stratigrafia con `R_si`/`R_se` e correzioni (ISO 6946), più una libreria di pacchetti tipo (esistente / riqualificato / nuovo).
- Ψ da atlante (ISO 14683) con pochi nodi tipici: angolo, spalla finestra, davanzale, balcone, solaio su portico.
- `Uw` da vetro e telaio (ISO 10077-1) solo se entra un catalogo serramenti.
- Solai contro terra (ISO 13370) con il metodo del `b`.

Nessuna di queste cambia l'architettura: sono funzioni pure che alimentano i campi della fase 1.

## 6. Da non fare

**UNI/TS 11300-1 e UNI EN ISO 52016-1.** Servono a produrre `Q_H,nd` annuo per APE e Legge 10: richiedono fattori di utilizzazione, apporti solari e interni, profili d'uso, ombreggiature, e per avere un numero utilizzabile servono anche le 11300-2/3/4 (rendimenti, energia primaria, rinnovabili). È un prodotto diverso, con un altro utente e un altro regime di responsabilità. Un `Q_H,nd` calcolato a metà non certifica niente e non si può mettere in una relazione: costo alto, valore legale zero. Se un giorno serve l'APE, si integra un motore certificato di terze parti (con validazione CTI) invece di riscriverlo.

**UNI EN ISO 10211.** Il FEM per i ponti termici si usa in ricerca e per costruire gli atlanti; in un configuratore basta leggerne la tabella.

## 7. Correzioni al testo di partenza

- **Il DM 26/06/2015 non è più il riferimento**: il **DM 28/10/2025** (GU 283 del 5/12/2025) ne sostituisce integralmente gli Allegati 1 e 2 ed è **in vigore dal 3 giugno 2026**. Cambiano i limiti di `H'_T`, le verifiche d'involucro passano alle **superfici esterne lorde**, e i ponti termici si verificano su sezione corrente e nodo secondo UNI EN ISO 13788 e 10211. Un eventuale documento di calcolo deve citare il decreto nuovo.
- **La temperatura esterna di progetto non è nella 10349-1**: la 10349-1 dà le medie mensili e l'irradianza; le temperature minime di progetto stanno nella **UNI/TR 10349-2**. I gradi giorno, per la legge, restano quelli del DPR 412/93 Allegato A.
- **La 11300-1 non "sta sostituendo" un metodo con un altro**: la 11300-1:2014 è l'applicazione nazionale del metodo mensile della EN ISO 13790; la 52016-1:2018 ha riscritto il metodo orario e abolito quello stagionale. Il DM 2025 cita la 11300 come norma quadro e lascia la scelta del metodo.
- **La 11300-1 richiede i ponti termici solo lineici**: la maggiorazione percentuale e l'abaco semplificato non sono più ammessi (era già così dal 2014).
- Le edizioni delle ISO citate vanno confermate in fase di acquisto: la serie EPB 2017 è quella su cui è costruito l'impianto, ma gli aggiornamenti successivi non sono tracciati qui.

## 8. Rischi

- Un carico più basso non è un carico "sicuro": se un U è sbagliato in difetto il terminale esce sottodimensionato. Serve un avviso esplicito quando il calcolo usa U inseriti a mano e non da stratigrafia, e la ricaduta volumetrica deve restare visibile nel PDF.
- `Φ_RH` (ripresa dopo attenuazione notturna) non è incluso: corretto per un impianto in continuo, da dichiarare per impianti intermittenti.
- La 12831 non è cogente: il documento va presentato come "carico di progetto secondo UNI EN 12831-1, metodo semplificato", non come calcolo certificato.
