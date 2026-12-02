"use client";
import { Bluetooth, PlugsConnected, WifiHigh } from "@phosphor-icons/react";
import type { FanCoilControl } from "@/domain/catalogs/fan-coil-schema";

/**
 * Scelta del comando M7 come tessere: il collegamento si vede dal simbolo
 * (Wi-Fi, Bluetooth, cavo RS485), non solo dal codice del modello.
 */
const connections = {
  wired: { label: "Cavo RS485 ModBus", Icon: PlugsConnected },
  "wifi-wired": { label: "Wi-Fi e cavo", Icon: WifiHigh },
  bluetooth: { label: "Bluetooth", Icon: Bluetooth },
} as const;

export function FanCoilControlChoice({
  controls,
  value,
  disabled,
  onChange,
}: {
  controls: readonly Pick<
    FanCoilControl,
    "id" | "series" | "model" | "connection"
  >[];
  value: string | null | undefined;
  disabled?: boolean;
  onChange: (id: string | null) => void;
}) {
  return (
    <div className="scelta-comando" role="group" aria-label="Comando M7">
      {controls.map((control) => {
        const { label, Icon } = connections[control.connection];
        return (
          <button
            key={control.id}
            type="button"
            disabled={disabled}
            aria-pressed={value === control.id}
            title={`${control.series} ${control.model} · ${label}`}
            onClick={() => onChange(control.id)}
          >
            <Icon size={20} aria-hidden="true" />
            <strong>{control.model}</strong>
            <small>{label}</small>
          </button>
        );
      })}
      <button
        type="button"
        disabled={disabled}
        aria-pressed={!value}
        title="Nessun comando M7: il comando resta da definire"
        onClick={() => onChange(null)}
      >
        <PlugsConnected size={20} aria-hidden="true" />
        <strong>Da definire</strong>
        <small>Nessun comando</small>
      </button>
    </div>
  );
}
