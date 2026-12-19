"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { MapPin } from "@phosphor-icons/react";
import { bounds } from "@/domain/geometry/primitives";
import {
  buildingsFromOsmXml,
  MAX_OSM_FILE_BYTES,
} from "@/domain/site/osm-file";
import { projectSchema, type Project } from "@/schemas/project";
import { useProjectStore } from "@/stores/project-store";
import { FullscreenDialog } from "./FullscreenDialog";
import styles from "./SiteContextPanel.module.css";

type Site = NonNullable<Project["siteContext"]>;
type Buildings = NonNullable<Site["buildings"]>;
type Building = Buildings["items"][number];
const buildingsSchema = projectSchema.shape.siteContext
  .unwrap()
  .shape.buildings.unwrap();
const heightLabels: Record<Building["heightSource"], string> = {
  height: "Altezza da mappa",
  levels: "Stimata dai piani",
  estimated: "Stimata senza quote",
  manual: "Altezza inserita",
};

function validPosition(latitude: number, longitude: number) {
  return Math.abs(latitude) <= 66 && Math.abs(longitude) <= 180;
}

function positionFromText(input: string) {
  const pair = input
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)$/);
  if (pair) return [Number(pair[1]), Number(pair[2])] as const;
  try {
    const url = new URL(input);
    if (
      url.hostname !== "www.openstreetmap.org" &&
      url.hostname !== "openstreetmap.org"
    )
      return null;
    const marker = [url.searchParams.get("mlat"), url.searchParams.get("mlon")];
    if (marker.every((value) => value?.trim()))
      return [Number(marker[0]), Number(marker[1])] as const;
    const map = url.hash.match(/^#map=\d+(?:\.\d+)?\/(-?[\d.]+)\/(-?[\d.]+)$/);
    return map ? ([Number(map[1]), Number(map[2])] as const) : null;
  } catch {
    return null;
  }
}

function osmAt(latitude: number, longitude: number) {
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=19/${latitude}/${longitude}`;
}

function osmBuilding(id: string) {
  const osmId = id.match(/^(way|relation)\/\d+/)?.[0];
  return osmId ? `https://www.openstreetmap.org/${osmId}` : undefined;
}

function SiteBuildingEditor({
  buildings,
  onChange,
  disabled,
}: {
  buildings: Buildings;
  onChange: (
    id: string,
    patch: Pick<Building, "heightM" | "heightSource" | "hidden">,
  ) => void;
  disabled: boolean;
}) {
  const [selectedId, setSelectedId] = useState("");
  const selected = buildings.items.find((item) => item.id === selectedId);
  const selectedLink = selected && osmBuilding(selected.id);
  const visible = buildings.items.filter((item) => !item.hidden).length;
  const estimated = buildings.items.filter(
    (item) =>
      !item.hidden &&
      (item.heightSource === "levels" || item.heightSource === "estimated"),
  ).length;
  return (
    <section className={styles.buildings} aria-label="Edifici importati">
      <h3>Edifici circostanti</h3>
      <p className="nota">
        {visible} di {buildings.items.length} visibili nel raggio di{" "}
        {buildings.radiusM} m.
        {estimated > 0 && ` Altezze stimate per ${estimated}.`}{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          © OpenStreetMap contributors
        </a>
      </p>
      {buildings.items.length > 0 && (
        <label className="campo">
          Edificio da verificare
          <select
            value={selected?.id ?? ""}
            onChange={(event) => setSelectedId(event.target.value)}
          >
            <option value="">Scegli un edificio</option>
            {buildings.items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.id} · {item.heightM} m{item.hidden ? " · nascosto" : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected && (
        <form
          className={styles.actions}
          key={`${selected.id}:${selected.heightM}:${selected.hidden}`}
          onSubmit={(event) => {
            event.preventDefault();
            const values = new FormData(event.currentTarget);
            const heightM = Number(values.get("height"));
            if (!(heightM > 0 && heightM <= 1000)) return;
            onChange(selected.id, {
              heightM,
              heightSource:
                heightM === selected.heightM ? selected.heightSource : "manual",
              hidden: values.has("hidden"),
            });
          }}
        >
          <label className="campo">
            Altezza edificio (m)
            <input
              name="height"
              type="number"
              step="any"
              min={0.01}
              max={1000}
              defaultValue={selected.heightM}
              required
              disabled={disabled}
            />
          </label>
          <label className={styles.checkbox}>
            <input
              name="hidden"
              type="checkbox"
              defaultChecked={selected.hidden}
              disabled={disabled}
            />
            Nascondi edificio
          </label>
          <button type="submit" className="bottone" disabled={disabled}>
            Salva edificio
          </button>
          <span className="nota">{heightLabels[selected.heightSource]}</span>
          {selectedLink && (
            <a href={selectedLink} target="_blank" rel="noreferrer">
              Vedi sagoma su OpenStreetMap
            </a>
          )}
        </form>
      )}
    </section>
  );
}

function SiteContextEditor({ project }: { project: Project }) {
  const site = project.siteContext;
  const savedBuildings = site?.buildings;
  const readOnly = useProjectStore((state) => state.readOnly);
  const [latitude, setLatitude] = useState(site?.latitude.toString() ?? "");
  const [longitude, setLongitude] = useState(site?.longitude.toString() ?? "");
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [importing, setImporting] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const parsedLatitude = latitude.trim() ? Number(latitude) : NaN;
  const parsedLongitude = longitude.trim() ? Number(longitude) : NaN;
  const valid = validPosition(parsedLatitude, parsedLongitude);

  function save(changes: (current: Site | undefined) => Site) {
    const state = useProjectStore.getState();
    if (state.project?.id !== project.id || state.readOnly) return false;
    state.commit((current) => ({
      ...current,
      siteContext: changes(current.siteContext),
    }));
    const error = useProjectStore.getState().error;
    if (error) setNotice({ text: error, error: true });
    return !error;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (readOnly || request.current || !valid) return;
    const data = new FormData(event.currentTarget);
    const northDeg = Number(data.get("northDeg"));
    const radiusM = Number(data.get("radius"));
    const x = String(data.get("anchorX")).trim();
    const z = String(data.get("anchorZ")).trim();
    if (!!x !== !!z) {
      setNotice({
        text: "Compila entrambe le coordinate del punto in pianta oppure lasciale vuote.",
        error: true,
      });
      return;
    }
    const walls = project.walls;
    const outline = walls.length
      ? bounds(walls.flatMap((wall) => [wall.start, wall.end]))
      : undefined;
    const position: Site = {
      latitude: parsedLatitude,
      longitude: parsedLongitude,
      northDeg,
      anchor:
        x && z
          ? { x: Number(x), z: Number(z) }
          : outline
            ? {
                x: (outline.minX + outline.maxX) / 2,
                z: (outline.minY + outline.maxY) / 2,
              }
            : undefined,
    };
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute(
      "value",
    );
    const importBuildings = action === "import" || action === "import-file";
    if (!importBuildings) {
      if (
        save((current) => ({
          ...position,
          buildings:
            current?.latitude === position.latitude &&
            current.longitude === position.longitude
              ? current.buildings
              : undefined,
        }))
      )
        setNotice({ text: "Posizione salvata nel progetto." });
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setImporting(true);
    setNotice(undefined);
    try {
      let result: unknown;
      if (action === "import-file") {
        const file = data.get("osmFile");
        if (!(file instanceof File) || !file.name)
          throw new Error("Seleziona un file OpenStreetMap .osm.");
        if (file.size > MAX_OSM_FILE_BYTES)
          throw new Error("Il file supera il limite di 20 MB.");
        result = buildingsFromOsmXml(
          await file.text(),
          position.latitude,
          position.longitude,
          radiusM,
        );
      } else {
        const query = new URLSearchParams({
          latitude: String(position.latitude),
          longitude: String(position.longitude),
          radius: String(radiusM),
        });
        const response = await fetch(`/api/site-buildings?${query}`, {
          signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok)
          throw new Error(
            typeof body.error === "string"
              ? body.error
              : "Importazione degli edifici non disponibile.",
          );
        result = body;
      }
      const buildings = buildingsSchema.parse(result);
      if (
        buildings.latitude !== position.latitude ||
        buildings.longitude !== position.longitude
      )
        throw new Error(
          "OpenStreetMap ha restituito un contesto per coordinate diverse.",
        );
      if (controller.signal.aborted) return;
      if (
        save((current) => {
          const samePosition =
            current?.latitude === position.latitude &&
            current.longitude === position.longitude;
          const previous = new Map(
            (samePosition ? current.buildings?.items : [])?.map((item) => [
              item.id,
              item,
            ]),
          );
          return {
            ...position,
            buildings: {
              ...buildings,
              items: buildings.items.map((item) => {
                const prior = previous.get(item.id);
                if (!prior) return item;
                return {
                  ...item,
                  hidden: prior.hidden ?? item.hidden,
                  ...(prior.heightSource === "manual"
                    ? {
                        heightM: prior.heightM,
                        heightSource: prior.heightSource,
                      }
                    : {}),
                };
              }),
            },
          };
        })
      )
        setNotice({
          text: buildings.items.length
            ? "Posizione ed edifici salvati. Apri la vista 3D per controllarli."
            : "Posizione salvata. OpenStreetMap non riporta edifici nel raggio scelto.",
        });
    } catch (error) {
      if (!controller.signal.aborted)
        setNotice({
          text:
            error instanceof Error &&
            !(error instanceof TypeError) &&
            error.name !== "ZodError"
              ? error.message
              : "Importazione degli edifici non disponibile. Riprova più tardi.",
          error: true,
        });
    } finally {
      if (!controller.signal.aborted) setImporting(false);
      request.current = null;
    }
  }

  return (
    <div className={styles.editor}>
      <div className={styles.location}>
        <a
          href={
            valid
              ? osmAt(parsedLatitude, parsedLongitude)
              : "https://www.openstreetmap.org/#map=6/42.5/12.5"
          }
          target="_blank"
          rel="noreferrer"
        >
          Apri mappa OpenStreetMap
        </a>
        <p className="nota">
          Scegli sulla mappa un punto riconoscibile della casa. Incolla le
          coordinate o il link OpenStreetMap.
        </p>
        <form
          className={styles.actions}
          onSubmit={(event) => {
            event.preventDefault();
            const pair = positionFromText(
              String(new FormData(event.currentTarget).get("position")),
            );
            if (!pair || !validPosition(...pair)) {
              setNotice({
                text: "Usa latitudine, longitudine in gradi decimali oppure un link OpenStreetMap con le coordinate.",
                error: true,
              });
              return;
            }
            setLatitude(String(pair[0]));
            setLongitude(String(pair[1]));
            setNotice(undefined);
          }}
        >
          <label className={`campo ${styles.paste}`}>
            Coordinate o link
            <input
              name="position"
              placeholder="Latitudine, longitudine"
              required
              disabled={readOnly || importing}
            />
          </label>
          <button
            className="bottone"
            type="submit"
            disabled={readOnly || importing}
          >
            Usa punto
          </button>
        </form>
      </div>
      <form className={styles.location} onSubmit={submit}>
        <fieldset className={styles.fields} disabled={readOnly || importing}>
          <label className="campo">
            Latitudine (°)
            <input
              type="number"
              required
              min={-66}
              max={66}
              step="any"
              value={latitude}
              onChange={(event) => setLatitude(event.target.value)}
            />
          </label>
          <label className="campo">
            Longitudine (°)
            <input
              type="number"
              required
              min={-180}
              max={180}
              step="any"
              value={longitude}
              onChange={(event) => setLongitude(event.target.value)}
            />
          </label>
          <label className="campo">
            Nord geografico (°)
            <input
              name="northDeg"
              type="number"
              required
              min={0}
              max={360}
              step="any"
              defaultValue={site?.northDeg ?? 0}
            />
          </label>
          <label className="campo">
            Raggio edifici (m)
            <input
              name="radius"
              type="number"
              required
              min={50}
              max={300}
              step="any"
              defaultValue={site?.buildings?.radiusM ?? 150}
            />
          </label>
        </fieldset>
        <p className="nota">
          Misura il nord in senso orario partendo dall’alto della planimetria.
          0° corrisponde all’alto, 90° a destra.
        </p>
        <details>
          <summary>Punto di riferimento sulla planimetria</summary>
          <p className="nota">
            Con i campi vuoti viene salvato il centro della planimetria. Per un
            allineamento più preciso, indica lo stesso punto sulla mappa e in
            pianta usando X e Y in metri.
          </p>
          <div className={styles.fields}>
            <label className="campo">
              X in pianta (m)
              <input
                name="anchorX"
                type="number"
                step="any"
                defaultValue={site?.anchor?.x}
                readOnly={readOnly || importing}
              />
            </label>
            <label className="campo">
              Y in pianta (m)
              <input
                name="anchorZ"
                type="number"
                step="any"
                defaultValue={site?.anchor?.z}
                readOnly={readOnly || importing}
              />
            </label>
          </div>
        </details>
        {site?.buildings &&
          valid &&
          (site.latitude !== parsedLatitude ||
            site.longitude !== parsedLongitude) && (
            <p className="nota">
              Cambiando coordinate, il progetto sostituirà gli edifici del sito
              precedente.
            </p>
          )}
        <div className={styles.actions}>
          <button
            type="submit"
            value="save"
            className="bottone"
            disabled={readOnly || importing}
          >
            Salva posizione
          </button>
          <button
            type="submit"
            value="import"
            className="bottone pieno"
            disabled={readOnly || importing}
          >
            {importing ? "Importazione in corso…" : "Importa edifici"}
          </button>
        </div>
        <details>
          <summary>Importa da file OpenStreetMap</summary>
          <p className="nota">
            Esporta l’area in formato .osm da OpenStreetMap e seleziona il file.
            L’elaborazione avviene sul dispositivo.
          </p>
          <label className="campo">
            File OpenStreetMap (.osm)
            <input
              type="file"
              name="osmFile"
              accept=".osm,.xml,application/xml,text/xml"
              disabled={readOnly || importing}
            />
          </label>
          <button
            type="submit"
            value="import-file"
            className="bottone"
            disabled={readOnly || importing}
          >
            Importa file
          </button>
        </details>
        {importing && (
          <p className="nota" role="status">
            Ricerca degli edifici su OpenStreetMap.
          </p>
        )}
      </form>
      {notice && (
        <p
          className={notice.error ? styles.error : "nota"}
          role={notice.error ? "alert" : "status"}
        >
          {notice.text}
        </p>
      )}
      {site && savedBuildings && (
        <SiteBuildingEditor
          buildings={savedBuildings}
          disabled={readOnly || importing}
          onChange={(id, patch) => {
            if (
              save((current) => {
                const buildings = current?.buildings ?? savedBuildings;
                return {
                  ...(current ?? site),
                  buildings: {
                    ...buildings,
                    items: buildings.items.map((item) =>
                      item.id === id ? { ...item, ...patch } : item,
                    ),
                  },
                };
              })
            )
              setNotice({ text: "Edificio aggiornato." });
          }}
        />
      )}
    </div>
  );
}

export function SiteContextPanel({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const site = project.siteContext;
  return (
    <section className={`scheda-impostazioni ${styles.entry}`}>
      <header>
        <h3>Posizione e contesto</h3>
        <p className="nota">
          {site
            ? `${site.latitude.toFixed(5)}°, ${site.longitude.toFixed(5)}° · Nord ${site.northDeg}°`
            : "Imposta la posizione della casa, il nord geografico e gli edifici vicini per lo studio del sole."}
        </p>
      </header>
      <button type="button" className="bottone" onClick={() => setOpen(true)}>
        <MapPin size={18} aria-hidden="true" />
        {site
          ? "Modifica posizione e contesto"
          : "Imposta posizione e contesto"}
      </button>
      <FullscreenDialog
        open={open}
        title="Posizione e contesto"
        size="compact"
        onClose={() => setOpen(false)}
      >
        {open && <SiteContextEditor project={project} />}
      </FullscreenDialog>
    </section>
  );
}
