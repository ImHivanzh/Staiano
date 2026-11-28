# Modelli 3D mancanti

Audit al 28 novembre 2026 sui cataloghi in `catalog-data/generated/`. Rigenerabile con:

```
node scripts/verification/audit-models.mjs
```

Il comando scrive `output/modelli-mancanti.json` e stampa il riepilogo. Le regole di
copertura replicano quelle del viewer e sono indicate nel file: quando cambia un
renderer va aggiornato anche lo script.

## Copertura

| Catalogo | Prodotti | Modello 3D | Mancanti |
| --- | ---: | --- | ---: |
| Radiatori Cordivari + Global + Lazzarini + Zehnder | 4.095 | elemento Blender ripetuto (2.499), profilo procedurale dedicato (1.596) | 0 |
| Stufe | 170 | un GLB per finitura | 0 |
| Split e cassette | 26 famiglie | manifest + GLB | 0 |
| Pompe di calore | 157 | GLB per famiglia/taglia | 0 |
| VRV | 7 | manifest split | 0 |
| Terminali Ecoclima | 127 famiglie | GLB per variante, corpo generico per le famiglie dichiarate | 0 |
| Ventilconvettori | 174 | GLB per famiglia o per taglia | **0** |

## Radiatori: la copertura è misurata, non dichiarata

`src/configurator/viewer3d/radiator-coverage.test.ts` chiama le stesse funzioni del
viewer per ogni variante dei sei cataloghi e scrive `output/radiatori-copertura.json`.
Tre livelli: `glb` (elemento o sezione Blender), `profilo` (ricostruzione procedurale
dedicata, con profili e passi di catalogo), `generico` (scatola senza dettagli).

Misura al 28 novembre 2026:

| Produttore | Prodotti | Elemento Blender | Profilo procedurale | Senza geometria |
| --- | ---: | ---: | ---: | ---: |
| Cordivari | 3.384 | 2.331 | 1.053 | 0 |
| Zehnder | 629 | 156 | 473 | 0 |
| Lazzarini | 63 | 0 | 63 | 0 |
| Global | 19 | 12 | 7 | 0 |

Zehnder Charleston 2–6 colonne (156 prodotti) è passato a elemento Blender il
28 novembre 2026: un elemento da 46 mm ripetuto, con i collettori continui e le colonne
ovali. Gli altri 473 prodotti Zehnder (Toga 70, Excelsior, Metropolitan, Zeno, Forma,
Kleo, Orbis, Nova Easy…) restano ricostruzioni procedurali con profili di catalogo: non
sono "senza geometria", ma non hanno un GLB. I 1.053 Cordivari procedurali sono
scaldasalviette (barre e collettori con profili reali) e Rosy Mirror, dove la scheda non
pubblica il passo delle barre: un GLB non aggiungerebbe quote.

## Ventilconvettori: cosa manca

| Famiglia | Prodotti | Stato | Motivo |
| --- | ---: | --- | --- |
| Innova FÄRNA | 2 | **fatto** | GLB dedicato, 2 taglie |
| Innova Ducto | 5 | **fatto** | GLB dedicato |
| Innova Ducto THIN | 5 | **fatto** | GLB dedicato |
| Innova Ducto Multi | 4 | **fatto** | un GLB per larghezza |
| Innova Ducto Multi THIN | 4 | **fatto** | un GLB per larghezza |
| Innova OSMO RS | 5 | **fatto** | un GLB per larghezza, dalla scheda OSMO 2026 |
| Aermec FCZ | 29 | **fatto** | un GLB per combinazione larghezza-altezza (6 taglie) |
| Aermec FCZ P, FCZ PO | 47 | **fatto** | GLB del gruppo nudo senza mobile, scelto per profondità (453 o 558 mm) e non per famiglia |
| Olimpia Splendid Bi2 Naked SLI, SLIR | 14 | **fatto** | un GLB per serie: ultraslim (profondità 126, altezza 576) e slim (198, 599), dalla scheda ufficiale Olimpia |

## Correzione dei dati Aermec FCZ P/PO

La scheda `aermec-fcz-p.pdf` (pagina DIMENSIONI) quota **A = altezza (216 mm),
C = profondità (453/558 mm), D = lunghezza**. L'importatore assegnava altezza = C e
profondità = A: le 47 varianti risultavano alte 453 mm e profonde 216 mm, cioè il
contrario del disegno. Corretto in `scripts/catalog-import/fan-coils.py`, catalogo
rigenerato (`fan-coils.json`, 47 prodotti cambiati, nessun altro), test di non
regressione in `fan-coil-models.test.ts`. I progetti già salvati conservano le quote
della propria revisione di catalogo.

## Modelli realizzati

Generatori: `scripts/blender/innova-farna.py`, `scripts/blender/innova-ducto.py`.
Verifica: `scripts/blender/verify-fidelity.py`, rapporto in `output/fidelity/`.

| File | Prodotti | Ingombro verificato (mm) | Triangoli | Byte |
| --- | ---: | --- | ---: | ---: |
| `innova-farna-small-realistic.glb` | 1 | 650,0 × 440,0 × 131,0 | 902 | 74.992 |
| `innova-farna-big-realistic.glb` | 1 | 793,0 × 540,0 × 131,0 | 902 | 93.316 |
| `innova-osmo-rs-realistic-{680,880,1080,1280,1480}.glb` | 5 | larghezza × 580,0 × 129,0 | 1.012 | ~47.000 |
| `aermec-fcz-realistic-{640,750,980,1200,1320}-486.glb` | 5 | larghezza × 486,0 × 220,0 | 1.090 | ~55.000 |
| `aermec-fcz-realistic-1320-591.glb` | 1 | 1320,0 × 591,0 × 220,0 | 1.090 | ~55.000 |
| `aermec-fcz-bare-realistic-453.glb` | 40 | 793,0 × 216,0 × 452,5 | 550 | 44.016 |
| `aermec-fcz-bare-realistic-558.glb` | 7 | 793,0 × 216,0 × 557,5 | 550 | 43.888 |
| `olimpia-bi2-naked-ultraslim-realistic.glb` | 8 | 1125,0 × 576,0 × 126,0 | 290 | 24.364 |
| `olimpia-bi2-naked-slim-realistic.glb` | 6 | 1110,0 × 599,0 × 198,0 | 290 | 23.840 |
| `zehnder-charleston-{2..6}-realistic.glb` | 156 | 46,0 × 600,0 × 62/100/136/173/210 | 296–888 | 16.588–47.200 |
| `innova-ducto-realistic.glb` | 5 | 990,0 × 240,0 × 695,0 | 852 | 59.624 |
| `innova-ducto-thin-realistic.glb` | 5 | 990,0 × 185,0 × 575,0 | 852 | 59.072 |
| `innova-ducto-multi-realistic-{600,800,1000,1200}.glb` | 4 | 790/990/1190/1440 × 240,0 × 695,0 | 2.532 | ~154.000 |
| `innova-ducto-multi-thin-realistic-{600,800,1000,1200}.glb` | 4 | 790/990/1190/1440 × 185,0 × 575,0 | 2.532 | ~154.000 |

Scostamento dall'ingombro di catalogo: 0,0 mm su tutti e 12 i file. Il primo giro
misurava 240,6 mm perché le viti a filo sporgevano di 0,6 mm sopra il piano: sono state
arretrate nello script, non coperte dalla tolleranza.## Come rigenerare

```
blender -b --factory-startup --python scripts/blender/innova-farna.py
blender -b --factory-startup --python scripts/blender/innova-ducto.py
blender -b --factory-startup --python scripts/blender/verify-fidelity.py -- \
    public/models/hvac/innova-farna-small-realistic.glb 650 440 131 output/fidelity/farna-small
```

I `.blend` modificabili finiscono in `assets/blender/innova-farna.blend` e
`assets/blender/innova-ducto.blend`. Le foto di riferimento sono in
`assets/references/2026-11-28/`.

## Collegamento all'applicazione

`src/domain/catalogs/fan-coil-models.ts` mappa famiglia e larghezza sul GLB;
`FanCoilMeshes.tsx` lo carica con `GreeDuctedBody`, che scala il modello sulle quote
salvate nel progetto. Il test `src/domain/catalogs/fan-coil-models.test.ts` verifica
che ogni variante delle famiglie coperte abbia un file esistente e che l'ingombro
caricato coincida con il catalogo entro 1 mm.
