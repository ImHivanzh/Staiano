# Audit dei modelli 3D Cordivari mancanti

**Data:** 28 novembre 2026
**Perimetro:** i tre cataloghi Cordivari caricati dall'app (`cordivari.json`, `cordivari-comfort.json`,
`cordivari-range.json`): **107 famiglie, 3.384 prodotti**.
**Domanda:** quali famiglie Cordivari non hanno un modello 3D dedicato e quali vanno implementate.

## 1. Esito

Prima di questo intervento **12 famiglie su 107 (444 prodotti, 13,1%)** avevano un elemento Blender
dedicato, ripetuto dal viewer; le altre usavano la ricostruzione procedurale (`device-detail.ts`).
La lacuna più grave era nei **radiatori living a lame**: il renderer li disegnava come lamelle a
tutta profondità, mentre le schede documentano profili tondi, rettangolari ed ellittici con passo
proprio. Gli scaldasalviette usavano una ricostruzione generica (collettori laterali + barre), senza
i profili di collettore e barra stampati nelle schede.

Dopo l'intervento **tutte le 107 famiglie / 3.384 prodotti hanno una rappresentazione dedicata**:

- **43 famiglie / 2.331 prodotti** con elemento Blender ripetuto (living, Ardesia, Tamara/Arianna).
- **63 famiglie / 1.051 prodotti** di scaldasalviette con profili di collettore/barra nel renderer
  (`towel-profiles.ts`): tondi, semiovali, quadri, barre tonde, piatte, ellittiche, doppia fila,
  fasce. Non un GLB per famiglia: i prodotti sono a misura fissa e il passo delle barre non è
  pubblicato; il GLB non aggiungerebbe quote.
- **Rosy Mirror / 2 prodotti** con barre verticali 50×10, collettori Ø38 e specchio centrale.

| Gruppo                            | Famiglie |  Prodotti | Modello 3D                                     |
| --------------------------------- | -------: | --------: | ---------------------------------------------- |
| Ardesia 2–6 colonne               |        5 |       135 | GLB `models3d/ardesia-*` (mesh del produttore) |
| Tamara Tandem V/O, Arianna Tandem |        3 |        76 | GLB `hvac/cordivari-*-tandem-element`          |
| Rosy, Rosy Tandem                 |        4 |       233 | GLB `hvac/cordivari-rosy*-element`             |
| Living con elemento Blender       |       31 |     1.887 | GLB `hvac/cordivari-*-element`                 |
| Scaldasalviette con profili       |       63 |     1.051 | `towel-profiles.ts` + `radiatorDetail`         |
| Rosy Mirror                       |        1 |         2 | barre 50×10, collettori Ø38, specchio          |
| **Totale**                        |  **107** | **3.384** |                                                |

## 2. Metodo

- Conteggi dai JSON in `catalog-data/generated/` (prodotti Cordivari, tutte le famiglie).
- Registro dei modelli: `src/domain/catalogs/tandem-sections.ts` (elemento ripetuto),
  `towel-profiles.ts` (scaldasalviette), `radiator-sections.ts` (Ardesia),
  `global-sections.ts` (Global).
- Profili, passi e quote dalle schede tecniche Cordivari 2025/2026 e dal catalogo Range 2025
  già archiviati in `catalog-data/sources/` (hash in `sources-manifest.json`).
- Fallback procedurale: `src/configurator/viewer3d/device-detail.ts`.
- La quota di profondità è quella di catalogo, già stimata dall'import dove la scheda non la
  pubblica; non è stata cambiata.

## 3. Famiglie implementate

Un GLB per profilo; le versioni verticale/orizzontale e le finiture condividono lo stesso elemento.
Il viewer lo ripete al passo di catalogo e ne allunga solo la parte centrale
(`tandemSectionVertexY`); i collettori alle due testate restano fissi.

| Famiglie                                                          | Prodotti | Elemento                             | Passo | Profilo                               | Profondità | Teste fisse | Scheda             |
| ----------------------------------------------------------------- | -------: | ------------------------------------ | ----: | ------------------------------------- | ---------: | ----------: | ------------------ |
| Alice 18 V/O, Alice 18 Tandem V/O, Giada 18 inox V/O (2 finiture) |      375 | `cordivari-alice18[-tandem]-element` |    25 | tondo Ø18, collettori Ø30             |    55 / 85 |          32 | Alice 18, Giada 18 |
| Alice 22 V/O, Alice 22 Tandem V/O                                 |      251 | `cordivari-alice22[-tandem]-element` |    30 | tondo Ø22, collettori Ø30             |    55 / 85 |          32 | Alice 22           |
| Alice 25 V/O, Alice 25 Tandem V/O                                 |      256 | `cordivari-alice25[-tandem]-element` |    37 | tondo Ø25, collettori Ø30             |    65 / 95 |          32 | Alice 25           |
| Karin VX V/O, Karin VX Tandem V/O                                 |      197 | `cordivari-karin[-tandem]-element`   |    25 | rettangolare 15×20, collettori Ø30    |    55 / 85 |          32 | Karin VX           |
| Keira V/O, Keira Tandem V                                         |       22 | `cordivari-keira[-tandem]-element`   |    30 | rettangolare 10×50, collettori Ø38    |    55 / 85 |          40 | Keira              |
| Doriana V/O                                                       |      105 | `cordivari-doriana-element`          |    36 | tondo Ø25, collettori semiovali 30×40 |         40 |          48 | Doriana            |
| Tamara V/O                                                        |       56 | `cordivari-tamara-element`           |    60 | ellittico 50×25, collettori Ø30       |         30 |          34 | Tamara             |
| Rosy 70 V/O, Rosy 70 Tandem V/O                                   |      619 | `cordivari-rosy70[-tandem]-element`  |    76 | rettangolare 70×11, collettori Ø30    |    55 / 85 |          46 | Rosy 70            |
| Rosy Max V                                                        |        6 | `cordivari-rosy-max-element`         |    56 | doppia fila 50×10, collettori Ø38     |         85 |          41 | Rosy Max           |

Totale: **31 famiglie, 1.887 prodotti, 15 GLB**.

Correzioni di catalogo necessarie per il mapping:

- Alice 25 e Doriana hanno una quota fissa sull'altezza delle versioni orizzontali
  (Alice 25: `n × 37 − 9`; Doriana: `n × 36 + 9`). È modellata in `heightAdditionMm` nel registro.
- Alice 25 Tandem verticale ha `widthAdditionMm = −9`; Keira ha `−7`; Rosy Max ha `−6`.
- Giada 18 riusa il GLB di Alice 18 perché profilo e passo coincidono.
- Il viewer scala l'intero corpo lungo l'asse di ripetizione (`tandemStackFactor`) per farlo
  combaciare con l'ingombro di catalogo; passo e larghezza dell'elemento scalano insieme, quindi
  il collettore resta continuo (gioco 0,4 mm). Il passo interno si scosta della stessa
  percentuale: al massimo ~5,3% (Arianna Tandem a 6 elementi).

## 4. Scaldasalviette e Rosy Mirror

- **63 famiglie / 1.051 prodotti**: `src/domain/catalogs/towel-profiles.ts` memorizza per famiglia
  il profilo del collettore (tondo Ø30/Ø38, semiovale 30×40, quadro 30×30), della barra (tonda
  Ø18/22/25/38, piatta 20×15, 30×10, 50×10, 50×25, 70×11), la doppia fila e le fasce. Il profilo
  viene dalle schede Comfort 2025/2026 e dal catalogo Range 2025.
- `radiatorDetail` disegna collettori e barre con quelle quote; il numero e il passo delle barre
  restano illustrativi (55–85 mm) perché le schede non li pubblicano. Le fasce (5 per
  Naike/Anna/Lucy/Gloria, 3 per Samira) sono una lettura delle foto, non una quota.
- **Rosy Mirror (2 prodotti)**: 10 barre verticali 50×10, collettori Ø38 e specchio centrale
  (MC50). Le varianti MD50/MS50 non sono selezionabili nel progetto.
- Nessun GLB per famiglia: i prodotti sono a misura fissa (400–1800 mm) e le barre non hanno un
  passo quotato; il renderer usa i profili, quindi larghezza, altezza e profondità restano quelle
  di catalogo senza elementi ripetuti da scalare.

## 5. Verifiche

- `npx vitest run src/domain/catalogs/tandem-sections.test.ts src/configurator/viewer3d/cordivari-living-models.test.ts`
  → **26 test superati**. Il test di dominio scorre **tutti i 2.196 prodotti** delle 38 famiglie
  del registro (le 5 Ardesia restano coperte da `radiator-sections.test.ts`) e verifica che ognuno
  usi il proprio elemento; il test GLB carica i 15 file e controlla un solo mesh, ingombro
  `passo − 0,4 mm × 1.800 mm × profondità` e centro, con tolleranza 0,05 mm. Un terzo test
  verifica che la scala di ripetizione resti entro il 10% per tutti i prodotti registrati.
- `npx vitest run src/domain/catalogs/towel-profiles.test.ts src/configurator/viewer3d/device-detail.test.ts`
  → **24 test superati**. Il primo copre le 63 famiglie e i 1.051 prodotti, i profili campione e
  Rosy Mirror; il secondo include l'ingombro di tutte le 939 varianti del catalogo radiatori,
  quindi ogni profilo resta dentro larghezza, altezza e profondità dichiarate.
- Verifica visiva nella vista 3D dell'app su server di sviluppo (porta 3021): Claudia, Samira,
  Rosy Mirror, Alessandra CL 50, Gloria 22 Plus e Katia VXn Plus (doppia fila), schermate in
  `output/verifiche-realismo/cordivari-*-3d.png`. Barre tonde, lamelle piatte a fasce e specchio
  sono visibili; nessun errore runtime/console (il controllo è del fixture Playwright, file
  temporaneo poi rimosso).
- `npx tsc --noEmit` pulito sui file modificati; ESLint pulito sui file modificati.
- Blender 5.2: `scripts/blender/cordivari-living.py` esporta i 15 GLB, salva
  `assets/blender/cordivari-living-realistic.blend` e il foglio di controllo
  `output/verifiche-realismo/cordivari-living.png` (15 gruppi da 5 elementi).
- Il test di dominio fallisce se si aggiunge una famiglia al registro senza prodotti, se un
  prodotto della famiglia non rispetta passo/profondità/quota o se il GLB cambia ingombro.

## 6. Limiti

- Sono ricostruzioni visive, non CAD Cordivari: profili e passi vengono dalle schede, la forma
  delle testate e dei ponti di saldatura è illustrativa.
- La scala uniforme sull'asse di ripetizione fa combaciare l'involucro con il catalogo, ma il
  passo interno del modello si scosta fino a ~5,3% (Arianna Tandem a 6 elementi); le quote
  funzionali (posa, ingombri, PDF, calcoli) restano quelle dei campi di catalogo.
- La seconda fila di Keira Tandem è sfalsata di mezzo passo e si sovrappone in profondità per
  stare negli 85 mm di catalogo: la sovrapposizione non è documentata dal disegno.
- La quota di profondità di Rosy 70 e Rosy Max è quella stimata dall'import (55/85 mm), non
  pubblicata in tabella.
- Per gli scaldasalviette il passo e il numero delle barre sono illustrativi; le fasce sono una
  lettura delle foto. I profili di collettore e barra sono invece quelli stampati in scheda.
- Rosy Mirror modella lo specchio centrale (MC50); le varianti laterali MD50/MS50 non sono
  selezionabili nel progetto. Lo specchio è un piano riflettente, non un vetro con spessore.
- Il foglio di controllo dei living è un render Blender; la verifica in-app è stata fatta su
  server di sviluppo, non sull'EXE installato.

## 7. Prossimi passi

1. Verifica visiva sull'EXE installato e nel dossier PDF con progetti che contengano living,
   scaldasalviette e Rosy Mirror.
2. Se servono asset GLB anche per gli scaldasalviette, convertire i profili di `towel-profiles.ts`
   in elementi per barra; il passo resterebbe illustrativo finché non arriva un disegno quotato.
3. Rosy Mirror: selettore della variante specchio (centrale/destra/sinistra) nel progetto.
4. Aggiornare `pitchMm` e `bands` se arrivano disegni con il passo reale delle barre.
