import type { Project } from "@/schemas/project";

/**
 * Scenari A/B dentro lo stesso progetto.
 *
 * Il filtro è SOLO in lettura: `scenarioProject` restituisce una copia
 * shallow filtrata e non muta mai l'originale. Store, commit e ricalcoli
 * lavorano sempre sul progetto completo, così gli apparecchi dell'altro
 * scenario non si perdono mai. Gli impianti senza `scenarioId` sono legacy
 * e restano visibili in ogni scenario.
 */
export function scenarioProject(
  project: Project,
  scenarioId: string | null,
): Project {
  if (!scenarioId) return project;
  if (!project.scenarios.some((s) => s.id === scenarioId)) return project;
  const active = scenarioId;

  const installations = project.installations.filter(
    (item) => item.scenarioId === undefined || item.scenarioId === active,
  );
  const keptInstallationIds = new Set(installations.map((i) => i.id));
  const allInstallationIds = new Set(project.installations.map((i) => i.id));

  const hvacSystems = project.hvacSystems.filter((system) => {
    const resolved = system.installationId ?? `installation-${system.id}`;
    if (!allInstallationIds.has(resolved)) return true;
    return keptInstallationIds.has(resolved);
  });
  const keptSystemIds = new Set(hvacSystems.map((s) => s.id));

  const radiators = project.radiators.filter(
    (d) => !d.installationId || keptInstallationIds.has(d.installationId),
  );
  const fanCoils = project.fanCoils?.filter(
    (d) => !d.installationId || keptInstallationIds.has(d.installationId),
  );
  const keptDeviceIds = new Set([
    ...radiators.map((d) => d.id),
    ...(fanCoils ?? []).map((d) => d.id),
    ...hvacSystems.flatMap((s) => s.indoorUnits.map((u) => u.id)),
  ]);

  const airTerminals = project.airTerminals.filter((t) => {
    if (t.installationId) return keptInstallationIds.has(t.installationId);
    if (t.systemId) return keptSystemIds.has(t.systemId);
    if (t.pendingSystemId) return keptSystemIds.has(t.pendingSystemId);
    return true;
  });

  const allDeviceIds = new Set([
    ...project.radiators.map((d) => d.id),
    ...(project.fanCoils ?? []).map((d) => d.id),
    ...project.hvacSystems.flatMap((s) => s.indoorUnits.map((u) => u.id)),
  ]);
  const hydronicSystems = project.hydronicSystems?.filter((system) => {
    // Agganci risolvibili: installationId, terminalId e fanCoilId presenti nel
    // progetto completo. Tenuto se installationId è tenuto oppure almeno un
    // aggancio punta a un apparecchio tenuto; escluso se tutti gli agganci
    // risolvibili sono fuori scenario; tenuto se nessun aggancio è risolvibile
    // (sistema legacy senza agganci validi).
    const anchors = [
      ...(system.installationId
        ? [
            {
              resolved: allInstallationIds.has(system.installationId),
              kept: keptInstallationIds.has(system.installationId),
            },
          ]
        : []),
      ...(system.terminalIds ?? []).map((id) => ({
        resolved: allDeviceIds.has(id),
        kept: keptDeviceIds.has(id),
      })),
      ...(system.fanCoilIds ?? []).map((id) => ({
        resolved: allDeviceIds.has(id),
        kept: keptDeviceIds.has(id),
      })),
    ];
    if (anchors.some((a) => a.kept)) return true;
    if (anchors.some((a) => a.resolved)) return false;
    return true;
  });

  const plenums = project.plenums.filter(
    (pl) => !pl.systemId || keptSystemIds.has(pl.systemId),
  );
  const ducts = project.ducts?.filter((d) => keptSystemIds.has(d.systemId));

  const draftVisible = (draftScenarioId: string | undefined) =>
    draftScenarioId === undefined || draftScenarioId === active;

  return {
    ...project,
    installations,
    hvacSystems,
    radiators,
    fanCoils,
    airTerminals,
    hydronicSystems,
    plenums,
    ducts,
    equipmentDrafts: project.equipmentDrafts?.filter((d) =>
      draftVisible(d.scenarioId),
    ),
    heatPumpDrafts: project.heatPumpDrafts?.filter((d) =>
      draftVisible(d.scenarioId),
    ),
    ductedDrafts: project.ductedDrafts?.filter(
      (d) =>
        draftVisible(d.scenarioId) || keptInstallationIds.has(d.installationId),
    ),
    rooms: project.rooms.map((room) => ({
      ...room,
      systemType:
        hvacSystems.find((s) => s.roomIds.includes(room.id))?.type ??
        (radiators.some((d) => d.roomId === room.id)
          ? "radiator"
          : (fanCoils ?? []).some((d) => d.roomId === room.id)
            ? "fanCoil"
            : (installations.find((i) => i.roomIds.includes(room.id))?.type ??
              "none")),
    })),
  };
}

export function createScenario(project: Project, label: string): Project {
  const trimmed = label.trim();
  if (!trimmed) throw new Error("Il nome dello scenario è obbligatorio.");
  if (project.scenarios.length >= 20)
    throw new Error("Al massimo 20 scenari per progetto.");
  return {
    ...project,
    scenarios: [
      ...project.scenarios,
      { id: crypto.randomUUID(), label: trimmed },
    ],
  };
}

export function renameScenario(
  project: Project,
  scenarioId: string,
  label: string,
): Project {
  const trimmed = label.trim();
  if (!trimmed) throw new Error("Il nome dello scenario è obbligatorio.");
  return {
    ...project,
    scenarios: project.scenarios.map((s) =>
      s.id === scenarioId ? { ...s, label: trimmed } : s,
    ),
  };
}

export function setFinalScenario(
  project: Project,
  scenarioId: string | null,
): Project {
  if (
    scenarioId !== null &&
    !project.scenarios.some((s) => s.id === scenarioId)
  )
    throw new Error("Scenario inesistente.");
  return { ...project, finalScenarioId: scenarioId };
}

/** Unico punto di precedenza per il dossier: override > finale > attivo > completo. */
export function resolveDossierScenarioId(
  project: Project,
  override?: string | null,
): string | null {
  if (override !== undefined) {
    if (override === null) return null;
    if (!project.scenarios.some((s) => s.id === override))
      throw new Error("Scenario inesistente.");
    return override;
  }
  const finalId =
    project.finalScenarioId &&
    project.scenarios.some((s) => s.id === project.finalScenarioId)
      ? project.finalScenarioId
      : null;
  if (finalId) return finalId;
  return project.activeScenarioId &&
    project.scenarios.some((s) => s.id === project.activeScenarioId)
    ? project.activeScenarioId
    : null;
}

export function deleteScenario(project: Project, scenarioId: string): Project {
  const withoutScenario = <T extends { scenarioId?: string }>(item: T): T => {
    if (item.scenarioId !== scenarioId) return item;
    const { scenarioId: _removed, ...rest } = item;
    return rest as T;
  };
  return {
    ...project,
    scenarios: project.scenarios.filter((s) => s.id !== scenarioId),
    activeScenarioId:
      project.activeScenarioId === scenarioId ? null : project.activeScenarioId,
    finalScenarioId:
      project.finalScenarioId === scenarioId ? null : project.finalScenarioId,
    installations: project.installations.map(withoutScenario),
    equipmentDrafts: project.equipmentDrafts?.map(withoutScenario),
    heatPumpDrafts: project.heatPumpDrafts?.map(withoutScenario),
    ductedDrafts: project.ductedDrafts?.map(withoutScenario),
  };
}

export function assignInstallationScenario(
  project: Project,
  installationId: string,
  scenarioId: string | null,
): Project {
  if (
    scenarioId !== null &&
    !project.scenarios.some((s) => s.id === scenarioId)
  )
    throw new Error("Scenario inesistente.");
  return {
    ...project,
    installations: project.installations.map((item) => {
      if (item.id !== installationId) return item;
      if (scenarioId === null) {
        const { scenarioId: _removed, ...rest } = item;
        return rest;
      }
      return { ...item, scenarioId };
    }),
  };
}

/** Scenario da assegnare ai nuovi impianti, se uno è attivo e risolve. */
export function inheritableScenarioId(project: Project): string | undefined {
  const active = project.activeScenarioId;
  return active && project.scenarios.some((s) => s.id === active)
    ? active
    : undefined;
}
