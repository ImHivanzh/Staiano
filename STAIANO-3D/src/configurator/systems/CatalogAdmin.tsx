"use client";
import Image from "next/image";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  Books,
  CaretDown,
  Cube,
  Fire,
  Snowflake,
  Wind,
} from "@phosphor-icons/react";
import { radiatorCatalogs } from "@/domain/catalogs/radiators";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { AirTerminalCalculator } from "./AirTerminalCalculator";
import { Models3DPanel } from "./Models3DPanel";
import { hvacCatalog } from "@/domain/catalogs/hvac";
import { splitCatalog } from "@/domain/catalogs/splits";
import { splitSeriesPresentations } from "@/domain/catalogs/split-presentation";
import { fanCoilCatalog } from "@/domain/catalogs/fan-coils";
import { heatPumpCatalog } from "@/domain/catalogs/heat-pumps";
import { vrvCatalog } from "@/domain/catalogs/vrv";
import { CommercialCatalog } from "./CommercialCatalog";
import { StoveCatalog } from "./StoveCatalog";
import { EasyfattCatalogEditor } from "./EasyfattMappings";
import { airTerminalCoverage } from "@/domain/air-terminals/data-quality";
import styles from "./CatalogAdmin.module.css";

const catalogTabs = [
  {
    id: "clima",
    label: "Climatizzazione",
    hint: "Split, VRV e ventilconvettori",
    icon: Snowflake,
  },
  {
    id: "riscaldamento",
    label: "Riscaldamento",
    hint: "Stufe, pompe di calore e radiatori",
    icon: Fire,
  },
  {
    id: "aria",
    label: "Diffusione aria",
    hint: "Bocchette Ecoclima e verifica portate",
    icon: Wind,
  },
  {
    id: "strumenti",
    label: "Modelli 3D e Easyfatt",
    hint: "Geometrie locali e codici gestionali",
    icon: Cube,
  },
] as const;

type PanelSection = { id: string; label: string };

function PanelIntro({
  children,
  sections,
  label,
}: {
  children: ReactNode;
  sections: PanelSection[];
  label: string;
}) {
  return (
    <header className={styles.panelHead}>
      <p className={styles.panelLead}>{children}</p>
      <nav className={styles.jump} aria-label={label}>
        <span className={styles.jumpLabel}>In questa area</span>
        {sections.map((section) => (
          <a key={section.id} href={`#${section.id}`}>
            {section.label}
          </a>
        ))}
      </nav>
    </header>
  );
}

function EmptyCatalog({ area }: { area: string }) {
  return (
    <div className={styles.empty} role="status">
      <Books size={26} aria-hidden="true" />
      <div>
        <strong>Nessun dato locale per {area}</strong>
        <p>
          La revisione installata non contiene voci per questa sezione. Verifica
          l’aggiornamento dell’app prima di usare il catalogo.
        </p>
      </div>
    </div>
  );
}

function SeriesDetails({
  children,
  summary,
}: {
  children: ReactNode;
  summary: ReactNode;
}) {
  return (
    <details className={styles.models}>
      <summary>
        <CaretDown size={14} aria-hidden="true" />
        {summary}
      </summary>
      {children}
    </details>
  );
}

function TableWrap({
  label,
  children,
  wide = false,
}: {
  label: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className={`${styles.tableWrap} ${wide ? styles.tableWrapWide : ""}`}
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      {children}
    </div>
  );
}

export function CatalogAdmin() {
  const [tab, setTab] = useState<(typeof catalogTabs)[number]["id"]>("clima");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const rootRef = useRef<HTMLElement | null>(null);

  function selectTab(id: (typeof catalogTabs)[number]["id"]) {
    setTab(id);
    if (rootRef.current) rootRef.current.scrollTop = 0;
  }

  function onTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = catalogTabs.findIndex((item) => item.id === tab);
    let next = current;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      next = (current + 1) % catalogTabs.length;
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      next = (current - 1 + catalogTabs.length) % catalogTabs.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = catalogTabs.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    selectTab(catalogTabs[next].id);
    tabRefs.current[next]?.focus();
  }

  return (
    <main className={`pagina ${styles.root}`} ref={rootRef}>
      <div className={styles.inner}>
        <header className={styles.masthead}>
          <div>
            <h2>Cataloghi tecnici locali</h2>
            <p className={styles.lead}>
              Modelli, condizioni dichiarate e fonti archiviate sul dispositivo.
              I dati mancanti restano da verificare; cataloghi e calcoli
              funzionano senza connessione.
            </p>
          </div>
          <p className={styles.facts}>
            <span>4 aree</span>
            <span>Fonti e revisioni tracciate</span>
            <span>Nessuna connessione richiesta</span>
          </p>
        </header>

        <div className={styles.layout}>
          <div className={styles.index}>
            <div
              className={styles.tablist}
              role="tablist"
              aria-label="Categorie dei cataloghi"
              onKeyDown={onTabKeyDown}
            >
              {catalogTabs.map(({ id, label, hint, icon: Icon }, position) => (
                <button
                  key={id}
                  ref={(node) => {
                    tabRefs.current[position] = node;
                  }}
                  type="button"
                  role="tab"
                  id={`tab-catalogo-${id}`}
                  aria-selected={tab === id}
                  aria-controls={`pannello-catalogo-${id}`}
                  aria-label={label}
                  tabIndex={tab === id ? 0 : -1}
                  className={styles.tab}
                  onClick={() => selectTab(id)}
                >
                  <span className={styles.tabIcon}>
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <span className={styles.tabText}>
                    <span className={styles.tabLabel}>{label}</span>
                    <span className={styles.tabHint} aria-hidden="true">
                      {hint}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div
            className={styles.panel}
            role="tabpanel"
            id={`pannello-catalogo-${tab}`}
            aria-labelledby={`tab-catalogo-${tab}`}
          >
            {tab === "clima" && (
              <>
                <PanelIntro
                  label="Sezioni di Climatizzazione"
                  sections={[
                    { id: "split", label: "Split" },
                    { id: "vrv", label: "VRV/VRF" },
                    { id: "ventilconvettori", label: "Ventilconvettori" },
                  ]}
                >
                  Canalizzato:{" "}
                  <strong>
                    {hvacCatalog.products.length} abbinamenti reali
                  </strong>{" "}
                  · revisione {hvacCatalog.version}. Le schede riportano i
                  modelli e le condizioni pubblicate dai produttori.
                </PanelIntro>

                <section
                  className={styles.section}
                  id="split"
                  aria-labelledby="split-title"
                >
                  <div className={styles.sectionHead}>
                    <div>
                      <h3 className={styles.sectionTitle} id="split-title">
                        Split
                      </h3>
                      <p className={styles.sectionMeta}>
                        <strong>{splitCatalog.indoorUnits.length}</strong>{" "}
                        modelli interni ·{" "}
                        <strong>{splitCatalog.combinations.length}</strong>{" "}
                        combinazioni mono/multi ·{" "}
                        <strong>{splitCatalog.outdoorUnits.length}</strong>{" "}
                        codici esterni con ingombri pubblicati · revisione{" "}
                        {splitCatalog.version}
                      </p>
                    </div>
                  </div>

                  {!splitCatalog.indoorUnits.length ? (
                    <EmptyCatalog area="lo split" />
                  ) : (
                    ["Daikin", "Mitsubishi Electric", "Gree"].map((brand) => {
                      const units = splitCatalog.indoorUnits.filter(
                        (unit) => unit.manufacturer === brand,
                      );
                      const presentations = splitSeriesPresentations
                        .filter((series) => series.manufacturer === brand)
                        .sort((a, b) => a.tier - b.tier);
                      if (!units.length && !presentations.length) return null;
                      const sources = [
                        ...new Map(
                          units.map((unit) => [
                            unit.sourceMetadata.sourceUrl,
                            unit.sourceMetadata,
                          ]),
                        ).values(),
                      ];
                      return (
                        <div key={brand} className={styles.brandGroup}>
                          <div className={styles.brandHead}>
                            <h4 className={styles.brandName}>{brand}</h4>
                            <p className={styles.brandMeta}>
                              {units.length} modelli split ·{" "}
                              {
                                splitCatalog.combinations.filter(
                                  (combination) =>
                                    combination.manufacturer === brand,
                                ).length
                              }{" "}
                              abbinamenti approvati acquisiti
                            </p>
                            {sources.length > 0 && (
                              <details className={styles.sourceDetails}>
                                <summary>
                                  Fonti ufficiali · {sources.length}{" "}
                                  {sources.length === 1
                                    ? "documento"
                                    : "documenti"}
                                </summary>
                                <ul className={styles.sourceList}>
                                  {sources.map((source) => (
                                    <li
                                      className={styles.sourceItem}
                                      key={source.sha256}
                                    >
                                      <a
                                        href={source.sourceUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        Fonte ufficiale ·{" "}
                                        {source.documentRevision}
                                      </a>
                                      <span className={styles.sourceHash}>
                                        SHA-256 {source.sha256.slice(0, 12)}… ·{" "}
                                        {source.retrievedAt
                                          ? new Date(
                                              source.retrievedAt,
                                            ).toLocaleDateString("it-IT")
                                          : "Data acquisizione non registrata"}
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            )}
                          </div>

                          <div className={styles.seriesList}>
                            {presentations.map((series) => {
                              const models = units.filter(
                                (unit) => unit.family === series.family,
                              );
                              return (
                                <article
                                  className={styles.series}
                                  key={series.family}
                                >
                                  <div className={styles.seriesMedia}>
                                    <Image
                                      src={series.productPhoto.localPath}
                                      alt={series.productPhoto.caption}
                                      width={300}
                                      height={150}
                                      unoptimized
                                      className={
                                        [
                                          "Stylish",
                                          "Perfera All Seasons",
                                        ].includes(series.family)
                                          ? styles.seriesImageCover
                                          : styles.seriesImage
                                      }
                                    />
                                  </div>
                                  <div className={styles.seriesBody}>
                                    <h5 className={styles.seriesTitle}>
                                      {series.title}
                                    </h5>
                                    <p className={styles.features}>
                                      {series.features.join(" · ")}
                                    </p>
                                    {series.gains.length ? (
                                      <ul className={styles.gains}>
                                        {series.gains.map((gain) => (
                                          <li key={gain}>{gain}</li>
                                        ))}
                                      </ul>
                                    ) : (
                                      <p className={styles.note}>
                                        Gamma di ingresso: base del confronto
                                        commerciale.
                                      </p>
                                    )}
                                    <p className={styles.links}>
                                      <a
                                        href={series.sourceMetadata.sourceUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        Funzionalità documentate · pagina{" "}
                                        {series.sourceMetadata.page}
                                      </a>
                                      <a
                                        href={series.productPhoto.sourceUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        Foto originale del produttore
                                      </a>
                                    </p>
                                  </div>
                                  <SeriesDetails
                                    summary={`${models.length} modelli · codici e misure pubblicati`}
                                  >
                                    <TableWrap
                                      label={`Codici e misure ${series.title}`}
                                    >
                                      <table className="tabella">
                                        <caption className={styles.srOnly}>
                                          Codici, capacità e ingombri della
                                          serie {series.title}
                                        </caption>
                                        <colgroup>
                                          <col className={styles.colModel} />
                                          <col className={styles.colCapacity} />
                                          <col className={styles.colSize} />
                                          <col className={styles.colMarket} />
                                        </colgroup>
                                        <thead>
                                          <tr>
                                            <th scope="col">Modello</th>
                                            <th scope="col">
                                              Freddo / caldo nominale
                                            </th>
                                            <th scope="col">
                                              Ingombro L × H × P
                                            </th>
                                            <th scope="col">
                                              Mercato della fonte
                                            </th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {models.map((unit) => (
                                            <tr key={unit.id}>
                                              <td>{unit.model}</td>
                                              <td>
                                                {unit.nominalCoolingW ?? "—"} /{" "}
                                                {unit.nominalHeatingW ?? "—"} W
                                              </td>
                                              <td>
                                                {unit.widthMm} × {unit.heightMm}{" "}
                                                × {unit.depthMm} mm
                                              </td>
                                              <td>
                                                {unit.region ??
                                                  "Fonte riportata"}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </TableWrap>
                                    {series.family === "MSZ-AY" && (
                                      <p className={styles.note}>
                                        I codici VGKP e VGK MSZ-AY hanno
                                        dotazioni diverse: Plasma Quad Plus è
                                        documentato per VGKP; VGK propone
                                        V-Blocking e Plasma Quad Connect
                                        opzionale. Verificare codice e revisione
                                        in fase d’ordine.
                                      </p>
                                    )}
                                  </SeriesDetails>
                                </article>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  )}

                  <div className={styles.notes}>
                    <p className={styles.note}>
                      Combinazioni multisplit controllate sulle tabelle del
                      produttore, comprese le capacità per singola unità. Una
                      fonte regionale non conferma disponibilità commerciale in
                      Italia; i codici restano quelli pubblicati.
                    </p>
                    <p className={styles.note}>
                      I gradini confrontano il posizionamento commerciale delle
                      serie, non l’anno di uscita. Design, filtrazione e
                      rendimento sono dimensioni diverse: una serie di design
                      non garantisce prestazioni superiori in ogni voce.
                    </p>
                  </div>
                </section>

                <section
                  className={styles.section}
                  id="vrv"
                  aria-labelledby="vrv-title"
                >
                  <div className={styles.sectionHead}>
                    <div>
                      <h3 className={styles.sectionTitle} id="vrv-title">
                        VRV/VRF Daikin
                      </h3>
                      <p className={styles.sectionMeta}>
                        <strong>{vrvCatalog.outdoorUnits.length}</strong> unità
                        esterne VRV IV S, mini VRV e VRV 5 S ·{" "}
                        <strong>{vrvCatalog.indoorUnits.length}</strong> unità
                        interne a parete FXAA-A · rapporto di connessione
                        ammesso 50–130% · revisione {vrvCatalog.version}
                      </p>
                    </div>
                  </div>

                  {!vrvCatalog.outdoorUnits.length &&
                  !vrvCatalog.indoorUnits.length ? (
                    <EmptyCatalog area="VRV/VRF" />
                  ) : (
                    <>
                      {vrvCatalog.outdoorUnits.length > 0 && (
                        <article className={styles.block}>
                          <div className={styles.blockMedia}>
                            <Image
                              src={
                                vrvCatalog.outdoorUnits[0].productPhoto
                                  .localPath
                              }
                              alt={
                                vrvCatalog.outdoorUnits[0].productPhoto.caption
                              }
                              width={300}
                              height={150}
                              unoptimized
                              className={styles.seriesImage}
                            />
                          </div>
                          <div className={styles.blockBody}>
                            <h4 className={styles.blockTitle}>Unità esterne</h4>
                            <p className={styles.blockMeta}>
                              Modelli, capacità e rapporto di connessione
                              dichiarati.
                            </p>
                            <TableWrap label="Unità esterne VRV/VRF" wide>
                              <table className="tabella">
                                <caption className={styles.srOnly}>
                                  Unità esterne VRV/VRF: modello, serie,
                                  capacità, rapporto e ingombro
                                </caption>
                                <thead>
                                  <tr>
                                    <th scope="col">Modello</th>
                                    <th scope="col">Serie</th>
                                    <th scope="col">Freddo / caldo</th>
                                    <th scope="col">Rapporto</th>
                                    <th scope="col">Ingombro L × H × P</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {vrvCatalog.outdoorUnits.map((outdoor) => (
                                    <tr key={outdoor.id}>
                                      <td>
                                        <a
                                          href={
                                            outdoor.sourceMetadata.sourceUrl
                                          }
                                          target="_blank"
                                          rel="noreferrer"
                                        >
                                          {outdoor.model}
                                        </a>
                                      </td>
                                      <td>{outdoor.family}</td>
                                      <td>
                                        {outdoor.coolingW} / {outdoor.heatingW}{" "}
                                        W
                                      </td>
                                      <td>
                                        {outdoor.minConnectionRatio}–
                                        {outdoor.maxConnectionRatio}%
                                      </td>
                                      <td>
                                        {outdoor.widthMm} × {outdoor.heightMm} ×{" "}
                                        {outdoor.depthMm} mm
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </TableWrap>
                          </div>
                        </article>
                      )}

                      {vrvCatalog.indoorUnits.length > 0 && (
                        <article className={styles.block}>
                          <div className={styles.blockMedia}>
                            <Image
                              src={
                                vrvCatalog.indoorUnits[0].productPhoto.localPath
                              }
                              alt={
                                vrvCatalog.indoorUnits[0].productPhoto.caption
                              }
                              width={300}
                              height={150}
                              unoptimized
                              className={styles.seriesImage}
                            />
                          </div>
                          <div className={styles.blockBody}>
                            <h4 className={styles.blockTitle}>
                              Unità interne a parete FXAA-A
                            </h4>
                            <p className={styles.blockMeta}>
                              Solo le unità a parete compatibili con la posa
                              prevista dal configuratore.
                            </p>
                            <TableWrap label="Unità interne VRV/VRF FXAA-A">
                              <table className="tabella">
                                <caption className={styles.srOnly}>
                                  Unità interne FXAA-A: modello, capacità e
                                  ingombro
                                </caption>
                                <thead>
                                  <tr>
                                    <th scope="col">Modello</th>
                                    <th scope="col">Freddo / caldo nominale</th>
                                    <th scope="col">Ingombro L × H × P</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {vrvCatalog.indoorUnits.map((indoor) => (
                                    <tr key={indoor.id}>
                                      <td>{indoor.model}</td>
                                      <td>
                                        {indoor.nominalCoolingW} /{" "}
                                        {indoor.nominalHeatingW} W
                                      </td>
                                      <td>
                                        {indoor.widthMm} × {indoor.heightMm} ×{" "}
                                        {indoor.depthMm} mm
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </TableWrap>
                            <p className={styles.note}>
                              Cassette e unità canalizzate VRV non sono ancora
                              selezionabili nel configuratore: il catalogo
                              riporta solo le unità a parete FXAA-A compatibili
                              con la posa a parete.
                            </p>
                          </div>
                        </article>
                      )}
                    </>
                  )}
                </section>

                <section
                  className={styles.section}
                  id="ventilconvettori"
                  aria-labelledby="ventilconvettori-title"
                >
                  <div className={styles.sectionHead}>
                    <div>
                      <h3
                        className={styles.sectionTitle}
                        id="ventilconvettori-title"
                      >
                        Ventilconvettori
                      </h3>
                      <p className={styles.sectionMeta}>
                        Innova, Olimpia Splendid, Aermec ·{" "}
                        <strong>{fanCoilCatalog.products.length}</strong>{" "}
                        modelli documentati · potenze riferite alle condizioni e
                        alla velocità dichiarate dal produttore · revisione{" "}
                        {fanCoilCatalog.version}
                      </p>
                    </div>
                  </div>

                  {!fanCoilCatalog.products.length ? (
                    <EmptyCatalog area="i ventilconvettori" />
                  ) : (
                    [
                      ...new Set(
                        fanCoilCatalog.products.map(
                          (product) =>
                            `${product.manufacturer}|${product.family}`,
                        ),
                      ),
                    ].map((key) => {
                      const products = fanCoilCatalog.products.filter(
                        (product) =>
                          `${product.manufacturer}|${product.family}` === key,
                      );
                      const representative = products[0];
                      return (
                        <article className={styles.series} key={key}>
                          {representative.productPhoto && (
                            <div className={styles.seriesMedia}>
                              <Image
                                src={representative.productPhoto.localPath}
                                alt={representative.productPhoto.caption}
                                width={300}
                                height={170}
                                unoptimized
                                className={styles.seriesImage}
                              />
                            </div>
                          )}
                          <div
                            className={
                              representative.productPhoto
                                ? styles.seriesBody
                                : `${styles.seriesBody} ${styles.seriesBodyWide}`
                            }
                          >
                            <h4 className={styles.seriesTitle}>
                              {representative.manufacturer} ·{" "}
                              {representative.family}
                            </h4>
                            <p className={styles.features}>
                              {representative.features.join(" · ")}
                            </p>
                          </div>
                          <SeriesDetails
                            summary={`${products.length} modelli · potenze e condizioni di prova`}
                          >
                            <TableWrap
                              label={`Potenze e condizioni ${representative.manufacturer} ${representative.family}`}
                              wide
                            >
                              <table className="tabella">
                                <caption className={styles.srOnly}>
                                  Modelli, tubi, ingombri, punto operativo,
                                  potenze e portata d’aria
                                </caption>
                                <thead>
                                  <tr>
                                    <th scope="col">Modello</th>
                                    <th scope="col">Tubi</th>
                                    <th scope="col">Ingombro L × H × P</th>
                                    <th scope="col">Punto operativo</th>
                                    <th scope="col">Freddo / caldo</th>
                                    <th scope="col">Aria</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {products.flatMap((product) =>
                                    product.operatingPoints.map((point) => (
                                      <tr key={`${product.id}-${point.label}`}>
                                        <td>{product.model}</td>
                                        <td>{product.pipes}</td>
                                        <td>
                                          {product.widthMm} × {product.heightMm}{" "}
                                          × {product.depthMm} mm
                                        </td>
                                        <td>{point.label}</td>
                                        <td>
                                          {point.coolingW} / {point.heatingW} W
                                        </td>
                                        <td>
                                          {point.airflowM3h === null
                                            ? "Non pubblicata"
                                            : `${point.airflowM3h} m³/h`}
                                        </td>
                                      </tr>
                                    )),
                                  )}
                                </tbody>
                              </table>
                            </TableWrap>
                            {products.map((product) => (
                              <details
                                className={styles.productDetails}
                                key={product.id}
                              >
                                <summary>
                                  {product.model} · condizioni, rumore e
                                  installazione
                                </summary>
                                <p className={styles.note}>
                                  {product.dimensionNote}
                                </p>
                                {product.operatingPoints.map((point) => (
                                  <p className={styles.note} key={point.label}>
                                    {point.label}: freddo{" "}
                                    {point.coolingConditions}; caldo{" "}
                                    {point.heatingConditions}. Rumore{" "}
                                    {point.noiseDbA === null
                                      ? "non pubblicato"
                                      : `${point.noiseDbA} dB(A)`}
                                    : {point.noiseConditions}
                                  </p>
                                ))}
                                <a
                                  href={product.sourceMetadata.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  Fonte ufficiale ·{" "}
                                  {product.sourceMetadata.documentRevision}
                                </a>
                              </details>
                            ))}
                          </SeriesDetails>
                        </article>
                      );
                    })
                  )}

                  {fanCoilCatalog.controls.length > 0 && (
                    <>
                      <h4 className={styles.subsectionTitle}>
                        Comandi originali Innova M7
                      </h4>
                      <div className={styles.controlList}>
                        {fanCoilCatalog.controls.map((control) => (
                          <article className={styles.control} key={control.id}>
                            {control.productPhoto && (
                              <Image
                                src={control.productPhoto.localPath}
                                alt={control.productPhoto.caption}
                                width={220}
                                height={140}
                                unoptimized
                                className={styles.controlImage}
                              />
                            )}
                            <div>
                              <h5 className={styles.controlTitle}>
                                {control.model} · {control.series}
                              </h5>
                              <p className={styles.features}>
                                {control.features.join(" · ")}
                              </p>
                              <p className={styles.note}>
                                Famiglie documentate:{" "}
                                {control.compatibleFamilies.join(", ")}. Scheda
                                necessaria secondo impianto a 2/4 tubi:{" "}
                                {control.requiredBoards.join(", ")}.
                              </p>
                              <a
                                href={control.sourceMetadata.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Manuale originale · pagina{" "}
                                {control.sourceMetadata.page}
                              </a>
                            </div>
                          </article>
                        ))}
                      </div>
                    </>
                  )}
                </section>
              </>
            )}

            {tab === "riscaldamento" && (
              <>
                <PanelIntro
                  label="Sezioni di Riscaldamento"
                  sections={[
                    { id: "stufe", label: "Stufe" },
                    { id: "pompe-calore", label: "Pompe di calore" },
                    { id: "radiatori", label: "Radiatori" },
                  ]}
                >
                  Stufe, pompe di calore e radiatori. Fotografie, finiture e
                  dati tecnici restano quelli della revisione archiviata.
                </PanelIntro>

                <div className={styles.tool} id="stufe">
                  <StoveCatalog />
                </div>

                <section
                  className={styles.section}
                  id="pompe-calore"
                  aria-labelledby="pompe-calore-title"
                >
                  <div className={styles.sectionHead}>
                    <div>
                      <h3
                        className={styles.sectionTitle}
                        id="pompe-calore-title"
                      >
                        Pompe di calore
                      </h3>
                      <p className={styles.sectionMeta}>
                        <strong>{heatPumpCatalog.products.length}</strong>{" "}
                        modelli idronici e monoblocco ·{" "}
                        {[
                          ...new Set(
                            heatPumpCatalog.products.map(
                              (product) => product.manufacturer,
                            ),
                          ),
                        ].join(", ")}
                        . Capacità e COP/EER alle condizioni dichiarate dal
                        produttore · revisione {heatPumpCatalog.version}
                      </p>
                    </div>
                  </div>

                  {!heatPumpCatalog.products.length ? (
                    <EmptyCatalog area="le pompe di calore" />
                  ) : (
                    [
                      ...new Set(
                        heatPumpCatalog.products.map(
                          (product) =>
                            `${product.manufacturer}|${product.family}`,
                        ),
                      ),
                    ].map((key) => {
                      const products = heatPumpCatalog.products.filter(
                        (product) =>
                          `${product.manufacturer}|${product.family}` === key,
                      );
                      const representative = products[0];
                      return (
                        <article className={styles.series} key={key}>
                          <div className={styles.seriesMedia}>
                            <Image
                              src={representative.productPhoto.localPath}
                              alt={representative.productPhoto.caption}
                              width={300}
                              height={150}
                              unoptimized
                              className={styles.seriesImage}
                            />
                          </div>
                          <div className={styles.seriesBody}>
                            <h4 className={styles.seriesTitle}>
                              {representative.manufacturer} ·{" "}
                              {representative.family}
                            </h4>
                            <p className={styles.features}>
                              {representative.features.join(" · ")}
                            </p>
                          </div>
                          <SeriesDetails
                            summary={`${products.length} modelli · capacità, COP/EER e ingombro`}
                          >
                            <TableWrap
                              label={`Capacità e COP/EER ${representative.manufacturer} ${representative.family}`}
                              wide
                            >
                              <table className="tabella">
                                <caption className={styles.srOnly}>
                                  Modelli, condizione, capacità, COP/EER e
                                  ingombro
                                </caption>
                                <thead>
                                  <tr>
                                    <th scope="col">Modello</th>
                                    <th scope="col">Condizione</th>
                                    <th scope="col">Freddo / caldo</th>
                                    <th scope="col">COP / EER</th>
                                    <th scope="col">Ingombro L × H × P</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {products.flatMap((product) =>
                                    product.operatingPoints.map((point) => (
                                      <tr key={`${product.id}-${point.label}`}>
                                        <td>{product.model}</td>
                                        <td>{point.label}</td>
                                        <td>
                                          {point.coolingW} / {point.heatingW} W
                                        </td>
                                        <td>
                                          {point.cop ?? "n.d."} /{" "}
                                          {point.eer ?? "n.d."}
                                        </td>
                                        <td>
                                          {product.widthMm} × {product.heightMm}{" "}
                                          × {product.depthMm} mm
                                        </td>
                                      </tr>
                                    )),
                                  )}
                                </tbody>
                              </table>
                            </TableWrap>
                            <p className={styles.note}>
                              <a
                                href={representative.sourceMetadata.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Fonte ufficiale · pagina{" "}
                                {representative.sourceMetadata.page}
                              </a>
                            </p>
                          </SeriesDetails>
                        </article>
                      );
                    })
                  )}
                </section>

                <section
                  className={styles.section}
                  id="radiatori"
                  aria-labelledby="radiatori-title"
                >
                  <div className={styles.sectionHead}>
                    <div>
                      <h3 className={styles.sectionTitle} id="radiatori-title">
                        Radiatori
                      </h3>
                      <p className={styles.sectionMeta}>
                        <strong>{radiatorCatalogs.length}</strong> cataloghi ·{" "}
                        {radiatorCatalogs.reduce(
                          (total, catalog) => total + catalog.products.length,
                          0,
                        )}{" "}
                        varianti · geometria quotata, schematica e prezzi non
                        acquisiti restano distinti.
                      </p>
                    </div>
                  </div>

                  {!radiatorCatalogs.length ? (
                    <EmptyCatalog area="i radiatori" />
                  ) : (
                    radiatorCatalogs.map((catalog) => (
                      <div
                        className={styles.brandGroup}
                        key={`${catalog.manufacturer}-${catalog.version}`}
                      >
                        <div className={styles.brandHead}>
                          <div>
                            <h4 className={styles.brandName}>
                              {catalog.manufacturer}
                            </h4>
                            <p className={styles.brandMeta}>
                              Versione {catalog.version} ·{" "}
                              {catalog.products.length} varianti
                            </p>
                          </div>
                          <span className="etichetta">
                            Formato valido · verifica tecnica distinta
                          </span>
                        </div>
                        <TableWrap
                          label={`Famiglie e fonti ${catalog.manufacturer}`}
                        >
                          <table className="tabella">
                            <caption className={styles.srOnly}>
                              Famiglie, varianti, fonte, revisione e data di
                              acquisizione del catalogo {catalog.manufacturer}
                            </caption>
                            <colgroup>
                              <col className={styles.colFamily} />
                              <col className={styles.colVariants} />
                              <col className={styles.colSource} />
                              <col className={styles.colAcquired} />
                            </colgroup>
                            <thead>
                              <tr>
                                <th scope="col">Famiglia</th>
                                <th scope="col">Varianti</th>
                                <th scope="col">Fonte e revisione</th>
                                <th scope="col">Acquisita</th>
                              </tr>
                            </thead>
                            <tbody>
                              {[
                                ...new Set(
                                  catalog.products.map(
                                    (product) => product.family,
                                  ),
                                ),
                              ].map((family) => {
                                const products = catalog.products.filter(
                                  (product) => product.family === family,
                                );
                                const source = products[0].sourceMetadata;
                                return (
                                  <tr key={family}>
                                    <td>{family}</td>
                                    <td>
                                      {products.length}
                                      <br />
                                      <small>
                                        Geometria:{" "}
                                        {
                                          products.filter(
                                            (product) =>
                                              product.geometryAccuracy ===
                                              "published",
                                          ).length
                                        }{" "}
                                        quotate ·{" "}
                                        {
                                          products.filter(
                                            (product) =>
                                              product.geometryAccuracy ===
                                              "schematic",
                                          ).length
                                        }{" "}
                                        schematiche ·{" "}
                                        {
                                          products.filter(
                                            (product) =>
                                              !product.geometryAccuracy,
                                          ).length
                                        }{" "}
                                        non classificate. Prezzi non acquisiti.
                                      </small>
                                    </td>
                                    <td>
                                      <a
                                        className="fonte-catalogo"
                                        href={source.sourceUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        PDF produttore
                                      </a>
                                      <small className="nota">
                                        {source.documentRevision}
                                        <br />
                                        SHA256 {source.sha256.slice(0, 12)}…
                                      </small>
                                    </td>
                                    <td>
                                      {source.retrievedAt
                                        ? new Date(
                                            source.retrievedAt,
                                          ).toLocaleDateString("it-IT")
                                        : "Non registrata"}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </TableWrap>
                        <p className={styles.note}>
                          Codici delle configurazioni complete non disponibili
                          nello snapshot: nessun codice commerciale inventato.
                          Global: limiti di esercizio acquisiti dalle istruzioni
                          originali. Cordivari: ingombro con tappi, valvole
                          escluse.
                        </p>
                      </div>
                    ))
                  )}
                </section>
              </>
            )}

            {tab === "aria" && (
              <>
                <PanelIntro
                  label="Sezioni di Diffusione aria"
                  sections={[
                    { id: "ecoclima", label: "Bocchette Ecoclima" },
                    { id: "calcolatore", label: "Verifica portate" },
                  ]}
                >
                  Bocchette Ecoclima: famiglie, varianti e verifica delle
                  portate su dati originali. Prezzi e configurazioni restano
                  separati dalle prestazioni.
                </PanelIntro>

                <section
                  className={styles.section}
                  id="ecoclima"
                  aria-labelledby="ecoclima-title"
                >
                  <div className={styles.sectionHead}>
                    <div>
                      <h3 className={styles.sectionTitle} id="ecoclima-title">
                        Bocchette Ecoclima
                      </h3>
                      <p className={styles.sectionMeta}>
                        <strong>{airTerminalCatalog.families.length}</strong>{" "}
                        famiglie ·{" "}
                        <strong>
                          {airTerminalCatalog.families.reduce(
                            (total, family) => total + family.variants.length,
                            0,
                          )}
                        </strong>{" "}
                        varianti · punti discordanti conservati e non
                        selezionabili automaticamente · revisione{" "}
                        {airTerminalCatalog.version}
                      </p>
                    </div>
                  </div>

                  {!airTerminalCatalog.families.length ? (
                    <EmptyCatalog area="la diffusione aria" />
                  ) : (
                    <>
                      <details className={styles.dataState}>
                        <summary>
                          <CaretDown size={14} aria-hidden="true" />
                          Stato dei dati per famiglia ·{" "}
                          {airTerminalCatalog.families.length} famiglie
                        </summary>
                        <p className={styles.note}>
                          Prestazioni: conteggi di punti. Geometria: conteggi di
                          varianti, compresi i fallback quotati e le lunghezze
                          commerciali. Prezzi e configurazioni restano separati;
                          nessun dato in revisione viene promosso.
                        </p>
                        {airTerminalCatalog.families.map((family) => {
                          const coverage = airTerminalCoverage(family);
                          const source = family.sourceMetadata;
                          return (
                            <details
                              className={styles.familyDetails}
                              key={family.familyCode}
                            >
                              <summary>
                                {family.familyCode} · {coverage.variants}{" "}
                                varianti ·{" "}
                                {family.selectionStatus ??
                                  "stato non classificato"}
                              </summary>
                              <p className={styles.note}>
                                Prestazioni: {coverage.validPoints} punti
                                utilizzabili, {coverage.reviewPoints} in
                                revisione; {coverage.acousticMissing} senza dato
                                acustico.
                              </p>
                              <p className={styles.note}>
                                Geometria: faccia risolta per {coverage.faces}/
                                {coverage.variants} varianti; profondità per{" "}
                                {coverage.depths}/{coverage.variants}. Le misure
                                mancanti richiedono una dichiarazione esplicita.
                              </p>
                              <p className={styles.note}>
                                Prezzi: listino separato; una riga di famiglia
                                non prova la quotazione di ogni configurazione.
                              </p>
                              <a
                                href={source.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Fonte · revisione{" "}
                                {source.documentRevision ?? "non indicata"} ·
                                pagina {source.page ?? "non indicata"}
                              </a>
                              <p className={styles.sourceHash}>
                                SHA-256 {source.sha256}
                              </p>
                            </details>
                          );
                        })}
                      </details>
                    </>
                  )}

                  <div className={styles.subtleBlock}>
                    <CommercialCatalog />
                  </div>
                </section>

                <section className={styles.section} id="calcolatore">
                  <AirTerminalCalculator />
                </section>
              </>
            )}

            {tab === "strumenti" && (
              <>
                <PanelIntro
                  label="Sezioni di Modelli 3D e Easyfatt"
                  sections={[
                    { id: "modelli-3d", label: "Modelli 3D" },
                    { id: "easyfatt", label: "Codici Easyfatt" },
                  ]}
                >
                  Anteprima dei modelli 3D locali e associazione dei codici
                  gestionali Easyfatt. Le associazioni sono condivise tra
                  utenti.
                </PanelIntro>

                <div className={styles.tool} id="modelli-3d">
                  <Models3DPanel />
                </div>

                <div className={styles.tool} id="easyfatt">
                  <EasyfattCatalogEditor />
                </div>
              </>
            )}
          </div>
          {catalogTabs
            .filter(({ id }) => id !== tab)
            .map(({ id }) => (
              <div
                key={id}
                role="tabpanel"
                id={`pannello-catalogo-${id}`}
                aria-labelledby={`tab-catalogo-${id}`}
                hidden
              />
            ))}
        </div>
      </div>
    </main>
  );
}
