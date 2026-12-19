"use client";
import { useMemo, useState } from "react";
import type { Project, Room } from "@/schemas/project";
import { roomTones, type RoomTone } from "@/domain/room-tone";
import { useProjectStore } from "@/stores/project-store";
import {
  proposeRoomLighting,
  removeRoomLighting,
  roomLightingSummary,
  setRoomLightingSettings,
} from "@/domain/lighting/apply";
import {
  luminaireById,
  luminaireCatalog,
  luminaireCategoryLabels,
} from "@/domain/catalogs/luminaires";
import { GENERIC_BEAM_DEG } from "@/domain/lighting/photometry";
import { numberFromForm } from "@/utils/format";
import { IsoluxMap } from "./IsoluxMap";

const useLabels: Record<RoomTone, string> = {
  living: "Soggiorno",
  bedroom: "Camera",
  kitchen: "Cucina",
  bath: "Bagno",
  study: "Studio",
  passage: "Passaggio",
  service: "Servizio",
  outdoor: "Esterno",
  other: "Altro",
};

/** Articoli di catalogo raggruppati per categoria e famiglia, per il selettore. */
function useCatalogGroups() {
  return useMemo(() => {
    const groups = new Map<string, typeof luminaireCatalog.products>();
    for (const item of luminaireCatalog.products) {
      const key = `${luminaireCategoryLabels[item.category]} · ${item.family ?? "Altri"}`;
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b, "it"));
  }, []);
}

/** Stima preliminare dell'illuminazione di una stanza (metodo del flusso totale + mappa punto per punto). */
export function RoomLighting({
  project,
  room,
}: {
  project: Project;
  room: Room;
}) {
  if (room.geometryStatus !== "closed" || room.netAreaM2 <= 0) return null;
  const summary = roomLightingSummary(project, room);
  return (
    <RoomLightingForm
      key={`${room.id}-${JSON.stringify(summary.settings)}-${summary.count}`}
      project={project}
      room={room}
      summary={summary}
    />
  );
}

function RoomLightingForm({
  project,
  room,
  summary,
}: {
  project: Project;
  room: Room;
  summary: ReturnType<typeof roomLightingSummary>;
}) {
  const commit = useProjectStore((state) => state.commit);
  const groups = useCatalogGroups();
  const { settings, plan } = summary;
  const [productId, setProductId] = useState(settings.productId ?? "");
  const [lumens, setLumens] = useState(String(settings.fixtureLumens));
  const [watts, setWatts] = useState(String(settings.fixtureWatts));
  const [beam, setBeam] = useState(settings.fixtureBeamDeg);
  const product = productId ? luminaireById(productId) : undefined;
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        commit((p) =>
          proposeRoomLighting(
            setRoomLightingSettings(p, room.id, {
              use: String(data.get("use")) as RoomTone,
              targetLux: numberFromForm(data.get("targetLux")),
              fixtureLumens: numberFromForm(lumens),
              fixtureWatts: numberFromForm(watts),
              fixtureBeamDeg: beam,
              productId: productId || undefined,
            }),
            room.id,
          ),
        );
      }}
    >
      <h3>Illuminazione</h3>
      <label className="campo">
        <span>Destinazione d’uso</span>
        <select name="use" defaultValue={settings.use}>
          {roomTones.map((tone) => (
            <option key={tone} value={tone}>
              {useLabels[tone]}
            </option>
          ))}
        </select>
      </label>
      <label className="campo">
        <span>Illuminamento medio richiesto (lx)</span>
        <input
          name="targetLux"
          type="number"
          min={1}
          max={5000}
          step={1}
          defaultValue={settings.targetLux}
          required
        />
      </label>
      <label className="campo">
        <span>Apparecchio</span>
        <select
          aria-label="Apparecchio"
          value={productId}
          onChange={(event) => {
            const id = event.target.value;
            setProductId(id);
            const item = id ? luminaireById(id) : undefined;
            if (!item) return;
            setLumens(String(item.lumens));
            setWatts(String(item.watts));
            setBeam(item.beamDeg ?? GENERIC_BEAM_DEG);
          }}
        >
          <option value="">Generico (valori manuali)</option>
          {groups.map(([label, items]) => (
            <optgroup key={label} label={label}>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.code} · {item.lumens} lm · {item.watts} W
                  {item.beamDeg ? ` · ${item.beamDeg}°` : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="campo">
        <span>Flusso per apparecchio (lm)</span>
        <input
          name="fixtureLumens"
          type="number"
          min={1}
          max={100000}
          step={1}
          value={lumens}
          onChange={(event) => {
            setLumens(event.target.value);
            setProductId("");
          }}
          required
        />
      </label>
      <label className="campo">
        <span>Potenza per apparecchio (W)</span>
        <input
          name="fixtureWatts"
          type="number"
          min={0.1}
          max={10000}
          step={0.1}
          value={watts}
          onChange={(event) => {
            setWatts(event.target.value);
            setProductId("");
          }}
          required
        />
      </label>
      {product && (
        <p className="nota">
          {luminaireCatalog.manufacturer}, catalogo Intec Indoor 2026, p.{" "}
          {product.sourceMetadata.page}.{" "}
          {product.beamDeg
            ? `Fascio ${product.beamDeg}°.`
            : `Fascio non pubblicato: apertura generica ${GENERIC_BEAM_DEG}°.`}{" "}
          La forma del fascio è approssimata (nessun file IES).
        </p>
      )}
      <p className="nota">
        Stima rapida (metodo del flusso, prudente):{" "}
        {Math.round(plan.requiredLumens)} lm, cioè {plan.count} apparecchi
        (indice locale {plan.roomIndex.toFixed(2)}, utilizzazione{" "}
        {plan.utilization.toFixed(2)}, manutenzione 0,8).
      </p>
      {summary.field && (
        <>
          <p className="nota">
            Posati {summary.count} apparecchi: circa{" "}
            {Math.round(summary.field.meanLux)} lx medi,{" "}
            {summary.wattsPerM2.toFixed(1)} W/m²
            {!summary.meetsTarget
              ? ", sotto il valore richiesto."
              : summary.field.meanLux > settings.targetLux * 1.5
                ? ", ben sopra il valore richiesto: la griglia più rada con questo apparecchio dà più luce (regolabile con il dimmer)."
                : "."}
          </p>
          <IsoluxMap
            field={summary.field}
            polygon={room.polygon}
            fixtures={(project.lightingFixtures ?? [])
              .filter((item) => item.roomId === room.id)
              .map((item) => item.position)}
            targetLux={settings.targetLux}
          />
        </>
      )}
      <p className="nota">
        Stima preliminare: non certifica la conformità a UNI EN 12464-1. I lux
        richiesti sono valori consigliati per l’abitazione.
      </p>
      <button className="bottone piccolo">
        {summary.count > 0 ? "Ricalcola disposizione" : "Proponi disposizione"}
      </button>
      {summary.count > 0 && (
        <button
          type="button"
          className="bottone chiara piccolo"
          onClick={() => commit((p) => removeRoomLighting(p, room.id))}
        >
          Rimuovi luci progettate
        </button>
      )}
    </form>
  );
}
