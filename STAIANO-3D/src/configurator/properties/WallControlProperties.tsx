"use client";
import type { Project } from "@/schemas/project";
import { updateWallControl } from "@/domain/wall-controls/apply";
import { useProjectStore } from "@/stores/project-store";
import { formatNumber, numberFromForm } from "@/utils/format";

const MODES = [
  ["heat", "Caldo"],
  ["cool", "Freddo"],
  ["auto", "Auto"],
] as const;

/** Comando a parete: nome, impianto/sistema collegati, on/off, modo e setpoint. */
export function WallControlProperties({
  project,
  id,
}: {
  project: Project;
  id: string;
}) {
  const commit = useProjectStore((state) => state.commit);
  const control = (project.wallControls ?? []).find((c) => c.id === id);
  if (!control) return null;
  const room = project.rooms.find((r) => r.id === control.roomId);
  const installations = project.installations.filter(
    (item) =>
      item.type === "ducted" ||
      item.type === "fanCoil" ||
      item.type === "radiator",
  );
  const systems = [
    ...project.hvacSystems
      .filter((s) => s.installationId === control.installationId)
      .map((s) => ({
        id: s.id,
        label: s.name || `Sistema ${s.type} · ${s.productId}`,
      })),
    ...(project.hydronicSystems ?? [])
      .filter((s) => s.installationId === control.installationId)
      .map((s) => ({ id: s.id, label: s.name || s.productId })),
  ];
  const apply = (patch: Parameters<typeof updateWallControl>[2]) =>
    commit((p) => updateWallControl(p, id, patch));
  return (
    <div className="corpo-proprieta">
      <h3>Comando a parete{control.name ? ` · ${control.name}` : ""}</h3>
      <p>
        {control.on ? "Acceso" : "Spento"} · {formatNumber(control.setpointC)}{" "}
        °C{room ? ` · ${room.name}` : ""}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const d = new FormData(e.currentTarget);
          apply({
            name: String(d.get("name")),
            setpointC: numberFromForm(d.get("setpoint")),
            elevationM: numberFromForm(d.get("elevation")),
          });
        }}
      >
        <label className="campo">
          <span>Nome (facoltativo)</span>
          <input name="name" defaultValue={control.name} maxLength={60} />
        </label>
        <label className="campo">
          <span>Quota dal pavimento (m)</span>
          <input
            name="elevation"
            type="number"
            step="0.05"
            min="0"
            max="30"
            defaultValue={control.elevationM}
          />
        </label>
        <label className="campo">
          <span>
            <input
              type="checkbox"
              checked={control.on}
              onChange={(e) => apply({ on: e.target.checked })}
            />{" "}
            Comando acceso
          </span>
        </label>
        <div className="campo">
          <span>Modo</span>
          <div role="group" aria-label="Modo del comando">
            {MODES.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="bottone"
                aria-pressed={control.mode === value}
                onClick={() => apply({ mode: value })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="campo">
          <span>Setpoint (°C)</span>
          {/* key ancorata al valore committato: undo/cambi esterni risincronizzano; un commit a fine gesto. */}
          <input
            key={`${control.id}-${control.setpointC}`}
            type="range"
            min="5"
            max="40"
            step="0.5"
            defaultValue={control.setpointC}
            aria-label="Setpoint temperatura"
            onPointerUp={(e) =>
              apply({ setpointC: Number(e.currentTarget.value) })
            }
            onKeyUp={(e) =>
              apply({ setpointC: Number(e.currentTarget.value) })
            }
          />
          <input
            name="setpoint"
            type="number"
            min="5"
            max="40"
            step="0.5"
            defaultValue={control.setpointC}
            aria-label="Setpoint in gradi"
          />
        </label>
        <button type="submit" className="bottone chiara">
          Applica nome, quota e setpoint
        </button>
      </form>
      <label className="campo">
        <span>Impianto collegato</span>
        <select
          value={control.installationId}
          onChange={(e) => apply({ installationId: e.target.value })}
        >
          {installations.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label className="campo">
        <span>Sistema specifico</span>
        <select
          value={control.systemId ?? ""}
          onChange={(e) =>
            apply({ systemId: e.target.value || null })
          }
        >
          <option value="">Intero impianto</option>
          {systems.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <p className="nota">
        Il comando è salvato nel progetto: in anteprima F4 un clic sul display
        lo accende o lo spegne.
      </p>
    </div>
  );
}
