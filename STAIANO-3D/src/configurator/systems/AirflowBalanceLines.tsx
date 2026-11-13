import type { Project } from "@/schemas/project";
import { terminalAirflowBalance } from "@/domain/air-terminals/airflow-balance";
import { formatNumber } from "@/utils/format";

/** Mandata e ripresa di una macchina canalizzata: portata, installata e residuo da coprire. */
export function AirflowBalanceLines({
  project,
  systemId,
}: {
  project: Project;
  systemId: string;
}) {
  return (
    <ul className="nota" aria-label="Bilancio aria della macchina">
      {(
        [
          ["supply", "Mandata"],
          ["return", "Ripresa"],
        ] as const
      ).map(([use, label]) => {
        const balance = terminalAirflowBalance(project, systemId, use);
        return (
          <li key={use} data-testid={`airflow-${use}`}>
            <strong>{label}:</strong> portata{" "}
            {formatNumber(balance.required, 0)} m³/h · installata{" "}
            {formatNumber(balance.installed, 0)} m³/h · da coprire{" "}
            <strong>{formatNumber(balance.remaining, 0)} m³/h</strong>
          </li>
        );
      })}
    </ul>
  );
}
