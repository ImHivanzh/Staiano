"use client";
import { useEffect, useState, type Ref } from "react";
import Image from "next/image";
import type { Project, Room } from "@/schemas/project";
import {
  fanCoilCatalog,
  fanCoilMaximumPoint,
  fanCoilProductAtVersion,
  compatibleFanCoilControls,
  controllerBoardFor,
  fanCoilCategory,
  fanCoilCategoryLabels,
  fanCoilDefaultPanelType,
  fanCoilCoverAccessory,
  fanCoilPanelOptions,
  fanCoilInstallationAccessories,
  fanCoilPanelDimensions,
  fanCoilPanelTypeLabel,
  fanCoilRecessDepthMm,
  isConcealedFanCoil,
  isDuctedFanCoil,
  isRecessedFanCoil,
  placeableFanCoilMountings,
  type FanCoilCoverType,
  type FanCoilPanelType,
} from "@/domain/catalogs/fan-coils";
import { applyFanCoil, removeFanCoil } from "@/domain/fan-coils/apply";
import {
  ensureFanCoilAirSystem,
  fanCoilAirPoint,
  fanCoilAirSystem,
} from "@/domain/fan-coils/air";
import {
  installedFanCoilCapacity,
  sizeFanCoils,
} from "@/domain/fan-coils/size";
import { initialFanCoilPose } from "@/domain/fan-coils/placement";
import { availableWallDepthM } from "@/domain/fan-coils/placement";
import { roomWallSpan } from "@/domain/geometry/placement";
import { connectedRoomIds } from "@/domain/ducted/plan-connections";
import { useProjectStore } from "@/stores/project-store";
import { formatNumber } from "@/utils/format";
import { AirflowBalanceLines } from "./AirflowBalanceLines";
import { BrandLogo } from "./BrandLogo";
import { FanCoilControlChoice } from "./FanCoilControlChoice";
import styles from "./SystemConfiguration.module.css";
import choiceStyles from "./RadiatorPanel.module.css";

/**
 * Famiglie mostrate di serie nel selettore: con Aermec a 2 tubi sono i gruppi
 * senza mobile (P/PO e i cloni PR/POR/PPC); le altre si aprono con il toggle.
 * Per gli altri marchi o circuiti nessuna restrizione.
 */
export function standardFanCoilFamilies(
  manufacturer: string,
  pipes: string,
  families: string[],
): string[] {
  return manufacturer === "Aermec" && pipes === "2"
    ? ["FCZ P", "FCZ PO", "FCZ PR", "FCZ POR", "FCZ PPC"]
    : families;
}

export function FanCoilPanel({
  project,
  room,
  installationId,
  onPlace,
  saveButtonRef,
  existingDeviceId,
}: {
  project: Project;
  room: Room;
  installationId?: string;
  onPlace?: (change: (project: Project) => Project) => void;
  saveButtonRef?: Ref<HTMLButtonElement>;
  existingDeviceId?: string;
  existingDraftId?: string;
}) {
  const commit = useProjectStore((state) => state.commit),
    select = useProjectStore((state) => state.select);
  const existingDevice = project.fanCoils?.find(
    (item) => item.id === existingDeviceId,
  );
  const existingProduct = existingDevice
    ? fanCoilProductAtVersion(
        existingDevice.productId,
        existingDevice.catalogVersion,
      )
    : undefined;
  const [manufacturer, setManufacturer] = useState(
    existingProduct?.manufacturer ?? "Innova",
  );
  const [pipes, setPipes] = useState<"2" | "4" | "">(
    existingProduct?.pipes ?? "2",
  );
  // 2 tubi è la scelta di serie: gli altri circuiti si aprono su richiesta.
  const [morePipes, setMorePipes] = useState(false);
  // Aermec: con 2 tubi le famiglie di serie sono i gruppi senza mobile; le altre si aprono.
  const [moreFamilies, setMoreFamilies] = useState(false);
  const [family, setFamily] = useState(existingProduct?.family ?? "");
  const [productId, setProductId] = useState(existingDevice?.productId ?? "");
  // Macchina posata come provvisoria: resta NON VALIDA finché l'operatore non
  // sceglie la taglia. Nessun salvataggio silenzioso della più piccola.
  const [sizeConfirmed, setSizeConfirmed] = useState(
    !existingDevice?.sizePending,
  );
  const [mounting, setMounting] = useState<"wall" | "ceiling">(
    existingDevice?.mounting ?? "wall",
  );
  // I canalizzati nascono a soffitto: è la posa normale nel vuoto del
  // controsoffitto. Un ventilconvettore già posato conserva la sua scelta.
  useEffect(() => {
    if (!existingDevice && isDuctedFanCoil({ family })) setMounting("ceiling");
  }, [existingDevice, family]);
  const [controllerId, setControllerId] = useState(
    existingDevice?.controllerId ?? "",
  );
  const [panelType, setPanelType] = useState<FanCoilPanelType | null>(
    existingDevice?.panelType ??
      (existingProduct
        ? fanCoilDefaultPanelType(
            existingProduct,
            existingDevice?.mounting ?? "wall",
          )
        : null),
  );
  const [coverType, setCoverType] = useState<FanCoilCoverType | null>(
    existingDevice?.coverType ?? null,
  );
  const brandProducts = fanCoilCatalog.products.filter(
    // Filoterra si incassa solo a pavimento: fuori dal configuratore finché il
    // progetto non rappresenta quella posa.
    (p) =>
      p.manufacturer === manufacturer &&
      placeableFanCoilMountings(p).length > 0,
  );
  const availablePipes = [...new Set(brandProducts.map((p) => p.pipes))];
  const pipeProducts = brandProducts.filter((p) => !pipes || p.pipes === pipes);
  const families = [...new Set(pipeProducts.map((p) => p.family))];
  const standardFamilies = standardFanCoilFamilies(manufacturer, pipes, families);
  const visibleFamilies = families.filter(
    (name) => standardFamilies.includes(name) || moreFamilies,
  );
  const familyProducts = brandProducts.filter(
    (p) => p.family === family && p.pipes === pipes,
  );
  // Come la macchina canalizzata: la taglia si sceglie solo dopo aver collegato
  // le bocchette, sul carico degli ambienti che servono.
  const servedRoomIds = existingDevice
    ? connectedRoomIds(project, existingDevice.id)
    : [];
  const servedLoadW = project.rooms
    .filter((r) => servedRoomIds.includes(r.id))
    .reduce((total, r) => total + r.designLoadW, 0);
  const sizeLocked = isDuctedFanCoil({ family }) && !servedRoomIds.length;
  // Dopo il collegamento la taglia provvisoria non vale più: serve una scelta.
  const pendingChoice =
    !!existingDevice?.sizePending && !sizeLocked && !sizeConfirmed;
  const product = sizeLocked
    ? // Modello provvisorio (il più piccolo) solo per posare l'ingombro.
      familyProducts
        .filter((p) => p.mountings.includes(mounting))
        .sort(
          (a, b) =>
            fanCoilMaximumPoint(a).point.heatingW -
            fanCoilMaximumPoint(b).point.heatingW,
        )[0]
    : familyProducts.find((p) => p.id === productId);
  const point = product ? fanCoilMaximumPoint(product).point : undefined;
  const panelOptions = product ? fanCoilPanelOptions(product, mounting) : [];
  const selectedPanelType = panelOptions.includes(panelType as FanCoilPanelType)
    ? panelType
    : product
      ? fanCoilDefaultPanelType(product, mounting)
      : null;
  const controls = product ? compatibleFanCoilControls(product) : [];
  const controller = controls.find((c) => c.id === controllerId);
  const installed = (project.fanCoils ?? []).filter(
    (u) => u.roomId === room.id,
  );
  const totals = installedFanCoilCapacity(project, room.id);
  // Portata del modello scelto: il salvataggio riallinea il sistema aeraulico a questo.
  const airPoint = product ? fanCoilAirPoint(product) : undefined;
  const airSystem = existingDevice
    ? fanCoilAirSystem(project, existingDevice.id)
    : undefined;
  const airVents = project.airTerminals.filter(
    (terminal) => terminal.systemId === airSystem?.id,
  );
  const remainingHeatingW = Math.max(0, room.designLoadW - totals.heatingW);
  // Quanti apparecchi si dividono il carico della stanza, questo compreso: due
  // ventilconvettori posati nella stessa stanza prendono una taglia a testa,
  // anche quando l'altro non è ancora configurato.
  const unitsInRoom = (project.fanCoils ?? []).filter(
    (unit) => unit.roomId === room.id,
  ).length;
  const shareUnits = Math.max(
    1,
    existingDevice ? unitsInRoom : unitsInRoom + 1,
  );
  const sizingProject = existingDevice
    ? {
        ...project,
        fanCoils: project.fanCoils?.filter(
          (item) => item.id !== existingDevice.id,
        ),
      }
    : project;
  const suggest = (nextFamily: string, nextMounting: "wall" | "ceiling") =>
    sizeFanCoils(sizingProject, room, {
      manufacturer,
      family: nextFamily,
      mounting: nextMounting,
      shareUnits,
      requiredHeatingW:
        isDuctedFanCoil({ family: nextFamily }) && servedRoomIds.length
          ? servedLoadW
          : undefined,
    }).find((item) => item.product.pipes === pipes);
  const suggestion =
    family && !sizeLocked ? suggest(family, mounting) : undefined;
  const mountings = [
    ...new Set(
      familyProducts.flatMap((item) => placeableFanCoilMountings(item)),
    ),
  ];
  const pose = product
    ? initialFanCoilPose(
        sizingProject,
        room,
        product,
        mounting,
        selectedPanelType,
      )
    : null;
  // Perché la posa non regge: il Salva del dialogo mostrerebbe altrimenti una
  // frase generica. Numeri veri dell'ambiente, così la scelta successiva è ovvia.
  const roomWalls = project.walls.filter((wall) =>
    room.wallIds.includes(wall.id),
  );
  const wallDepthMm = Math.round(
    Math.max(
      0,
      ...roomWalls.map((wall) => availableWallDepthM(wall, room.id) * 1000),
    ),
  );
  const longestWallMm = Math.round(
    Math.max(
      0,
      ...roomWalls.map(
        (wall) => (roomWallSpan(room, wall)?.lengthM ?? 0) * 1000,
      ),
    ),
  );
  const neededDepthMm = product
    ? fanCoilRecessDepthMm(product, selectedPanelType)
    : 0;
  const neededWidthMm = product
    ? Math.round(
        (fanCoilPanelDimensions(product, selectedPanelType)?.widthMm ??
          product.widthMm) + 80,
      )
    : 0;
  const poseIssue =
    !product || pose
      ? ""
      : isRecessedFanCoil(product)
        ? mounting === "ceiling"
          ? "Questo modello è ad incasso: a soffitto serve un controsoffitto o un vuoto tecnico abbastanza profondo, non si appende a vista. Aggiungi il controsoffitto o scegli un modello a vista."
          : `${product.family} ${product.model} è ad incasso: vuole ${neededDepthMm} mm fra muro e controparete. La parete più spessa qui è ${wallDepthMm} mm. Ispessisci la parete, aggiungi una controparete, oppure scegli un modello a vista della stessa marca.`
        : mounting === "ceiling"
          ? "Nessuno spazio libero a soffitto per questo ingombro: controlla la quota del controsoffitto e il vuoto tecnico, oppure cambia montaggio."
          : `Serve una parete libera lunga almeno ${neededWidthMm} mm: qui la più lunga è ${longestWallMm} mm. Scegli un’altra parete o un modello più piccolo.`;
  function chooseManufacturer(next: string) {
    // La marca apre su 2 tubi: è la taglia di serie del ventilconvettore.
    const nextPipes = [
      ...new Set(
        fanCoilCatalog.products
          .filter(
            (p) =>
              p.manufacturer === next && placeableFanCoilMountings(p).length,
          )
          .map((p) => p.pipes),
      ),
    ];
    setManufacturer(next);
    setPipes(nextPipes.includes("2") ? "2" : (nextPipes[0] ?? ""));
    setMorePipes(false);
    setMoreFamilies(false);
    setFamily("");
    setProductId("");
    setSizeConfirmed(false);
    setControllerId("");
    setPanelType(null);
    setCoverType(null);
  }
  function choosePipes(next: "2" | "4") {
    setPipes(next);
    setMoreFamilies(false);
    setFamily("");
    setProductId("");
    setSizeConfirmed(false);
    setControllerId("");
    setPanelType(null);
    setCoverType(null);
  }
  function chooseFamily(next: string) {
    const nextProducts = fanCoilCatalog.products.filter(
      (p) =>
        p.manufacturer === manufacturer &&
        p.family === next &&
        p.pipes === pipes,
    );
    const nextMountings = [
      ...new Set(
        nextProducts.flatMap((item) => placeableFanCoilMountings(item)),
      ),
    ];
    const nextMounting = nextMountings.includes(mounting)
      ? mounting
      : (nextMountings[0] ?? mounting);
    const recommended = next ? suggest(next, nextMounting) : undefined;
    setFamily(next);
    setMounting(nextMounting);
    setControllerId("");
    setProductId(recommended?.product.id ?? "");
    // Una macchina provvisoria resta NON VALIDA finché non si tocca una taglia:
    // riselezionare la famiglia non è una scelta esplicita.
    setSizeConfirmed(!existingDevice?.sizePending && !!recommended);
    setPanelType(
      recommended
        ? fanCoilDefaultPanelType(recommended.product, nextMounting)
        : null,
    );
    setCoverType(null);
  }
  function chooseMounting(next: "wall" | "ceiling") {
    const recommended = family ? suggest(family, next) : undefined;
    const kept = familyProducts.find(
      (item) => item.id === productId && item.mountings.includes(next),
    );
    setMounting(next);
    setControllerId("");
    setProductId(kept?.id ?? recommended?.product.id ?? "");
    const nextProduct = kept ?? recommended?.product;
    setPanelType(
      nextProduct ? fanCoilDefaultPanelType(nextProduct, next) : null,
    );
    if (nextProduct?.family !== "FCZ P") setCoverType(null);
  }
  function chooseTaglia(next: string) {
    const nextProduct = familyProducts.find((item) => item.id === next);
    if (nextProduct && !nextProduct.mountings.includes(mounting))
      setMounting(placeableFanCoilMountings(nextProduct)[0]);
    setProductId(next);
    setControllerId("");
    setSizeConfirmed(true);
    setPanelType(
      nextProduct
        ? fanCoilDefaultPanelType(
            nextProduct,
            nextProduct.mountings.includes(mounting)
              ? mounting
              : placeableFanCoilMountings(nextProduct)[0],
          )
        : null,
    );
    if (nextProduct?.family !== "FCZ P") setCoverType(null);
  }
  function useSuggestion() {
    if (!suggestion) return;
    setPipes(suggestion.product.pipes);
    setFamily(suggestion.product.family);
    setProductId(suggestion.product.id);
    setControllerId("");
    setSizeConfirmed(true);
    setPanelType(fanCoilDefaultPanelType(suggestion.product, mounting));
    setCoverType(null);
  }
  return (
    <section
      className={styles.panel}
      aria-label="Configurazione ventilconvettori"
    >
      <header className={styles.heading}>
        <h3>Ventilconvettori</h3>
        <p className="nota">
          Il sistema consiglia la taglia che copre la quota dell’apparecchio,
          contando gli altri ventilconvettori dell’ambiente e la potenza già
          installata. Puoi aggiungere più apparecchi.
        </p>
      </header>
      {existingDevice && (
        <div className="formula" aria-label="Distribuzione aeraulica">
          <strong>Distribuzione aeraulica</strong>
          {!airPoint?.airflowM3h ? (
            <p className="nota">
              La massima velocità non dichiara la portata d’aria: non è
              possibile dimensionare canali e bocchette per questo modello.
            </p>
          ) : airSystem ? (
            <>
              <p className="nota">
                {airVents.length}{" "}
                {airVents.length === 1
                  ? "bocchetta collegata"
                  : "bocchette collegate"}{" "}
                · portata {formatNumber(airPoint.airflowM3h)} m³/h. Usa Collega
                in pianta per associare bocchette di mandata e di ripresa;
                plenum, canali e attacco di mandata sono nella scheda
                dell’apparecchio (Proprietà).
              </p>
              <AirflowBalanceLines project={project} systemId={airSystem.id} />
            </>
          ) : (
            <>
              <p className="nota">
                La FCZ è canalizzabile: alimenta plenum, canali e bocchette di
                mandata e di ripresa con la portata della massima velocità.
              </p>
              <button
                type="button"
                className="bottone piccolo"
                onClick={() =>
                  commit(
                    (p) => ensureFanCoilAirSystem(p, existingDevice.id).project,
                  )
                }
              >
                Aggiungi distribuzione aeraulica
              </button>
            </>
          )}
        </div>
      )}
      <dl className={styles.facts}>
        <div>
          <dt>
            {isDuctedFanCoil({ family }) && servedRoomIds.length
              ? `Fabbisogno ambienti serviti (${servedRoomIds.length})`
              : "Fabbisogno ambiente"}
          </dt>
          <dd>
            {formatNumber(
              (isDuctedFanCoil({ family }) && servedRoomIds.length
                ? servedLoadW
                : room.designLoadW) / 1000,
            )}{" "}
            kW
          </dd>
        </div>
        <div>
          <dt>Installato · freddo</dt>
          <dd>{formatNumber(totals.coolingW / 1000)} kW</dd>
        </div>
        <div>
          <dt>Installato · caldo</dt>
          <dd>{formatNumber(totals.heatingW / 1000)} kW</dd>
        </div>
        <div>
          <dt>Apparecchi</dt>
          <dd>{installed.length}</dd>
        </div>
      </dl>
      {installed.length > 0 && remainingHeatingW > 0 && (
        <p className={styles.remaining} role="status">
          <strong>Potenza ancora da coprire:</strong>{" "}
          {formatNumber(remainingHeatingW / 1000)} kW in riscaldamento. Aggiungi
          un apparecchio o scegli un modello più potente.
        </p>
      )}
      {totals.unknownCount > 0 && (
        <p role="status" className="nota">
          {totals.unknownCount} apparecchi con dati originali non disponibili:
          capacità esclusa dal totale.
        </p>
      )}
      <div className={styles.layout}>
        <div className={styles.controls}>
          <h4>Seleziona ventilconvettore</h4>
          <p className="nota">
            Scegli marca, numero di tubi e modello. La taglia consigliata copre
            la quota dell’apparecchio; puoi selezionarne un’altra.
          </p>
          <fieldset>
            <legend>Marca</legend>
            <div className={choiceStyles.choices}>
              {[
                ...new Set(fanCoilCatalog.products.map((p) => p.manufacturer)),
              ].map((brand) => (
                <button
                  type="button"
                  className={choiceStyles.choice}
                  key={brand}
                  aria-pressed={manufacturer === brand}
                  onClick={() => chooseManufacturer(brand)}
                >
                  <BrandLogo brand={brand} />
                  <small aria-hidden="true">
                    {
                      new Set(
                        fanCoilCatalog.products
                          .filter((p) => p.manufacturer === brand)
                          .map((p) => p.family),
                      ).size
                    }{" "}
                    modelli
                  </small>
                </button>
              ))}
            </div>
          </fieldset>
          {availablePipes.length > 1 && (
            <fieldset>
              <legend>Numero di tubi</legend>
              <div className={choiceStyles.choices}>
                {availablePipes
                  .filter(
                    (count) => count === "2" || morePipes || pipes === count,
                  )
                  .map((count) => (
                    <button
                      type="button"
                      className={choiceStyles.choice}
                      key={count}
                      aria-pressed={pipes === count}
                      onClick={() => choosePipes(count as "2" | "4")}
                    >
                      <strong>{count} tubi</strong>
                      <small aria-hidden="true">
                        {brandProducts.filter((p) => p.pipes === count).length}{" "}
                        taglie
                      </small>
                    </button>
                  ))}
              </div>
              {!morePipes && availablePipes.some((count) => count !== "2") && (
                <button
                  type="button"
                  className="bottone tenue"
                  onClick={() => setMorePipes(true)}
                >
                  Mostra anche{" "}
                  {availablePipes.filter((count) => count !== "2").join(" e ")}{" "}
                  tubi
                </button>
              )}
            </fieldset>
          )}
          {pipes && (
            <fieldset>
              <legend>Modello</legend>
              <div className={choiceStyles.choices}>
                {visibleFamilies.map((name) => {
                  const sample = pipeProducts.find((p) => p.family === name)!;
                  return (
                    <button
                      type="button"
                      className={choiceStyles.choice}
                      key={name}
                      aria-pressed={family === name}
                      onClick={() => chooseFamily(name)}
                    >
                      {sample.productPhoto && (
                        <Image
                          unoptimized
                          src={sample.productPhoto.localPath}
                          alt=""
                          width={160}
                          height={90}
                        />
                      )}
                      <strong>{name}</strong>
                      <small>
                        {fanCoilCategoryLabels[fanCoilCategory(sample)]}
                      </small>
                    </button>
                  );
                })}
              </div>
              {visibleFamilies.length < families.length && (
                <button
                  type="button"
                  className="bottone tenue"
                  onClick={() => setMoreFamilies(true)}
                >
                  Mostra anche{" "}
                  {families
                    .filter((name) => !visibleFamilies.includes(name))
                    .join(", ")}
                </button>
              )}
            </fieldset>
          )}
          {family && sizeLocked && (
            <p
              role="status"
              className="nota"
              data-testid="fan-coil-size-pending"
            >
              <strong>Taglia dopo il collegamento.</strong> Come la macchina
              canalizzata, il ventilconvettore canalizzato non soffia
              nell’ambiente: salva per posizionarlo, collega le bocchette di
              mandata e di ripresa con Collega in pianta, poi riapri Configura
              per scegliere la taglia sul carico degli ambienti serviti.
            </p>
          )}
          {pendingChoice && (
            <p
              role="status"
              className="avviso attenzione"
              data-testid="fan-coil-size-invalid"
            >
              <strong>Stato NON VALIDO.</strong> La taglia con cui è posata
              ({product?.model ?? existingDevice?.productId}) era provvisoria
              solo per disegnare l’ingombro. Scegli una taglia qui sotto: senza
              scelta la macchina non si salva.
            </p>
          )}
          {family && !sizeLocked && (
            <fieldset>
              <legend>Taglia</legend>
              <div className={choiceStyles.choices}>
                {familyProducts.map((item) => {
                  const maximum = fanCoilMaximumPoint(item).point;
                  const airflow = fanCoilAirPoint(item).airflowM3h;
                  const recommended = suggestion?.product.id === item.id;
                  return (
                    <button
                      type="button"
                      className={choiceStyles.choice}
                      key={item.id}
                      data-product-id={item.id}
                      aria-pressed={!pendingChoice && product?.id === item.id}
                      onClick={() => chooseTaglia(item.id)}
                    >
                      <strong>{item.model}</strong>
                      <small>
                        {formatNumber(maximum.coolingW / 1000)} kW freddo ·{" "}
                        {formatNumber(maximum.heatingW / 1000)} kW caldo
                        {airflow ? ` · ${formatNumber(airflow)} m³/h` : ""}
                      </small>
                      {recommended && <small>Taglia consigliata</small>}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}
          {product?.family.startsWith("Bi2 Naked") &&
            selectedPanelType?.startsWith("grilles") && (
              <p className="nota">
                Il pannello di copertura va realizzato in cantiere.
              </p>
            )}
          {family && (
            <label className="campo">
              <span>Montaggio</span>
              <select
                value={mounting}
                onChange={(e) =>
                  chooseMounting(e.target.value as "wall" | "ceiling")
                }
              >
                {mountings.map((m) => (
                  <option key={m} value={m}>
                    {m === "wall" ? "Parete" : "Soffitto"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {product && panelOptions.length > 0 && (
            <label className="campo">
              <span>
                {product.family.startsWith("AirLeaf")
                  ? "Finitura incasso"
                  : "Configurazione incasso"}
              </span>
              <select
                value={selectedPanelType ?? ""}
                onChange={(e) =>
                  setPanelType(e.target.value as FanCoilPanelType)
                }
              >
                {panelOptions.map((option) => (
                  <option key={option} value={option}>
                    {fanCoilPanelTypeLabel(option)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {product &&
            (() => {
              const accessories = fanCoilInstallationAccessories(
                product,
                mounting,
                selectedPanelType,
                coverType,
              );
              return accessories.length ? (
                <details className="azione-inspector" open>
                  <summary>Accessori di installazione</summary>
                  <ul className="accessori-installazione">
                    {accessories.map((item) => (
                      <li key={item.code || item.description}>
                        <span className="accessorio-testo">
                          <span>{item.description}</span>
                          {item.sizes && <small>{item.sizes}</small>}
                        </span>
                        {item.code && <code>{item.code}</code>}
                        <small className="accessorio-prezzo">
                          {item.priceEuro ? `${item.priceEuro} €` : "—"}
                        </small>
                      </li>
                    ))}
                  </ul>
                  <p className="nota">
                    Da ordinare separatamente; prezzi di listino al netto di
                    IVA, RAEE e trasporto. Il canale telescopico di mandata si
                    aggiunge dalla scheda dell’apparecchio.
                  </p>
                </details>
              ) : null;
            })()}
          {product?.family === "FCZ P" && (
            <label className="campo">
              <span>Mobile di copertura Aermec</span>
              <select
                value={coverType ?? ""}
                onChange={(event) =>
                  setCoverType(
                    event.target.value
                      ? (event.target.value as FanCoilCoverType)
                      : null,
                  )
                }
              >
                <option value="">Senza mobile</option>
                <option value="fixed">
                  {fanCoilCoverAccessory(product, "fixed")?.code} · alette fisse
                </option>
                <option value="adjustable">
                  {fanCoilCoverAccessory(product, "adjustable")?.code} · alette
                  orientabili
                </option>
              </select>
              <small>
                L’ingombro del mobile non è quotato nella fonte acquisita: la
                scelta compare in distinta, ma non modifica la mesh né le
                collisioni.
              </small>
            </label>
          )}
          {product && isRecessedFanCoil(product) && (
            <p className="nota" data-testid="fan-coil-recess-panel-note">
              Modello ad incasso: il corpo non va a vista. A parete serve una
              muratura o controparete di almeno{" "}
              {fanCoilRecessDepthMm(product, selectedPanelType)} mm (faccia
              anteriore a filo); a soffitto serve un controsoffitto o un vuoto
              tecnico.
            </p>
          )}
          {product &&
            isConcealedFanCoil(product) &&
            !isRecessedFanCoil(product) && (
              <p className="nota" data-testid="fan-coil-ducted-note">
                Modello canalizzabile senza mobile: corpo nel vuoto tecnico e
                distribuzione a canali o bocchette. Non ha pannello frontale a
                filo muro; a soffitto serve un controsoffitto o un vuoto
                tecnico.
              </p>
            )}
          {product && point && mounting === "ceiling" && (
            <p className="nota">
              {isConcealedFanCoil(product)
                ? "Modello senza mobile: usa il controsoffitto o il vuoto tecnico disponibile; non viene appeso a vista. Verifica pannelli e accessori del modello."
                : "Posa a vista: il corpo resta sotto il soffitto; la quota indica la faccia inferiore."}
              {product.ceilingInstallation && (
                <>
                  {" "}
                  {product.ceilingInstallation.note}{" "}
                  <a
                    href={product.ceilingInstallation.sourceMetadata.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Vincoli di posa · pagina{" "}
                    {product.ceilingInstallation.sourceMetadata.page}
                  </a>
                </>
              )}
            </p>
          )}
          {product && point && (
            <>
              {sizeLocked ? null : point.noiseDbA === null ? (
                <p role="status" className="nota">
                  Rumore non pubblicato per questo punto. Rispetto del limite
                  acustico non verificabile.
                </p>
              ) : (
                <p className="nota">
                  {formatNumber(point.noiseDbA)} dB(A) alla massima velocità.
                  {point.noiseDbA > project.projectSettings.maxNoiseDbA
                    ? " Supera il limite acustico impostato."
                    : ""}{" "}
                  Il rumore complessivo di più apparecchi richiede verifica
                  separata.
                </p>
              )}
              {controls.length > 0 ? (
                <>
                  <label className="campo">
                    <span>Comando originale Innova M7</span>
                    <FanCoilControlChoice
                      controls={controls}
                      value={controllerId}
                      onChange={(next) => setControllerId(next ?? "")}
                    />
                  </label>
                  {controller && (
                    <>
                      {controller.productPhoto && (
                        <Image
                          unoptimized
                          src={controller.productPhoto.localPath}
                          alt={controller.productPhoto.caption}
                          width={240}
                          height={120}
                          style={{
                            width: "100%",
                            height: 100,
                            objectFit: "contain",
                          }}
                        />
                      )}
                      <p className="nota">
                        {controller.features.join(" · ")}
                        <br />
                        Scheda richiesta:{" "}
                        {controllerBoardFor(product, controller)} ·{" "}
                        {product.pipes} tubi.
                      </p>
                    </>
                  )}
                </>
              ) : (
                <p className="nota">
                  Comando M7: abbinamento non documentato per questa famiglia.
                  Specificare il comando previsto dal produttore.
                </p>
              )}
            </>
          )}
          {!product && family && (
            <p className="nota">
              Scegli una taglia per vedere potenza, rumore, comando e posa.
            </p>
          )}
        </div>
        <div className={styles.result}>
          {suggestion ? (
            <div
              className={styles.recommendation}
              aria-label="Ventilconvettore consigliato"
            >
              <strong>
                Taglia consigliata
                {shareUnits > 1 ? ` · ${shareUnits} apparecchi` : ""}
              </strong>
              <button
                className="bottone piccolo"
                type="button"
                onClick={useSuggestion}
              >
                Usa taglia consigliata: {suggestion.product.model} ·{" "}
                {suggestion.point.label}
              </button>
            </div>
          ) : (
            family &&
            !sizeLocked && (
              <p className="nota">
                Nessuna taglia di questo modello copre il fabbisogno residuo con
                lo spazio e la quota disponibili. Per un modello ad incasso
                servono una parete abbastanza spessa a parete o un
                controsoffitto/vuoto tecnico a soffitto. Puoi anche configurare
                più apparecchi.
              </p>
            )
          )}
          <h4>
            {existingDevice
              ? "Apparecchio da modificare"
              : "Apparecchio da aggiungere"}
          </h4>
          {product && point ? (
            <>
              <div className={styles.product}>
                {product.productPhoto && (
                  <Image
                    unoptimized
                    src={product.productPhoto.localPath}
                    alt={product.productPhoto.caption}
                    width={420}
                    height={200}
                  />
                )}
                <div>
                  <h4>
                    {pendingChoice
                      ? `${product.family} · NON VALIDA`
                      : sizeLocked
                        ? `${product.family} · taglia da scegliere`
                        : product.model}
                  </h4>
                  <p>
                    {product.manufacturer} · {product.family}
                  </p>
                  <p className="nota">
                    {fanCoilCategoryLabels[fanCoilCategory(product)]}
                  </p>
                  <p>
                    {point.label} ·{" "}
                    {mounting === "wall" ? "Parete" : "Soffitto"} ·{" "}
                    {product.pipes} tubi
                    {airPoint?.airflowM3h
                      ? ` · ${formatNumber(airPoint.airflowM3h)} m³/h`
                      : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                className="bottone chiara"
                disabled={!pose || pendingChoice}
                data-blocked-reason={
                  pendingChoice
                    ? "La macchina è in stato NON VALIDO: scegli la taglia prima di salvare."
                    : pose
                      ? undefined
                      : poseIssue || undefined
                }
                ref={saveButtonRef}
                hidden={!!saveButtonRef}
                style={saveButtonRef ? { display: "none" } : undefined}
                onClick={() =>
                  (onPlace ?? commit)((p) =>
                    applyFanCoil(p, room.id, product.id, {
                      mounting,
                      controllerId: controller?.id ?? null,
                      panelType: selectedPanelType,
                      coverType,
                      installationId,
                      replacing: existingDevice,
                      sizePending: sizeLocked,
                    }),
                  )
                }
              >
                Aggiungi ventilconvettore
              </button>
              <dl className={styles.facts} hidden={sizeLocked || pendingChoice}>
                <div>
                  <dt>Raffrescamento</dt>
                  <dd>{formatNumber(point.coolingW / 1000)} kW</dd>
                </div>
                <div>
                  <dt>Riscaldamento</dt>
                  <dd>{formatNumber(point.heatingW / 1000)} kW</dd>
                </div>
                <div>
                  <dt>Portata massima</dt>
                  <dd>
                    {airPoint?.airflowM3h
                      ? `${formatNumber(airPoint.airflowM3h)} m³/h`
                      : "Non dichiarata"}
                  </dd>
                </div>
                <div>
                  <dt>Rumore</dt>
                  <dd>
                    {point.noiseDbA === null
                      ? "Non pubblicato"
                      : `${formatNumber(point.noiseDbA)} dB(A)`}
                  </dd>
                </div>
              </dl>
              {!pose && (
                <p role="status" className="nota">
                  {poseIssue}
                </p>
              )}
              <p className="nota">
                {existingDevice
                  ? "Modifica l’apparecchio selezionato conservando i collegamenti."
                  : "Aggiunge un apparecchio. Quelli già posizionati restano nel progetto."}
              </p>
              <details>
                <summary>Condizioni dei dati e fonte</summary>
                <p className="nota">{product.features.join(" · ")}</p>
                <p className="nota">
                  Suggerimento conservativo: capacità freddo e caldo della
                  massima velocità devono coprire separatamente il fabbisogno
                  residuo. Le potenze valgono alle condizioni originali, senza
                  correzioni inventate per altre temperature dell’acqua.
                </p>
                <p className="nota">
                  Freddo: {point.coolingConditions}
                  <br />
                  Caldo: {point.heatingConditions}
                  <br />
                  Rumore: {point.noiseConditions}
                  <br />
                  {product.dimensionNote}
                </p>
                <a
                  className="fonte-catalogo"
                  href={product.sourceMetadata.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  Scheda ufficiale {product.manufacturer}
                  {product.sourceMetadata.page
                    ? ` · pagina ${product.sourceMetadata.page}`
                    : ""}
                </a>
              </details>
            </>
          ) : (
            <p className="nota">
              {family
                ? "Scegli una taglia per vederne ingombri, prestazioni e posa."
                : "Scegli il modello per ricevere la taglia consigliata."}
            </p>
          )}
          {!saveButtonRef && installed.length > 0 && (
            <h4>Apparecchi nella stanza</h4>
          )}
          {!saveButtonRef &&
            installed.map((unit, i) => {
              const model = fanCoilProductAtVersion(
                unit.productId,
                unit.catalogVersion,
              );
              const speed = model && fanCoilMaximumPoint(model).point;
              return (
                <div key={unit.id} className={styles.installed}>
                  <div>
                    <strong>
                      {i + 1}. {model?.model ?? unit.productId}
                    </strong>
                    <br />
                    {speed?.label ?? "Punto non verificabile"} ·{" "}
                    {unit.mounting === "wall" ? "Parete" : "Soffitto"}
                  </div>
                  <div className={styles.actions}>
                    <button
                      type="button"
                      className="bottone piccolo"
                      onClick={() => select({ kind: "device", id: unit.id })}
                    >
                      Posizione e dettagli
                    </button>{" "}
                    <button
                      type="button"
                      className="bottone piccolo pericolo"
                      disabled={unit.locked}
                      onClick={() => commit((p) => removeFanCoil(p, unit.id))}
                    >
                      Rimuovi
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      </div>
    </section>
  );
}
