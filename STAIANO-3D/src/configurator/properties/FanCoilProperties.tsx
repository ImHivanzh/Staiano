"use client";
import { useState } from "react";
import { LengthInput } from "../LengthInput";
import { FanCoilControlChoice } from "../systems/FanCoilControlChoice";
import Image from "next/image";
import type { Project } from "@/schemas/project";
import {
  fanCoilCatalogAtVersion,
  fanCoilMaximumPoint,
  fanCoilProductAtVersion,
  compatibleFanCoilControls,
  isConcealedFanCoil,
  isRecessedFanCoil,
  fanCoilDefaultPanelType,
  fanCoilInstallationAccessories,
  fanCoilAccessoryKey,
  fanCoilUnitCommercial,
  fanCoilCoverAccessory,
  fanCoilPanelOptions,
  fanCoilPanelTypeLabel,
  fanCoilRecessDepthMm,
  fanCoilPanelDimensions,
  placeableFanCoilMountings,
} from "@/domain/catalogs/fan-coils";
import { updateFanCoil } from "@/domain/fan-coils/apply";
import {
  fanCoilCeilingRange,
  fanCoilWallRecess,
} from "@/domain/fan-coils/placement";
import { drywallSideForRoom } from "@/domain/geometry/drywall-sides";
import {
  ensureFanCoilAirSystem,
  fanCoilAirPoint,
  fanCoilAirSystem,
  removeFanCoilAirSystem,
  setFanCoilAirDischarge,
} from "@/domain/fan-coils/air";
import { FanCoilSketch } from "./SectionSketches";
import { MachinePlenumDetails } from "../systems/MachinePlenumDetails";
import { DuctPanel } from "../systems/DuctPanel";
import {
  positionAlongRoomWall,
  positionRecessedAlongRoomWall,
  roomWallSpan,
} from "@/domain/geometry/placement";
import { distance, projection } from "@/domain/geometry/primitives";
import { useProjectStore } from "@/stores/project-store";
import { formatNumber, numberFromForm } from "@/utils/format";
import { AirflowBalanceLines } from "../systems/AirflowBalanceLines";
import { CheckCircle } from "@phosphor-icons/react";

const formatElevation = (value: number) =>
  value.toLocaleString("it-IT", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 7,
  });

export function FanCoilProperties({
  project,
  id,
}: {
  project: Project;
  id: string;
}) {
  const commit = useProjectStore((state) => state.commit);
  const [aligning, setAligning] = useState(false);
  const unit = project.fanCoils?.find((u) => u.id === id);
  if (!unit) return null;
  const room = project.rooms.find((r) => r.id === unit.roomId);
  if (!room) return null;
  const model = fanCoilProductAtVersion(unit.productId, unit.catalogVersion);
  const panel = model
    ? fanCoilPanelDimensions(
        model,
        unit.panelType ?? fanCoilDefaultPanelType(model, unit.mounting),
      )
    : null;
  const visibleHeightMm = panel?.heightMm ?? unit.heightMm;
  const catalog = fanCoilCatalogAtVersion(unit.catalogVersion);
  const recessed = isRecessedFanCoil(model);
  const wallFitsRecess = (wall: (typeof project.walls)[number]) =>
    wall.thickness + (drywallSideForRoom(wall, room.id)?.offsetM ?? 0) + 1e-6 >=
    fanCoilRecessDepthMm(
      model!,
      unit.panelType ?? fanCoilDefaultPanelType(model!, unit.mounting),
    ) /
      1000 -
      0.002;
  const ceilingRange = model
    ? fanCoilCeilingRange(
        project,
        room,
        {
          ...unit,
          family: model.family,
          model: model.model,
          pipes: model.pipes,
          widthMm: panel?.widthMm ?? model.widthMm,
          heightMm: visibleHeightMm,
          features: model.features,
          depthMm: model.depthMm,
          recessDepthMm: model.recessDepthMm,
          ceilingInstallation: model.ceilingInstallation,
        },
        unit.position,
        unit.rotation,
        unit.mounting,
        unit.panelType,
      )
    : null;
  const datumOffset = unit.mounting === "wall" ? visibleHeightMm / 2000 : 0;
  const point = model ? fanCoilMaximumPoint(model).point : undefined;
  const airPoint = model ? fanCoilAirPoint(model) : undefined;
  const airSystem = fanCoilAirSystem(project, id);
  const airVents = project.airTerminals.filter(
    (terminal) => terminal.systemId === airSystem?.id,
  );
  const discharge = airSystem?.genericMachine?.dischargeConnection;
  const controls =
    model && catalog ? compatibleFanCoilControls(model, catalog) : [];
  const controller = controls.find((c) => c.id === unit.controllerId);
  // Sul Filomuro il codice dell'apparecchio dipende dal comando scelto.
  const unitCommercial = model ? fanCoilUnitCommercial(model, controller) : {};
  const panelOptions = model ? fanCoilPanelOptions(model, unit.mounting) : [];
  const mountings = model ? placeableFanCoilMountings(model) : [];
  const panelType =
    model &&
    panelOptions.includes(unit.panelType as NonNullable<typeof unit.panelType>)
      ? unit.panelType
      : model
        ? fanCoilDefaultPanelType(model, unit.mounting)
        : null;
  const currentWall = project.walls.find((w) => w.id === unit.wallId);
  const currentSpan = currentWall && roomWallSpan(room, currentWall);
  const currentOffset = currentSpan
    ? distance(
        currentSpan.start,
        projection(unit.position, currentSpan.start, currentSpan.end),
      )
    : 1;
  return (
    <div className="corpo-proprieta fancoil-scheda">
      <div className="testata-elemento">
        <div className="testo-elemento">
          <div className="riga-nome">
            <h3>
              {unit.sizePending
                ? `${model?.family ?? "Ventilconvettore"} · NON VALIDA`
                : (model?.model ?? unit.productId)}
            </h3>
            <span className="targhetta">
              {model?.family ?? "Ventilconvettore"}
            </span>
          </div>
          <p className="relazione-elemento">
            {room.name} ·{" "}
            {model?.manufacturer ?? "Catalogo originale non disponibile"} ·{" "}
            {unit.mounting === "wall" ? "a parete" : "a soffitto"}
            {model && unitCommercial.code ? ` · ${unitCommercial.code}` : ""}
          </p>
          {model && unitCommercial.code && (
            <p className="nota">
              {unitCommercial.variant
                ? `Listino Innova 2026: ${unitCommercial.priceEuro} € netto, ${unitCommercial.variant}.`
                : `Listino Innova 2026: ${unitCommercial.priceEuro} € netto per l’apparecchio, attacchi a sinistra (a destra + BB0646II). Cassaforma e pannello sono accessori.`}
            </p>
          )}
          {unit.sizePending && (
            <p role="status" className="nota invalid">
              Canalizzato in stato NON VALIDO: collega le bocchette di mandata
              e di ripresa con Collega in pianta, poi riapri Configura per
              scegliere la taglia sul carico degli ambienti serviti.
            </p>
          )}
        </div>
      </div>

      <dl className="dati-secondari dati-apparecchio">
        <div>
          <dt>Resa massima</dt>
          <dd>
            {point
              ? `${formatNumber(point.coolingW / 1000)} kW freddo · ${formatNumber(point.heatingW / 1000)} kW caldo`
              : "Capacità non verificabile"}
          </dd>
        </div>
        <div>
          <dt>Portata</dt>
          <dd>
            {airPoint?.airflowM3h
              ? `${formatNumber(airPoint.airflowM3h)} m³/h`
              : "Non dichiarata"}
          </dd>
        </div>
        <div>
          <dt>Rumore</dt>
          <dd>
            {point?.noiseDbA == null
              ? "Non pubblicato"
              : `${formatNumber(point.noiseDbA)} dB(A)`}
          </dd>
        </div>
        <div>
          <dt>Massima velocità</dt>
          <dd>{point?.label ?? "Non dichiarata"}</dd>
        </div>
      </dl>

      <p className="nota nota-fonte" data-testid="fan-coil-geometry-disclosure">
        Geometria 3D orientativa: corpo e griglie sono schematici. Le quote
        seguono il dato catalogo disponibile; verificare sulla scheda ufficiale
        attacchi e spazi di manutenzione.
      </p>

      <details className="azione-inspector sezione-posa" open>
        <summary>
          <span className="riepilogo-sezione">
            Posizione · misure interne
            <small>Quota, ingombri e allineamento al soffitto</small>
          </span>
        </summary>
        {mountings.length > 1 ? (
          <div className="scelta-montaggio" role="group" aria-label="Montaggio">
            {mountings.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={unit.mounting === m}
                disabled={unit.locked}
                onClick={() =>
                  commit((p) => updateFanCoil(p, id, { mounting: m }))
                }
              >
                {m === "wall" ? "A parete" : "A soffitto"}
              </button>
            ))}
          </div>
        ) : (
          <p className="montaggio-fisso">
            <span className="targhetta">
              {unit.mounting === "wall" ? "A parete" : "A soffitto"}
            </span>
            <span>Unica posa pubblicata per questo modello.</span>
          </p>
        )}
        {model && panelOptions.length > 0 && (
          <label className="campo">
            <span>
              {model.family.startsWith("AirLeaf")
                ? "Finitura incasso"
                : "Configurazione incasso"}
            </span>
            <select
              disabled={unit.locked || model.pipes !== "2"}
              value={panelType ?? ""}
              onChange={(e) =>
                commit((p) =>
                  updateFanCoil(p, id, {
                    panelType: e.target.value as NonNullable<
                      typeof unit.panelType
                    >,
                  }),
                )
              }
            >
              {panelOptions.map((option) => (
                <option key={option} value={option}>
                  {fanCoilPanelTypeLabel(option)}
                </option>
              ))}
            </select>
            <small>
              {unit.mounting === "wall" && recessed
                ? `${fanCoilRecessDepthMm(model, panelType ?? fanCoilDefaultPanelType(model, unit.mounting))} mm di profondità installata · `
                : ""}
              {fanCoilInstallationAccessories(
                model,
                unit.mounting,
                panelType,
                unit.coverType,
                {
                  telescopicDuct: unit.telescopicDuct,
                  grilleColor: unit.grilleColor,
                  removed: unit.accessoriesOff,
                },
              )
                .filter((item) => item.code)
                .map((item) =>
                  item.priceEuro
                    ? `${item.code} ${item.priceEuro} €`
                    : item.code,
                )
                .join(" · ")}
            </small>
            {model.family.startsWith("Bi2 Naked") &&
              panelType?.startsWith("grilles") && (
                <small>
                  Il pannello di copertura va realizzato in cantiere.
                </small>
              )}
          </label>
        )}
        {model &&
          unit.mounting === "ceiling" &&
          ["AirLeaf SLI", "AirLeaf RSI", "AirLeaf SLSI"].includes(
            model.family,
          ) &&
          (panelType === "traditional" || panelType === "rasomuro") && (
            <>
              <label className="campo">
                <span>
                  <input
                    type="checkbox"
                    disabled={unit.locked}
                    checked={!!unit.telescopicDuct}
                    onChange={(event) =>
                      commit((p) =>
                        updateFanCoil(p, id, {
                          telescopicDuct: event.target.checked,
                        }),
                      )
                    }
                  />
                  Canale telescopico di mandata
                </span>
                <small>
                  Opzionale nel listino Innova: si aggiunge agli accessori della
                  posa a soffitto. Le griglie a profilo ricurvo e il raccordo di
                  aspirazione ci sono sempre.
                </small>
              </label>
              <label className="campo">
                <span>Colore griglie a profilo ricurvo</span>
                <select
                  disabled={unit.locked}
                  value={unit.grilleColor ?? "grey"}
                  onChange={(event) =>
                    commit((p) =>
                      updateFanCoil(p, id, {
                        grilleColor: event.target.value as "grey" | "white",
                      }),
                    )
                  }
                >
                  <option value="grey">Grigio</option>
                  <option value="white">Bianco</option>
                </select>
                <small>
                  Listino Innova: grigie e bianche hanno lo stesso prezzo, il
                  bianco porta 201 in fondo al codice.
                </small>
              </label>
            </>
          )}
        {model?.family === "FCZ P" && (
          <label className="campo">
            <span>Mobile di copertura Aermec</span>
            <select
              disabled={unit.locked}
              value={unit.coverType ?? ""}
              onChange={(event) =>
                commit((p) =>
                  updateFanCoil(p, id, {
                    coverType: event.target.value
                      ? (event.target.value as "fixed" | "adjustable")
                      : null,
                  }),
                )
              }
            >
              <option value="">Senza mobile</option>
              <option value="fixed">
                {fanCoilCoverAccessory(model, "fixed")?.code} · alette fisse
              </option>
              <option value="adjustable">
                {fanCoilCoverAccessory(model, "adjustable")?.code} · alette
                orientabili
              </option>
            </select>
            <small>
              La quota del mobile non è pubblicata: non cambia mesh e
              collisioni.
            </small>
          </label>
        )}
        <form
          className="form-posa"
          key={`${unit.id}-${unit.mounting}-${unit.position.x}-${unit.position.y}-${unit.elevationM}`}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            if (unit.mounting === "wall") {
              const wall = project.walls.find((w) => w.id === data.get("wall"));
              const span = wall && roomWallSpan(room, wall);
              if (!wall || !span) return;
              const position = fanCoilWallRecess(model, wall, room.id)
                ? positionRecessedAlongRoomWall(
                    room,
                    wall,
                    numberFromForm(data.get("offset")),
                    unit.depthMm / 1000,
                  )
                : positionAlongRoomWall(
                    room,
                    wall,
                    numberFromForm(data.get("offset")),
                    unit.depthMm / 1000,
                  );
              commit((p) =>
                updateFanCoil(p, id, {
                  position,
                  wallId: wall.id,
                  rotation: Math.atan2(
                    span.end.y - span.start.y,
                    span.end.x - span.start.x,
                  ),
                  elevationM: numberFromForm(data.get("elevation")),
                }),
              );
            } else
              commit((p) =>
                updateFanCoil(p, id, {
                  position: {
                    x: numberFromForm(data.get("x")),
                    y: numberFromForm(data.get("y")),
                  },
                  elevationM: numberFromForm(data.get("elevation")),
                }),
              );
          }}
        >
          <fieldset disabled={unit.locked}>
            <div className="coppia-campi">
              {unit.mounting === "wall" ? (
                <>
                  <label className="campo">
                    <span>Parete</span>
                    <select name="wall" defaultValue={unit.wallId ?? ""}>
                      {project.walls
                        .filter(
                          (w) =>
                            room.wallIds.includes(w.id) &&
                            roomWallSpan(room, w) &&
                            (!recessed || wallFitsRecess(w)),
                        )
                        .map((w, i) => (
                          <option key={w.id} value={w.id}>
                            Parete {i + 1}
                          </option>
                        ))}
                    </select>
                  </label>
                  <LengthInput
                    label="Distanza centro dall’inizio interno"
                    baseUnit="m"
                    name="offset"
                    min="0"
                    defaultValue={currentOffset}
                    required
                  />
                </>
              ) : (
                <>
                  <LengthInput
                    label="Posizione X"
                    baseUnit="m"
                    name="x"
                    defaultValue={unit.position.x}
                    required
                  />
                  <LengthInput
                    label="Posizione Y"
                    baseUnit="m"
                    name="y"
                    defaultValue={unit.position.y}
                    required
                  />
                </>
              )}
            </div>
            <label className="campo campo-quota">
              <span>
                Quota {unit.mounting === "wall" ? "centro" : "faccia inferiore"}{" "}
                dal pavimento (m)
              </span>
              <input
                type="number"
                name="elevation"
                min="0.01"
                max={Math.max(room.heightM, room.roof?.ridgeHeightM ?? 0)}
                step="any"
                defaultValue={unit.elevationM}
                required
              />
            </label>
            {ceilingRange && (
              <p
                className="nota quote-consentite"
                data-testid="fan-coil-elevation-ranges"
              >
                Quote {unit.mounting === "wall" ? "centro" : "faccia inferiore"}{" "}
                consentite:{" "}
                {ceilingRange.ranges
                  .map(
                    (zone) =>
                      `${formatElevation(zone.minM + datumOffset)}–${formatElevation(zone.maxM + datumOffset)} m (${zone.reference === "below" ? "sotto soffitto" : zone.reference === "band" ? "vuoto fascia" : "vuoto superiore"})`,
                  )
                  .join("; ")}
              </p>
            )}
            {unit.mounting === "ceiling" && (
              <>
                <div className="allineamento-soffitto">
                  <div>
                    <strong>
                      {ceilingRange
                        ? `${formatElevation(ceilingRange.defaultM)} m`
                        : "Quota non disponibile"}
                    </strong>
                    <span>Quota consigliata per la faccia inferiore</span>
                  </div>
                  {ceilingRange &&
                  Math.abs(unit.elevationM - ceilingRange.defaultM) < 0.0005 ? (
                    <span className="allineato-stato">
                      <CheckCircle aria-hidden="true" />
                      Allineato al soffitto
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="bottone chiara"
                      disabled={!ceilingRange || aligning}
                      onClick={async () => {
                        if (!ceilingRange || aligning) return;
                        setAligning(true);
                        const store = useProjectStore.getState();
                        // Il commit ricalcola i percorsi in modo sincrono: senza un
                        // frame di respiro lo skeleton non farebbe in tempo a comparire.
                        store.beginBusy("Allineamento al soffitto…", true);
                        try {
                          await new Promise((resolve) =>
                            requestAnimationFrame(() => setTimeout(resolve, 0)),
                          );
                          commit((p) =>
                            updateFanCoil(p, id, {
                              elevationM: ceilingRange.defaultM,
                            }),
                          );
                        } finally {
                          store.endBusy();
                          setAligning(false);
                        }
                      }}
                    >
                      {aligning ? "Allineamento…" : "Allinea al soffitto"}
                    </button>
                  )}
                </div>
                <p className="nota">
                  {recessed
                    ? "Modello ad incasso: la posa a soffitto è ammessa solo dentro un controsoffitto o un vuoto tecnico; non viene appeso a vista. Verifica pannelli e accessori del modello."
                    : isConcealedFanCoil(model)
                      ? "Modello canalizzabile senza mobile: la posa a soffitto è ammessa dentro un controsoffitto o un vuoto tecnico; non viene appeso a vista."
                      : "Posa a vista: tutto il corpo resta sotto il soffitto."}{" "}
                  {model?.ceilingInstallation?.note}
                </p>
              </>
            )}
            <button type="submit" className="bottone chiara azione-posa">
              Aggiorna posizione
            </button>
          </fieldset>
        </form>
        <FanCoilSketch
          mounting={unit.mounting}
          elevationM={unit.elevationM}
          heightMm={visibleHeightMm}
          depthMm={unit.depthMm}
          roomHeightM={room.heightM}
        />
      </details>

      <details className="azione-inspector">
        <summary>Ingombri, foto e scheda tecnica</summary>
        {model?.productPhoto && (
          <figure className="foto-catalogo">
            <Image
              unoptimized
              src={model.productPhoto.localPath}
              alt={model.productPhoto.caption}
              width={400}
              height={170}
              style={{ width: "100%", height: 120, objectFit: "contain" }}
            />
            <figcaption>Foto di catalogo · {model.model}</figcaption>
          </figure>
        )}
        <p className="nota">
          Ingombro macchina {unit.widthMm}×{unit.heightMm}×{unit.depthMm} mm
          {panel &&
            ` · pannello ${panel.widthMm}×${panel.heightMm}×${panel.depthMm} mm`}
          . Quota {unit.mounting === "wall" ? "centro" : "faccia inferiore"}{" "}
          {formatNumber(unit.elevationM)} m dal pavimento.
        </p>
        {recessed && unit.mounting === "wall" && (
          <p className="nota" data-testid="fan-coil-recess-note">
            Modello ad incasso: il corpo resta nella parete e la faccia
            anteriore è a filo. Serve una parete o controparete di almeno{" "}
            {model ? fanCoilRecessDepthMm(model, unit.panelType) : unit.depthMm}{" "}
            mm; la posizione non sporge nella stanza.
          </p>
        )}
        {!recessed && isConcealedFanCoil(model) && (
          <p className="nota" data-testid="fan-coil-ducted-note">
            Modello canalizzabile senza mobile: il corpo va in un vano o vuoto
            tecnico e la distribuzione è a canali o bocchette. Non ha pannello
            frontale a filo muro e la profondità dichiarata è quella della
            macchina, non di una nicchia.
          </p>
        )}
      </details>
      {model &&
        (() => {
          const accessories = fanCoilInstallationAccessories(
            model,
            unit.mounting,
            panelType,
            unit.coverType,
            {
              telescopicDuct: unit.telescopicDuct,
              grilleColor: unit.grilleColor,
              control: controller ?? null,
            },
          );
          const removed = unit.accessoriesOff ?? [];
          const included = accessories.filter(
            (item) => !removed.includes(fanCoilAccessoryKey(item)),
          );
          const totalEuro = included.reduce(
            (sum, item) => sum + (item.priceEuro ?? 0),
            0,
          );
          if (!accessories.length && !controls.length) return null;
          const toggle = (key: string, next: boolean) =>
            commit((p) => {
              // La lista corrente si legge dal progetto, non dalla chiusura del
              // render: due spunte ravvicinate non devono perdere una voce.
              const current =
                p.fanCoils?.find((item) => item.id === id)?.accessoriesOff ??
                [];
              return updateFanCoil(p, id, {
                accessoriesOff: next
                  ? current.filter((other) => other !== key)
                  : [...current, key],
              });
            });
          return (
            <details className="azione-inspector accessori-sezione" open>
              <summary>
                <span className="riepilogo-sezione">
                  Accessori di installazione e comando
                  <small>
                    {included.length} di {accessories.length} voci · {totalEuro}{" "}
                    € di listino
                  </small>
                </span>
              </summary>
              {controls.length > 0 && (
                <div className="accessori-comando">
                  <h3 className="titolo-gruppo">Comando originale M7</h3>
                  <FanCoilControlChoice
                    controls={controls}
                    value={unit.controllerId}
                    disabled={unit.locked}
                    onChange={(next) =>
                      commit((p) =>
                        updateFanCoil(p, id, { controllerId: next }),
                      )
                    }
                  />
                  {controller && (
                    <div className="accessori-scheda">
                      {controller.productPhoto && (
                        <Image
                          unoptimized
                          src={controller.productPhoto.localPath}
                          alt={controller.productPhoto.caption}
                          width={160}
                          height={80}
                          style={{
                            width: 76,
                            height: 44,
                            objectFit: "contain",
                          }}
                        />
                      )}
                      <div>
                        <strong>
                          {controller.series} {controller.model}
                        </strong>
                        <span>
                          {model.pipes} tubi · {controller.features.join(" · ")}
                        </span>
                        <a
                          href={controller.sourceMetadata.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Manuale originale comandi
                        </a>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {accessories.length > 0 && (
                <>
                  <h3 className="titolo-gruppo">Da ordinare a parte</h3>
                  <ul className="accessori-installazione">
                    {accessories.map((item) => {
                      const key = fanCoilAccessoryKey(item);
                      const incluso = !removed.includes(key);
                      return (
                        <li key={key} data-escluso={!incluso || undefined}>
                          <label className="accessorio">
                            <input
                              type="checkbox"
                              checked={incluso}
                              disabled={unit.locked}
                              onChange={(event) =>
                                toggle(key, event.target.checked)
                              }
                            />
                            <span className="accessorio-testo">
                              <span>{item.description}</span>
                              {item.sizes && <small>{item.sizes}</small>}
                            </span>
                          </label>
                          {item.code && <code>{item.code}</code>}
                          <small className="accessorio-prezzo">
                            {item.priceEuro ? `${item.priceEuro} €` : "—"}
                          </small>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="nota">
                    Deseleziona una voce per toglierla dal preventivo e dal
                    disegno. Prezzi di listino al netto di IVA, RAEE e
                    trasporto.
                  </p>
                </>
              )}
            </details>
          );
        })()}
      <details className="azione-inspector">
        <summary>Distribuzione aeraulica · plenum e canali</summary>
        {!airPoint?.airflowM3h ? (
          <p role="status" className="nota">
            La massima velocità non dichiara la portata d’aria: non è possibile
            alimentare canali e bocchette con questo modello.
          </p>
        ) : !airSystem ? (
          <>
            <p className="nota">
              Questo ventilconvettore è canalizzabile: può alimentare plenum,
              canali e bocchette di mandata e di ripresa. La portata è quella
              della massima velocità ({formatNumber(airPoint.airflowM3h)} m³/h);
              prevalenza utile, motore e accessori di canalizzazione vanno
              verificati sulla scheda Aermec.
            </p>
            <button
              type="button"
              className="bottone chiara"
              onClick={() =>
                commit((p) => ensureFanCoilAirSystem(p, id).project)
              }
            >
              Aggiungi distribuzione aeraulica
            </button>
          </>
        ) : (
          <>
            <p className="nota">
              {airVents.length}{" "}
              {airVents.length === 1
                ? "bocchetta collegata"
                : "bocchette collegate"}
              {" · "}
              portata {formatNumber(airSystem.airflowM3h ?? 0)} m³/h ·{" "}
              {formatNumber((airSystem.capacityW ?? 0) / 1000)} kW freddo. Usa
              Collega per associare altre bocchette.
            </p>
            <AirflowBalanceLines project={project} systemId={airSystem.id} />
            <form
              key={`${airSystem.id}-${discharge?.connectionWidthMm ?? ""}-${discharge?.connectionHeightMm ?? ""}`}
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                commit((p) =>
                  setFanCoilAirDischarge(p, id, {
                    connectionWidthMm: numberFromForm(data.get("widthMm")),
                    connectionHeightMm: numberFromForm(data.get("heightMm")),
                  }),
                );
              }}
            >
              <fieldset disabled={unit.locked}>
                <legend>Attacco di mandata dichiarato</legend>
                <p className="nota">
                  Quote dell’attacco di mandata della macchina, come pubblicate
                  nella scheda del costruttore: servono per quotare il plenum.
                  Nessuna misura viene dedotta dal solo ingombro.
                </p>
                <LengthInput
                  label="Larghezza attacco"
                  baseUnit="mm"
                  name="widthMm"
                  min="1"
                  defaultValue={discharge?.connectionWidthMm ?? ""}
                  required
                />
                <LengthInput
                  label="Altezza attacco"
                  baseUnit="mm"
                  name="heightMm"
                  min="1"
                  defaultValue={discharge?.connectionHeightMm ?? ""}
                  required
                />
                <button type="submit" className="bottone piccolo">
                  Salva attacco di mandata
                </button>
              </fieldset>
            </form>
            <MachinePlenumDetails
              key={airSystem.id}
              project={project}
              systemId={airSystem.id}
            />
            <DuctPanel project={project} systemId={airSystem.id} />
            <button
              type="button"
              className="bottone piccolo pericolo"
              onClick={() => {
                if (
                  !window.confirm(
                    "Rimuovere la distribuzione aeraulica? Plenum e canali vengono eliminati; le bocchette restano in pianta da collegare.",
                  )
                )
                  return;
                commit((p) => removeFanCoilAirSystem(p, id));
              }}
            >
              Rimuovi distribuzione aeraulica
            </button>
          </>
        )}
      </details>
      <details className="azione-inspector">
        <summary>Condizioni e fonte ufficiale</summary>
        <p className="nota">
          {model?.features.join(" · ")}
          <br />
          Freddo: {point?.coolingConditions ?? "non verificabile"}
          <br />
          Caldo: {point?.heatingConditions ?? "non verificabile"}
          <br />
          Rumore: {point?.noiseConditions ?? "non verificabile"}
          <br />
          {model?.dimensionNote}
          <br />
          Catalogo {unit.catalogVersion}
        </p>
        {model && (
          <a
            className="fonte-catalogo"
            href={model.sourceMetadata.sourceUrl}
            target="_blank"
            rel="noreferrer"
          >
            Scheda originale {model.manufacturer}
          </a>
        )}
      </details>
    </div>
  );
}
