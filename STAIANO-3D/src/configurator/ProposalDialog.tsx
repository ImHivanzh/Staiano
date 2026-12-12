"use client";
import { useState } from "react";
import { Sparkle } from "@phosphor-icons/react";
import type { Project } from "@/schemas/project";
import {
  applyProposal,
  assessTypology,
  buildProposal,
  proposalEligibleRooms,
  type Proposal,
  type ProposalTypology,
} from "@/domain/proposal/propose";
import { useProjectStore } from "@/stores/project-store";
import { FullscreenDialog } from "./FullscreenDialog";
import { NotificationToast } from "./NotificationToast";
import styles from "./ProjectSharing.module.css";

const KIND_LABELS: Record<Proposal["items"][number]["kind"], string> = {
  split: "Split",
  vrv: "VRV",
  radiator: "Radiatore",
  fanCoil: "Ventilconvettore",
  ductedTerminal: "Bocchetta canalizzata",
};

const TYPOLOGY_TITLES: Record<ProposalTypology, string> = {
  split: "Split aria-aria",
  vrv: "VRV/VRF aria-aria",
  ducted: "Canalizzato aria-aria",
  "radiatori-pdc": "Radiatori + pompa di calore",
  "fan-coil-pdc": "Ventilconvettori + pompa di calore",
};

const TYPOLOGIES = Object.keys(TYPOLOGY_TITLES) as ProposalTypology[];

/**
 * Beta opt-in a due passi: prima la tipologia impianto (nessun
 * dimensionamento finché non è scelta), poi ambito e generazione.
 * Le bozze nascono solo dal click esplicito "Crea bozze in pianta".
 */
export function ProposalDialog({ project }: { project: Project }) {
  const readOnly = useProjectStore((s) => s.readOnly);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<1 | 2>(1);
  const [typology, setTypology] = useState<ProposalTypology | null>(null);
  // null = default: tutti i piani con almeno una stanza eleggibile.
  const [selectedFloors, setSelectedFloors] = useState<Set<string> | null>(
    null,
  );
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [applied, setApplied] = useState<string | null>(null);
  const [error, setError] = useState("");

  const eligibleRooms = proposalEligibleRooms(project);
  const floorGroups = project.floors
    .map((floor) => ({
      floor,
      rooms: eligibleRooms.filter((r) => r.floorId === floor.id),
    }))
    .filter((group) => group.rooms.length > 0);
  const effectiveFloors =
    selectedFloors ?? new Set(floorGroups.map((g) => g.floor.id));
  const selectedGroups = floorGroups.filter((g) =>
    effectiveFloors.has(g.floor.id),
  );
  const selectedLoadW = selectedGroups.reduce(
    (sum, g) => sum + g.rooms.reduce((s, r) => s + r.designLoadW, 0),
    0,
  );

  function close() {
    setOpen(false);
    setStep(1);
    setTypology(null);
    setSelectedFloors(null);
    setProposal(null);
    setApplied(null);
    setError("");
  }

  function resetResult() {
    setProposal(null);
    setApplied(null);
  }

  function chooseTypology(value: ProposalTypology) {
    setTypology(value);
    resetResult();
  }

  function toggleFloor(floorId: string, checked: boolean) {
    const next = new Set(effectiveFloors);
    if (checked) next.add(floorId);
    else next.delete(floorId);
    setSelectedFloors(next);
    resetResult();
  }

  function generatorText(): string {
    if (!typology) return "";
    if (typology === "radiatori-pdc" || typology === "fan-coil-pdc")
      return `Generatore: pompa di calore aria-acqua unica per l'edificio, dimensionata su circa ${Math.round(selectedLoadW)} W di carico incluso.`;
    if (typology === "split")
      return "Generatore: unità esterne split/multisplit per ambiente o gruppo.";
    if (typology === "vrv")
      return "Generatore: unità esterne VRV per gruppo di max 6 ambienti.";
    return "Generatore: una macchina canalizzata per piano.";
  }

  function generate() {
    if (!typology) return;
    setError("");
    setApplied(null);
    try {
      setProposal(
        buildProposal(project, {
          typology,
          floorIds: selectedGroups.map((g) => g.floor.id),
        }),
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Generazione della proposta non riuscita.",
      );
    }
  }

  function createDrafts() {
    if (!proposal) return;
    setError("");
    try {
      const result = applyProposal(project, proposal);
      useProjectStore.getState().commit(() => result.project);
      const skippedText = result.failures.length
        ? ` Saltate: ${result.failures
            .map((f) => `${f.label} (${f.reason})`)
            .join(", ")}.`
        : "";
      const pumpText = result.heatPumpsPlaced
        ? ` Pompe di calore posizionate come bozze: ${result.heatPumpsPlaced}.`
        : "";
      const machineText = result.ductedMachinesPlaced
        ? ` Macchine canalizzate posizionate come bozze: ${result.ductedMachinesPlaced}.`
        : "";
      const notesText = result.notes?.length
        ? ` ${result.notes.join(" ")}`
        : "";
      setApplied(
        `Create ${result.created} bozze;${skippedText}${pumpText}${machineText}${notesText} Ora configurale dai pannelli bozza esistenti.`,
      );
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Creazione delle bozze non riuscita.",
      );
    }
  }

  const floorLabel = (floorId: string) =>
    project.floors.find((f) => f.id === floorId)?.name ?? floorId;
  const assessment = typology
    ? assessTypology(project, typology, [...effectiveFloors])
    : null;

  return (
    <>
      <button
        type="button"
        className="aggiungi-piano"
        onClick={() => setOpen(true)}
      >
        <Sparkle aria-hidden="true" />
        Proponi impianto (beta)
      </button>
      <FullscreenDialog
        open={open}
        title="Proponi impianto (beta)"
        onClose={close}
        closeLabel="Chiudi"
      >
        <div className={styles.body}>
          <p className={styles.intro}>
            Genera solo una proposta; il progetto non cambia finché non premi
            Crea bozze. Le bozze create in pianta andranno poi configurate dai
            pannelli esistenti.
          </p>
          {error && <NotificationToast message={error} />}

          {step === 1 ? (
            <section className={styles.card} aria-label="Tipologia proposta">
              <h3>1 · Tipologia</h3>
              <p className={styles.note}>
                Scegli il tipo di impianto: il dimensionamento segue la
                tipologia scelta, senza mescolare sistemi diversi.
              </p>
              <div className={styles.typologyList}>
                {TYPOLOGIES.map((value) => {
                  const info = assessTypology(project, value);
                  const selected = typology === value;
                  return (
                    <label
                      key={value}
                      className={styles.typologyCard}
                      data-selected={selected ? "true" : "false"}
                    >
                      <input
                        type="radio"
                        name="tipologia-proposta"
                        value={value}
                        checked={selected}
                        onChange={() => chooseTypology(value)}
                      />
                      <span className={styles.typologyBody}>
                        <strong>{TYPOLOGY_TITLES[value]}</strong>
                        <span>{info.services}</span>
                        <span>{info.description}</span>
                        {info.cautions.map((caution) => (
                          <span key={caution}>• {caution}</span>
                        ))}
                      </span>
                    </label>
                  );
                })}
              </div>
              <div className={styles.actions}>
                <button
                  type="button"
                  className="bottone pieno"
                  disabled={!typology}
                  onClick={() => setStep(2)}
                >
                  Continua
                </button>
              </div>
            </section>
          ) : (
            <>
              <section className={styles.card} aria-label="Ambito e generazione">
                <h3>2 · Ambito e generazione</h3>
                <p className={styles.status}>
                  Tipologia:{" "}
                  <strong>
                    {typology ? TYPOLOGY_TITLES[typology] : ""}
                  </strong>
                </p>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className="bottone"
                    onClick={() => {
                      setStep(1);
                      resetResult();
                    }}
                  >
                    Cambia tipologia
                  </button>
                </div>
                {floorGroups.length ? (
                  <ul className={styles.members}>
                    {floorGroups.map(({ floor, rooms }) => (
                      <li key={floor.id}>
                        <label>
                          <input
                            type="checkbox"
                            checked={effectiveFloors.has(floor.id)}
                            onChange={(e) =>
                              toggleFloor(floor.id, e.target.checked)
                            }
                          />{" "}
                          {floor.name} — {rooms.length}{" "}
                          {rooms.length === 1 ? "ambiente" : "ambienti"},{" "}
                          {Math.round(
                            rooms.reduce((s, r) => s + r.designLoadW, 0),
                          )}{" "}
                          W
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={styles.note}>
                    Nessun ambiente eleggibile (stanza chiusa, scala verificata
                    e carico termico disponibile).
                  </p>
                )}
                <p className={styles.status}>{generatorText()}</p>
                {assessment && assessment.cautions.length > 0 && (
                  <ul className={styles.changes}>
                    {assessment.cautions.map((caution) => (
                      <li key={caution}>{caution}</li>
                    ))}
                  </ul>
                )}
                <div className={styles.actions}>
                  <button
                    type="button"
                    className="bottone pieno"
                    disabled={!selectedGroups.length}
                    onClick={generate}
                  >
                    Genera proposta
                  </button>
                </div>
              </section>

              {proposal && (
                <section className={styles.card} aria-label="Proposta generata">
                  <h3>Proposta</h3>
                  {proposal.warnings.length > 0 && (
                    <ul className={styles.changes}>
                      {proposal.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  )}
                  {proposal.items.length ? (
                    <ul className={styles.members}>
                      {proposal.items.map((item) => (
                        <li key={`${item.roomId}-${item.kind}`}>
                          <span>
                            <strong>{item.label}</strong> (
                            {Math.round(item.loadW)} W) —{" "}
                            {KIND_LABELS[item.kind]}: {item.productLabel} (
                            {Math.round(item.nominalW)} W)
                            <br />
                            {item.note}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className={styles.note}>
                      Nessun apparecchio proposto per le stanze eleggibili.
                    </p>
                  )}
                  {(proposal.ductedMachines ?? []).map((machine) => (
                    <p className={styles.status} key={machine.floorId}>
                      Macchina canalizzata — {floorLabel(machine.floorId)}:{" "}
                      <strong>{machine.label}</strong> (
                      {Math.round(machine.capacityW)} W) — {machine.note}
                    </p>
                  ))}
                  {(proposal.heatPumps ?? []).map((pump) => (
                    <p className={styles.status} key={pump.floorId}>
                      Pompa di calore unica per l'edificio:{" "}
                      <strong>{pump.label}</strong> (
                      {Math.round(pump.capacityW)} W) — {pump.note}
                    </p>
                  ))}
                  <p className={styles.status}>
                    Carico coperto: {Math.round(proposal.coveredLoadW)} W
                  </p>
                  {proposal.skipped.length > 0 && (
                    <p className={styles.note}>
                      Saltate:{" "}
                      {proposal.skipped
                        .map((s) => `${s.roomLabel} (${s.reason})`)
                        .join(", ")}
                    </p>
                  )}
                  {applied ? (
                    <p className={styles.status}>{applied}</p>
                  ) : (
                    <div className={styles.actions}>
                      <button
                        type="button"
                        className="bottone pieno"
                        disabled={
                          readOnly ||
                          (!proposal.items.length &&
                            !(proposal.ductedMachines ?? []).length)
                        }
                        onClick={createDrafts}
                      >
                        Crea bozze in pianta
                      </button>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </FullscreenDialog>
    </>
  );
}
