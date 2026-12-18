# Conto Termico 3.0 — Pompe di calore: regole per il calcolo dell'incentivo (fonti ufficiali GSE / DM 7 agosto 2025)

*Documento di ricerca per Staiano3D — data di verifica: 10 dicembre 2026. Solo fonti ufficiali (GSE, Gazzetta Ufficiale, MASE). Dove una fonte non chiarisce, il punto è elencato in §7 «Incertezze/lacune»: nessun valore è stato inventato.*

## 0. Versione in vigore e fonti

- **DM 7 agosto 2025** (MASE), «Incentivazione di interventi di piccole dimensioni per l'incremento dell'efficienza energetica e per la produzione di energia termica da fonti rinnovabili», **GU Serie Generale n. 224 del 26-09-2025, codice redazionale 25A05263**. Questo è il **Conto Termico 3.0** (sostituisce il DM 16 febbraio 2016, «2.0»). URL: https://www.gazzettaufficiale.it/atto/serie_generale/caricaDettaglioAtto/originario?atto.dataPubblicazioneGazzetta=2025-09-26&atto.codiceRedazionale=25A05263&elenco30giorni=true — forma breve: https://www.gazzettaufficiale.it/eli/id/2025/09/26/25A05263/sg
- **Regole Applicative del Conto Termico 3.0**, approvate dal MASE il **19 dicembre 2025** (GSE, news del 19/12/2025: https://www.gse.it/servizi-per-te/news/conto-termico-3-0-pubblicate-le-regole-applicative). Testo: https://www.gse.it/documenti_site/Documenti%20GSE/Servizi%20per%20te/BIOMETANO/Regole%20e%20procedure/Regole_Applicative_CT_3_0.pdf (§9.9 intervento III.A, §9.10 III.B)
- GSE, pagina «Tipologie di interventi» (tabelle III.A/III.B): https://www.gse.it/servizi-per-te/efficienza-energetica/conto-termico-3-0/tipologie-di-interventi
- GSE, pagina «Percentuali ed erogazione degli incentivi» (65%/100%, massimali, durate, rata unica): https://www.gse.it/servizi-per-te/efficienza-energetica/conto-termico-3-0/percentuali-ed-erogazione-degli-incentivi
- GSE, pagina «Chi può accedere»: https://www.gse.it/servizi-per-te/efficienza-energetica/conto-termico-3-0/chi-puo-accedere
- MASE, comunicato 5 agosto 2025 (limite di spesa annua 900 M€: 400 PA, 500 privati): https://www.mase.gov.it/portale/-/energia-via-libera-al-conto-termico-3.0-piu-incentivi-per-efficienza-e-rinnovabili-negli-edifici
- Confronto 2.0: DM 16 febbraio 2016, Allegati I–II (GSE): https://www.gse.it/documenti_site/documenti%20gse/servizi%20per%20te/conto%20termico/normativa/allegato%20decreto%20interministeriale%2016%20febbraio%202016.pdf

Le tabelle sotto sono dell'**Allegato 1** (requisiti, Tabelle 3–5) e dell'**Allegato 2** (metodologia, §2.1, Tabelle 8–9) del DM 7/8/2025, richiamate dalle Regole §9.9.1 e §9.9.3.

## 1. Ammissibilità per le pompe di calore

### 1.1 Categorie di intervento (Titolo III)

| Sigla | Intervento | Riferimento | Limite di potenza |
|---|---|---|---|
| **III.A** | Sostituzione di impianti di climatizzazione invernale esistenti con impianti dotati di **pompe di calore elettriche o a gas** (aerotermica, geotermica, idrotermica), anche combinati per ACS | DM art. 8, c.1, lett. a) | Pu nominale **≤ 2.000 kW** |
| **III.B** | Sostituzione con **sistemi ibridi factory made o bivalenti** a pompa di calore, inclusa PdC «add-on» | DM art. 8, c.1, lett. b) | ≤ 2.000 kWt |
| III.E | Sostituzione scaldacqua elettrici/a gas con scaldacqua a pompa di calore (solo ACS) | DM art. 8, c.1, lett. e) | — (40% spesa, massimale 500/1.500 € per capacità/classe) |

Per Staiano3D rilevano **III.A** (aria-acqua idroniche, split/multisplit aria-aria, VRF/VRV, canalizzati a espansione, geotermiche) e, se mai modellati, **III.B** (ibridi).

### 1.2 Condizioni strutturali (III.A)

- **Solo sostituzione, mai nuova installazione**: deve esistere un impianto di climatizzazione invernale preesistente, su **edificio esistente** (o parte/unità immobiliare dotata di impianto di climatizzazione). Edifici nuovi/grezzi esclusi. Sostituzione **parziale** ammessa solo se l'impianto originario ha **più generatori** e se ne sostituisce almeno uno.
- Categoria catastale **F esclusa** (Regole §9.9.1).
- Il nuovo generatore deve asservire le **medesime utenze** ante-operam.
- Potenza termica nominale complessiva post-operam (generatori nuovi + non sostituiti) **≤ 2.000 kWt**.
- **Solo unità esterna split/VRF**: ammessa la sostituzione della sola unità esterna (split/multisplit, VRF/VRV e PdC con scambio interno ad acqua quando l'unità interna non è il generatore sostituito), mantenendo circuito frigorifero e unità interne — novità CT 3.0 rispetto al 2.0 (Regole §9.9.1 e p. 95: ammessa anche per split/multisplit, v. §7.4 risolto).
- Usi ammessi oltre il riscaldamento: ACS, calore di processo (industriale/artigianale/agricolo), riscaldamento piscine/centri benessere — **a condizione che la climatizzazione invernale resti prevalente** (criterio del 51% della potenza del singolo generatore citato nelle FAQ GSE: v. §7, non verificato in tabella DM).

### 1.3 Chi può accedere

| Soggetto | Titolo III (PdC) | Note |
|---|---|---|
| Pubbliche Amministrazioni | Sì (anche Titolo II) | Prenotazione possibile; diagnosi anticipabile |
| Privati (persone fisiche, titolari reddito d'impresa/agrario, non RUNTS/non PA) | Sì su **residenziale e terziario** | Per il Titolo II solo terziario (irrilevante per III.A) |
| Imprese ed ETS economici | Sì, **solo PdC elettriche** (gas escluse, art. 25) | Richiesta preliminare obbligatoria; intensità per dimensione (§3.2) |
| ETS non economici | Sì, assimilati alle PA (anche cumulo, §3.4) | — |
| Tramite ESCO / CER / autoconsumo collettivo / PPP (solo PA) | Sì | Regole di cumulo del beneficiario finale |

Esclusioni rilevanti per il software: nuova installazione senza generatore sostituito; edificio nuovo; caldaia a condensazione da sola per imprese (non incentivabile); PdC a gas per imprese/ETS economici.

## 2. Requisiti tecnici minimi (Allegato 1, Tabelle 3–4 DM; Regole §9.9.1)

Le PdC **elettriche** devono avere **ηs% (efficienza stagionale del riscaldamento) e SCOP almeno pari ai minimi Ecodesign in zona climatica «average»**, dichiarati e garantiti dal costruttore con prove **UNI EN 14825**. **Non esistono COP minimi puntuali nel CT 3.0** (il COP entra solo per i `fixed double duct`, §3.1). Per le idroniche la classe è **bassa temperatura (BT, dati W35)** o **media temperatura (MT, dati W55)** a seconda del **terminale realmente installato** (radiante/ventilconvettori BT → W35; radiatori/aerotermi → W55; terminali misti → W55): non è una libera scelta del progettista.

**Tabella 3 — Requisiti minimi Ecodesign, PdC elettriche** (ηs,min % / SCOPmin):

| Regolamento | Tipo (ambiente) | Denominazione | ηs,min % | SCOPmin | COPmin |
|---|---|---|---|---|---|
| 206/2012 | aria/aria ≤ 12 kW | split/multisplit | 149 (134 se GWP<150) | 3,80 (3,42) | — |
| 206/2012 | aria/aria ≤ 12 kW | fixed double duct | 149 (134) | 3,80 (3,42) | 2,60 (2,34 GWP≤150) |
| 2281/2016 | aria/aria > 12 kW | VRF/VRV | 137 | 3,50 | — |
| 2281/2016 | aria/aria > 12 kW | rooftop | 125 | 3,20 | — |
| 2281/2016 | acqua/aria | acqua/aria | 137 | 3,625 | — |
| 813/2013 | aria/acqua | aria/acqua (MT, W55) | 110 | 2,825 | — |
| 813/2013 | acqua/acqua | acqua/acqua (MT) | 110 | 2,95 | — |
| 813/2013 | aria/acqua BT | aria/acqua a bassa temperatura (W35) | 125 | 3,20 | — |
| 813/2013 | acqua/acqua BT | acqua/acqua a bassa temperatura | 125 | 3,325 | — |

**Tabella 4 — PdC geotermiche**: salamoia/aria ≤12 kW: 149/134, SCOP 3,80/3,42; salamoia/aria >12 kW: 137, 3,625; salamoia/acqua (MT): 110, 2,825; salamoia/acqua BT: 125, 3,20.

**Tabella 5 — PdC a gas** (ηs,min / SPERmin, prove UNI EN 12309-2015 assorbimento / UNI EN 16905 endotermiche; NOx <120 mg/kWht assorbimento, <240 endotermiche): aria/aria 130/1,33; acqua/aria e salamoia/aria 130/1,33; aria/acqua–acqua/acqua 110/1,13; BT 125/1,28; salamoia/acqua 125/1,28. (Fuori scopo Staiano, ma serve a etichettare III.A gas.)

**Requisiti d'impianto** (Regole §9.9.1, comuni a quasi tutti gli interventi termici):
- messa a punto ed **equilibratura** di distribuzione, regolazione e controllo;
- **valvole termostatiche a bassa inerzia termica** (o regolazione modulante equivalente sulla portata) su tutti i corpi scaldanti, **salvo**: (1) non fattibilità tecnica dimostrata nel caso specifico; (2) centralina di termoregolazione con dispositivi modulanti ambiente; (3) impianti con **temperatura media del fluido termovettore < 45 °C**;
- contabilizzazione **individuale** se impianto centralizzato a più unità/edifici;
- potenza termica utile **> 200 kW**: sistemi di contabilizzazione obbligatori + **comunicazione annuale al GSE** delle misure di energia termica prodotta/utilizzata;
- intero edificio con impianto preesistente **≥ 200 kWt** (art. 15): **diagnosi energetica ante-operam + APE post-operam**, pena decadenza.

## 3. Formula dell'incentivo (Allegato 2, §2.1 DM; Regole §9.9.3)

### 3.1 PdC elettriche (III.A)

```
Ia = Ei × Ci                                          [€/anno, per ciascun generatore]
Ei = Qu × (1 − 1/SCOP) × kp                           [kWht/anno]
Qu = Prated × Quf                                     [kWht/anno]
kp = ηs / ηs,min  Ecodesign                           [Tabella 3/4 sopra]
```

- **Prated**: potenza alle condizioni standard Ecodesign (zona average) dichiarata dal fabbricante nella Scheda Prodotto (per split ≤12 kW è la Pdesignh del Reg. 206/2012; per VRF la Prated,h del Reg. 2281/2016; per idroniche la Prated del Reg. 813/2013). **Non** è la potenza al punto operativo di catalogo.
- **Quf** (Tabella 8): ore di funzionamento convenzionali per zona climatica italiana del comune:

| Zona | A | B | C | D | E | F |
|---|---|---|---|---|---|---|
| Quf (h/anno) | 600 | 850 | 1.100 | 1.400 | 1.700 | 1.800 |

- **SCOP**: stagionale, zona average, alla temperatura applicativa (W35/W55 per le idroniche; unico per aria/aria).
- **kp**: premialità = ηs dichiarata / ηs,min della sua categoria in Tabella 3/4. Macchina al minimo → kp = 1.
- **Ci** (Tabella 9, €/kWht), scelto per tecnologia e sulla **somma delle Prated** dei generatori della stessa tipologia:

| Tecnologia | Ci ≤ 35 kW | Ci > 35 kW |
|---|---|---|
| Split/multisplit (Reg. 206/2012, ≤12 kWt/unità esterna) | 0,070 | 0,070 (unico) |
| Fixed double duct (≤12 kWt) | 0,200 | — |
| VRF/VRV (Reg. 2281/2016) — fascia **12–35 kWt** | 0,150 | 0,055 |
| Rooftop (Reg. 2281/2016) — fascia ≤35 kWt | 0,150 | 0,055 |
| Aria/acqua (Reg. 813/2013) | 0,150 | 0,060 |
| Acqua/acqua, salamoia/acqua, acqua/aria | 0,160 | 0,060 |

Fasce Ci 12–35 kWt per VRF/VRV e ≤35 kWt per rooftop: verificate su Regole p. 99, Tab. 27 (v. §7.1 risolto). Nessun valore Ci cambia.

- **Fixed double duct (eccezione)**: `Ei = Qu × (1 − 1/COP) × kp`, con kp = COP/COPmin e COPmin = **2,6** (Reg. 206/2012). È l'unico caso in cui entra il COP puntuale.
- **PdC a gas**: `Ei = Qu × (1 − 1/(SPER×CC)) × kp`, CC = 2,5, stesso Qu e Ci di Tabella 9 per tecnologia.

### 3.2 Totale, durata, massimale

```
Itot_formula = Ia × n_annualità        (2 se ΣPrated ≤ 35 kW; 5 se 35 < ΣPrated ≤ 2.000 kW)
Itot = min(Itot_formula,  intensità% × spese ammissibili)
```

- **Durate** (GSE «Percentuali», tabella erogazione): III.A e III.B: **2 anni ≤ 35 kW, 5 anni > 35 kW**. Rate annuali costanti; **unica rata se Itot ≤ 15.000 €** (e per gli aventi diritto PA/ETS/ESCO). Pagamento entro l'ultimo giorno del mese successivo alla fine del bimestre di perfezionamento della Scheda-Contratto.
- **Massimale %** (DM art. 11, c.1; GSE «Percentuali»): **65%** della spesa ammissibile (privati, PA, ETS non economici); **100%** per interventi su edifici di Comuni ≤15.000 abitanti (usati dal Comune o da terzi non imprese per attività pubblico-sociali) e su scuole/ospedali/strutture sanitarie pubbliche SSN. Per imprese/ETS economici (Titolo III, Regole §4.2.1 p. 29 + Tab. 12 p. 30, v. §7.2 risolto): base **45%** +20 punti piccola impresa = **65%**, +10 punti media impresa = **55%**, grande impresa **45%**. **Non esiste un tetto €/kW per le PdC**: la spesa serve solo al confronto col massimale percentuale. IVA ammissibile solo se è un costo per il soggetto.
- **Maggiorazioni**: +10% componenti UE e 5/10/15% moduli FV da registro valgono **solo per il Titolo II** — per III.A PdC **nessuna maggiorazione UE** (GSE «Percentuali»).
- **Trainato** (solo PA/terziario, con PdC elettrica III.A): FV+accumulo II.H al 20% del costo ammissibile (1.050–1.500 €/kW, accumulo 1.000 €/kWh) e colonnine II.G, con incentivo FV **≤ incentivo della PdC trainante**; per i privati residenziali il Titolo II è precluso (FV trainato non accessibile su residenziale, salvo CER).

### 3.3 III.B ibridi (sintesi)

Stessa formula III.A sulla sola PdC, moltiplicata per coefficiente **k**: **1,25** ibrido factory made (qualsiasi potenza); bivalente/add-on: **1,0 se Pn ≤ 35 kW, 1,1 se Pn > 35 kW** (GSE webinar CT3 03/02/2026; Allegato 2). Add-on: caldaia ≤5 anni a condensazione, PdC solo aria-acqua/acqua-acqua (aria-aria solo con vincoli architettonici); factory made: Pterm,PdC/Pterm,caldaia ≤ 0,5.

### 3.4 Cumulabilità (DM art. 17)

- Regola base: **non cumulabile con altri incentivi statali sulle stesse spese ammissibili** — quindi **niente Ecobonus/Bonus ristrutturazioni sulla stessa fattura** per persone fisiche e condomini; niente Certificati Bianchi sullo stesso intervento. Esclusi dal divieto: fondi di garanzia, fondi di rotazione, contributi in conto interessi; cumulo con incentivi CACER (DM 414/2023) nei limiti propri.
- PA ed ETS non economici su edifici propri direttamente utilizzati: cumulabile anche con contributi regionali/fondi UE/PNRR, **fino al 100%** delle spese ammissibili.
- Imprese/ETS economici: cumulabile su costi diversi; sugli stessi costi solo entro l'intensità massima per dimensione (65% piccola / 55% media / 45% grande, §3.2).
- In UI: checkbox obbligatoria «nessun altro incentivo statale sulle medesime spese ammissibili» (dichiarazione Portaltermico, con eventuale codice Registro Nazionale Aiuti di Stato). Lo stesso immobile può avere Ecobonus su involucro e CT su PdC: il divieto è per **singola spesa**, non per edificio.

### 3.5 Differenze rilevanti vs Conto Termico 2.0 (solo PdC)

| Aspetto | 2.0 (DM 16/2/2016) | 3.0 (DM 7/8/2025) |
|---|---|---|
| Efficienza rilevante | COP puntuale ≥ COPmin tabellare (es. aria/acqua COPmin 4,1) | **SCOP + ηs Ecodesign average** ≥ minimi Tab. 3/4; COP solo fixed double duct |
| Produzione incentivata | Ei = Qu×(1−1/COP), Qu = Pn×Quf | Ei = Qu×(1−1/SCOP)×**kp** (premialità ηs) |
| Ci aria/acqua | 0,110 €/kWht (≤35 kW); 0,045 (>35) | **0,150** (≤35); **0,060** (>35) |
| Quf zone A–F | 600/850/1100/1400/1700/1800 | invariata |
| Rata unica | ≤ 5.000 € | **≤ 15.000 €** |
| Soggetti Titolo II | solo PA | anche privati/imprese su **terziario** |
| Solo unità esterna split/VRF | no (sostituzione intero generatore) | **sì** |
| Massimale % esplicito | — | min(formula, 65%/100% spesa), art. 11 |
| Imprese | — | preliminare obbligatoria; PdC a gas escluse |

## 4. Esempio numerico completo (oracolo di test)

**Caso**: abitazione residenziale esistente (privato), sostituzione caldaia a gas con PdC **aria-acqua da Prated 10 kW**, zona climatica **E** (Quf = 1.700 h). Spesa ammissibile ipotizzata **18.000 €** (IVA come costo). Dati puntuali della macchina: COP 3,5 a 35 °C e 2,8 a 55 °C — **questi COP non entrano nella formula CT 3.0**: servono SCOP e ηs da Scheda Prodotto ErP alla temperatura applicativa. Nell'esempio si assumono coerentemente le coppie di scheda sotto dichiarate (ipotesi di test, non valori normativi).

**Configurazione BT** — pavimento radiante, dati W35: SCOP = 4,00; ηs = 157% (conversione Ecodesign ηs = SCOP/2,5×100 − ΣF = 160 − 3, con ΣF=3 per aria/acqua; in produzione usare l'ηs dichiarato in scheda).

| Passo | Calcolo | Valore | Fonte |
|---|---|---|---|
| Qu | 10 kW × 1.700 h | **17.000 kWht/anno** | All.2 Tab. 8 (zona E) |
| kp | 157 / 125 (ηs,min BT) | **1,256** | All.1 Tab. 3 |
| Ei | 17.000 × (1 − 1/4,00) × 1,256 | **16.014 kWht/anno** | All.2 §2.1 |
| Ia | 16.014 × 0,150 €/kWht | **2.402,10 €/anno** | All.2 Tab. 9 (aria/acqua ≤35 kW) |
| Itot formula | 2.402,10 × 2 anni (10 ≤ 35 kW) | **4.804,20 €** | DM art. 11 / GSE durate |
| Massimale 65% | 0,65 × 18.000 | 11.700 € > 4.804,20 → **vince la formula** | DM art. 11 c.1 |
| Erogazione | Itot ≤ 15.000 € | **unica rata da 4.804,20 €** | GSE «Percentuali» |

**Stessa macchina con radiatori (MT, W55)** — SCOP ipotizzato 3,00, ηs 117%: kp = 117/110 = 1,0636; Ei = 17.000 × (1−1/3,00) × 1,0636 = **12.054,5 kWht**; Ia = **1.808,18 €/anno**; Itot = **3.616,36 €**. Lezione per il test: a parità di Prated/zona, classe applicativa (terminale) e SCOP/ηs muovono l'incentivo del ~25%; i COP puntuali 3,5/2,8 **non** sono input (test negativo: codice che li usa in (1−1/COP) è da considerarsi non conforme CT 3.0, salvo fixed double duct).

## 5. Mapping ai dati Staiano3D

### 5.1 `src/domain/seasonal/estimate.ts` NON è compatibile come input della formula CT

La stima stagionale esistente calcola (righe 139–146 e default di `src/schemas/project.ts`):
`thermalHeatingKwh = (Σ designLoadW/1000) × heatingEquivalentHours (1600) × heatingLoadFactor (0,55)`, ed elettrico = termico / COP puntuale al punto operativo (fallback 3,2 per split/VRV/canalizzati, righe 172–188; nessun dato stagionale in catalogo per aria-aria).

Problemi rispetto al DM:
1. **Metodo diverso**: il CT 3.0 usa `Qu = Prated × Quf(zona)` — producibilità **convenzionale** da potenza nominale ErP e zona climatica del comune, **indipendente** da carico termico di progetto, ore equivalenti e fattore di carico dell'edificio. Usare `thermalHeatingKwh` renderebbe l'incentivo dipendente da ipotesi utente (1600×0,55 = 880 h equivalenti di default) e dal sovradimensionamento: sbagliato.
2. **Efficienza diversa**: il CT usa SCOP average + kp da ηs; `estimate.ts` usa COP puntuale al punto operativo (`heatingWaterSupplyC`/`heatingOutdoorC`) e include anche il raffrescamento (EER), irrilevante per III.A.
3. **Split/VRV/canalizzati**: oggi fallback COP unico 3,2 — inutilizzabile per CT (servono SCOPmin di categoria 3,50–3,80 e Ci dedicati 0,070/0,150).

Usi legittimi della stima esistente: verifica di plausibilità/dimensionamento (Prated vs carico di progetto) e stima consumi cliente — da tenere **separata e non etichettata** come calcolo CT. In UI l'incentivo va presentato come «stimato da producibilità convenzionale DM All. 2».

### 5.2 Dati macchina oggi presenti / mancanti

Presenti (`src/domain/catalogs/heat-pump-schema.ts`, operatingPoints): `heatingW/maxHeatingW`, `cop`/`eer` nullable, `heatingWaterSupplyC`, `heatingOutdoorC`, condizioni in stringa libera. **Assenti ovunque in catalogo** (verificato: nessun campo SCOP/ηs in `catalog-data/generated/*.json` né negli schemi `src/domain/catalogs`): SCOP average, ηs%, Prated ErP, refrigerante/GWP, regolamento Ecodesign di appartenenza.

### 5.3 Dati da aggiungere (per macchina × applicazione)

| Dato | Serve per | Note |
|---|---|---|
| Tecnologia (sorgente/terminale): aria/acqua, acqua/acqua, salamoia/acqua, aria/aria split, VRF/VRV, rooftop, acqua/aria, fixed double duct | Ci Tab. 9, ηs,min Tab. 3/4 | Split vs VRF: soglia **12 kW per singola unità esterna** (Reg. 206/2012 ≤12, Reg. 2281/2016 >12), non somma impianto |
| Regolamento Ecodesign (206/2281/813) | Prated di riferimento, minimi | |
| **Prated** (kW, average, da Scheda Prodotto ErP) | Qu, fascia 35 kW, durata | Idroniche/split: −10 °C; VRF/rooftop: +7 °C (valori ErP) |
| **SCOP average** W35 e W55 (idroniche) / unico (aria-aria) | Ei, verifica soglia | Non derivare dal COP puntuale |
| **ηs% average** W35/W55 | kp = ηs/ηs,min | Usare valore dichiarato; la conversione ηs = SCOP/2,5×100 − ΣF è solo di ripiego |
| Refrigerante + **GWP** | soglia split 149/3,80 vs 134/3,42 se GWP<150 | Nessun divieto refrigerante nel CT in sé |
| COP al punto ErP (solo fixed double duct) | formula eccezione, kp=COP/2,6 | |
| Classe applicativa ammessa (BT/MT) | scelta W35/W55 | Vincolata al terminale installato in progetto (radiante/fancoil BT → W35; radiatori → W55; misti → W55) |

### 5.4 Input progetto da aggiungere in UI

zona climatica A–F (da comune), soggetto (privato residenziale/terziario, PA, impresa+dimensione, ETS), spesa ammissibile € (IVA solo se costo), generatore ante-operam (esisteva/funzionante, stessa utenza), sostituzione totale/parziale, solo-unità-esterna sì/no, terminali (BT/MT), checkbox non-cumulo (§3.4), eventuale multi-generatore (somma Prated per fascia Ci/durata). Pseudocodice: `Ia = Σ_i Prated_i × Quf(zona) × (1−1/SCOP_i) × (ηs_i/ηsmin_i) × Ci(somma Prated tipolog.)` → `Itot = min(Ia×anni, intensità×spesa)`.

Documentazione da esporre in UI come checklist (Regole §9.9/§12): ≤35 kW fuori catalogo → certificazione produttore se incentivo >3.500 €; >35 kW → asseverazione tecnico + certificazione; ≥100 kW → relazione tecnica + schemi (geotermia: sonde); ≥200 kWt ante → diagnosi + APErab; dossier fotografico ante/post con targhe.

## 6. Sintesi implementativa (costanti da codificare)

Quf A–F: 600/850/1100/1400/1700/1800 • Ci e ηs,min/SCOPmin: tabelle §2–§3 (fasce Ci: rooftop ≤35 kWt, VRF 12–35 kWt) • soglie: 12 kW (regolamento split/VRF), 35 kW (Ci/durata/documenti), 200 kW (contabilizzazione/diagnosi), 2.000 kW (tetto III.A), 15.000 € (rata unica) • massimale 65%/100% (privati/PA/ETS non economici); imprese Titolo III 65% piccola / 55% media / 45% grande (base 45% +20/+10, Regole §4.2.1 p. 29 + Tab. 12 p. 30) • anni 2/5.

## 7. Incertezze / lacune esplicite (non inventare: verificare prima del rilascio)

1. **§7.1 RISOLTO — Layout Tabella 9 (All.2)**: Tabella 9 verificata su Regole p. 99 Tab. 27: rooftop ≤35 kWt (Ci 0,150 / >35 kWt 0,055), VRF 12–35 kWt (Ci 0,150 / >35 kWt 0,055). Etichette di fascia aggiornate in §3.1; nessun valore Ci cambia. Resta come nota (§2/Tab. 3) la riga «fixed double duct» (ηs/SCOP condivisi con split: COPmin 2,60 vs 2,34 se GWP≤150, kp «pari a 2,6» in All.2 §2.1) — non è una lacuna sulle fasce Ci.
2. **§7.2 RISOLTO — Intensità imprese Titolo III per dimensione**: da Regole §4.2.1 p. 29 + Tab. 12 p. 30: **65% piccola / 55% media / 45% grande** (base 45% +20 punti piccola, +10 punti media). Codificate in §3.2 e §6.
3. **§7.3 RISOLTO** (2026-12-17, testo Regole GSE del 16/12/2025, cap. 12): il generatore sostituito deve essere funzionante al momento dell’intervento; oltre +10% di potenza serve giustificazione asseverata (PdC: asseverazione non richiesta fino a 10 kW post-operam); prevalenza riscaldamento = 51% della potenza di ogni generatore. Richiesta di accesso diretto entro 90 giorni dalla conclusione (§4.1.1); imprese/ETS economici: richiesta preliminare prima dell’avvio lavori. Eventuali modifiche successive non verificate.
4. **§7.4 RISOLTO — Estensione «solo unità esterna» agli split/multisplit**: solo-unità-esterna ammessa anche split/multisplit (oltre ai VRF, espliciti in All.1 §3.1.2), Regole p. 95. Aggiornato §1.2.
5. Segnalazione di letteratura tecnica (2026, **non ufficiale**) di un possibile disallineamento del Portaltermico nel kp per BT (denominatore 110 invece di 125): il software deve usare il denominatore Tabella 3 (125 BT), non replicare eventuali bug del portale.
6. Conversione ηs↔SCOP (CC=2,5, ΣF): usare sempre i valori dichiarati in Scheda Prodotto ErP; ΣF per tipo sorgente/terminale non è tabellata nel DM.
7. Eventuale **trattenuta/costi GSE** sull'erogazione non verificati in fonte ufficiale in questa ricerca: non includerla in UI finché non verificata nelle Regole.
8. Il testo integrale GU non è stato recuperato in forma macchina-legibile con i tool disponibili (pagina GU restituisce solo l'intestazione; PDF rifiutato dal fetcher): le tabelle sono state incrociate tra DM All.1 §3.1 / All.2 §2.1 (estratti verbatim), PDF Regole GSE indicizzato e pagina GSE «Percentuali». **Azione consigliata**: scaricare il PDF GU 25A05263 e fare diff visivo delle costanti §6 prima del rilascio.
