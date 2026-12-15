import type { Project } from "@/schemas/project";

/**
 * Alternative dentro lo stesso progetto (nessuna vista «completa» se esistono
 * scenari: l'attivo è sempre uno di essi).
 *
 * Il filtro è SOLO in lettura: `scenarioProject` restituisce una copia
 * shallow filtrata e non muta mai l'originale. Store, commit e ricalcoli
 * lavorano sempre sul progetto completo, così gli apparecchi dell'altra
 * alternativa non si perdono mai. Gli impianti con `scenarioId` assente
 * (undefined) sono legacy: alla prima creazione sono promossi ad
 * «Alternativa 1» e al caricamento (`normalizeScenarioCategories`) sono
 * assegnati alla prima alternativa; finché non avviene, restano visibili
 * in ogni scenario. `scenarioId: null` è la scelta esplicita «Nessuno
 * (sempre visibile)»: condiviso in ogni scenario, mai migrato.
 *
 * POOL LEGACY ORFANI (decisione esplicita, non un buco del filtro): gli
 * elementi senza un aggancio risolvibile restano visibili in OGNI scenario,
 * anche in uno scenario appena creato — che quindi non è vuoto rispetto a
 * loro. Casi: hvacSystem senza installationId risolvibile, radiator/
 * fanCoil senza installationId, airTerminal libero (senza installationId,
 * systemId né pendingSystemId), hydronicSystem senza agganci risolvibili,
 * plenum senza systemId. Non vengono materializzati in impianti fittizi:
 * restano pool legacy finché un'operazione esplicita li aggancia.
 */
export function scenarioProject(
  project: Project,
  scenarioId: string | null,
): Project {
  if (!scenarioId) return project;
  if (!project.scenarios.some((s) => s.id === scenarioId)) return project;
  const active = scenarioId;

  const installations = project.installations.filter(
    (item) =>
      item.scenarioId === active ||
      ((item.scenarioId === undefined || item.scenarioId === null) &&
        !item.scenarioExclusions?.includes(active)),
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
  const floorHeatingSystems = (project.floorHeatingSystems ?? []).filter(
    (row) => keptInstallationIds.has(row.installationId),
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

  // Come i ventilconvettori: seguono l'impianto; uno scenarioId proprio
  // esplicito li esclude dalle altre alternative anche se l'impianto è condiviso.
  const wallControls = (project.wallControls ?? []).filter((control) => {
    if (
      allInstallationIds.has(control.installationId) &&
      !keptInstallationIds.has(control.installationId)
    )
      return false;
    if (control.scenarioId != null)
      return control.scenarioId === active;
    return !control.scenarioExclusions?.includes(active);
  });

  const plenums = project.plenums.filter(
    (pl) => !pl.systemId || keptSystemIds.has(pl.systemId),
  );
  const ducts = project.ducts?.filter((d) => keptSystemIds.has(d.systemId));

  const draftVisible = (draft: {
    scenarioId?: string | null;
    scenarioExclusions?: string[];
  }) =>
    draft.scenarioId === active ||
    ((draft.scenarioId === undefined || draft.scenarioId === null) &&
      !draft.scenarioExclusions?.includes(active));

  return {
    ...project,
    installations,
    hvacSystems,
    radiators,
    fanCoils,
    floorHeatingSystems,
    wallControls,
    airTerminals,
    hydronicSystems,
    plenums,
    ducts,
    equipmentDrafts: project.equipmentDrafts?.filter((d) => draftVisible(d)),
    heatPumpDrafts: project.heatPumpDrafts?.filter((d) => draftVisible(d)),
    ductedDrafts: project.ductedDrafts?.filter(
      (d) => draftVisible(d) || keptInstallationIds.has(d.installationId),
    ),
    rooms: project.rooms.map((room) => ({
      ...room,
      systemType:
        hvacSystems.find((s) => s.roomIds.includes(room.id))?.type ??
        (radiators.some((d) => d.roomId === room.id)
          ? "radiator"
          : floorHeatingSystems.some((row) => row.roomId === room.id)
            ? "floorHeating"
            : (fanCoils ?? []).some((d) => d.roomId === room.id)
              ? "fanCoil"
            : (installations.find((i) => i.roomIds.includes(room.id))?.type ??
              "none")),
    })),
  };
}

type ScenarioScoped = {
  scenarioId?: string | null;
  scenarioExclusions?: string[];
};

/** Assegna un elemento ancora legacy (nessuno `scenarioId`) allo scenario dato. */
function assignLegacyToScenario<T extends ScenarioScoped>(
  item: T,
  scenarioId: string,
): T {
  if (item.scenarioId !== undefined) return item;
  const next = { ...item, scenarioId };
  if (next.scenarioExclusions) {
    const filtered = next.scenarioExclusions.filter(
      (id) => id !== scenarioId,
    );
    if (filtered.length) next.scenarioExclusions = filtered;
    else delete next.scenarioExclusions;
  }
  return next;
}

export function createScenario(project: Project, label: string): Project {
  const trimmed = label.trim();
  if (!trimmed) throw new Error("Il nome dello scenario è obbligatorio.");
  if (project.scenarios.length >= 20)
    throw new Error("Al massimo 20 scenari per progetto.");
  const id = crypto.randomUUID();
  const withExclusion = <T extends { scenarioExclusions?: string[] }>(
    item: T,
  ): T => {
    const deduped = [...new Set(item.scenarioExclusions ?? [])];
    // Deduplica sempre; aggiungi il nuovo scenario solo se <20 (max schema),
    // così dati legacy sporchi non sforano mai il limite.
    if (deduped.includes(id) || deduped.length >= 20)
      return deduped.length === item.scenarioExclusions?.length
        ? item
        : { ...item, scenarioExclusions: deduped };
    return { ...item, scenarioExclusions: [...deduped, id] };
  };
  // Transizione 0→1: gli impianti/draft legacy diventano «Alternativa 1»,
  // così il nuovo scenario nasce vuoto e le alternative sono sempre ≥2.
  // Chi ha già uno `scenarioId` esplicito resta invariato.
  let base = project;
  let scenarios = project.scenarios;
  if (project.scenarios.length === 0) {
    const firstId = crypto.randomUUID();
    scenarios = [{ id: firstId, label: "Alternativa 1" }];
    base = {
      ...project,
      installations: project.installations.map((item) =>
        assignLegacyToScenario(item, firstId),
      ),
      equipmentDrafts: project.equipmentDrafts?.map((item) =>
        assignLegacyToScenario(item, firstId),
      ),
      heatPumpDrafts: project.heatPumpDrafts?.map((item) =>
        assignLegacyToScenario(item, firstId),
      ),
      ductedDrafts: project.ductedDrafts?.map((item) =>
        assignLegacyToScenario(item, firstId),
      ),
      wallControls: project.wallControls?.map((item) =>
        assignLegacyToScenario(item, firstId),
      ),
    };
  }
  return {
    ...base,
    scenarios: [...scenarios, { id, label: trimmed }],
    activeScenarioId: id,
    installations: base.installations.map(withExclusion),
    equipmentDrafts: base.equipmentDrafts?.map(withExclusion),
    heatPumpDrafts: base.heatPumpDrafts?.map(withExclusion),
    ductedDrafts: base.ductedDrafts?.map(withExclusion),
  };
}

/**
 * Migrazione al caricamento (idempotente): con scenari presenti l'attivo non
 * è mai null/ignoto (finale risolvibile, altrimenti il primo) e gli impianti/
 * draft con `scenarioId` assente (legacy, non il null esplicito «Nessuno»)
 * sono assegnati alla prima alternativa, ripulendo l'esclusione verso di
 * essa. Senza scenari il progetto è invariato.
 */
export function normalizeScenarioCategories(project: Project): Project {
  if (project.scenarios.length === 0) return project;
  const firstId = project.scenarios[0].id;
  const resolvable = (scenarioId: string | null | undefined) =>
    !!scenarioId &&
    project.scenarios.some((scenario) => scenario.id === scenarioId);
  const activeScenarioId = resolvable(project.activeScenarioId)
    ? project.activeScenarioId
    : resolvable(project.finalScenarioId)
      ? project.finalScenarioId
      : firstId;
  return {
    ...project,
    activeScenarioId,
    installations: project.installations.map((item) =>
      assignLegacyToScenario(item, firstId),
    ),
    equipmentDrafts: project.equipmentDrafts?.map((item) =>
      assignLegacyToScenario(item, firstId),
    ),
    heatPumpDrafts: project.heatPumpDrafts?.map((item) =>
      assignLegacyToScenario(item, firstId),
    ),
    ductedDrafts: project.ductedDrafts?.map((item) =>
      assignLegacyToScenario(item, firstId),
    ),
    wallControls: project.wallControls?.map((item) =>
      assignLegacyToScenario(item, firstId),
    ),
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

/**
 * Unico punto di precedenza per il dossier: override > attivo > finale >
 * primo. Senza scenari resta null (progetto intero); con scenari il dossier
 * è sempre su una singola alternativa — un override null non ripristina più
 * la vista completa.
 */
export function resolveDossierScenarioId(
  project: Project,
  override?: string | null,
): string | null {
  if (override) {
    if (!project.scenarios.some((s) => s.id === override))
      throw new Error("Scenario inesistente.");
    return override;
  }
  if (project.scenarios.length === 0) return null;
  const resolvable = (scenarioId: string | null | undefined) =>
    !!scenarioId &&
    project.scenarios.some((s) => s.id === scenarioId)
      ? scenarioId
      : null;
  return (
    resolvable(project.activeScenarioId) ??
    resolvable(project.finalScenarioId) ??
    project.scenarios[0].id
  );
}

export function deleteScenario(project: Project, scenarioId: string): Project {
  const withoutScenario = <
    T extends { scenarioId?: string | null; scenarioExclusions?: string[] },
  >(
    item: T,
  ): T => {
    if (
      item.scenarioId !== scenarioId &&
      !item.scenarioExclusions?.includes(scenarioId)
    )
      return item;
    const next = { ...item };
    // Null esplicito (non campo assente): resta «sempre visibile» e la
    // normalizzazione non lo migra alla prima alternativa residua.
    if (next.scenarioId === scenarioId) next.scenarioId = null;
    if (next.scenarioExclusions) {
      const filtered = next.scenarioExclusions.filter(
        (id) => id !== scenarioId,
      );
      if (filtered.length) next.scenarioExclusions = filtered;
      else delete next.scenarioExclusions;
    }
    return next;
  };
  const remaining = project.scenarios.filter((s) => s.id !== scenarioId);
  const remainingIds = new Set(remaining.map((s) => s.id));
  const finalScenarioId =
    project.finalScenarioId && remainingIds.has(project.finalScenarioId)
      ? project.finalScenarioId
      : null;
  return {
    ...project,
    scenarios: remaining,
    // Mai null con scenari residui: finale risolvibile, altrimenti il primo.
    activeScenarioId: remaining.length
      ? project.activeScenarioId &&
        remainingIds.has(project.activeScenarioId)
        ? project.activeScenarioId
        : (finalScenarioId ?? remaining[0].id)
      : null,
    finalScenarioId,
    installations: project.installations.map(withoutScenario),
    equipmentDrafts: project.equipmentDrafts?.map(withoutScenario),
    heatPumpDrafts: project.heatPumpDrafts?.map(withoutScenario),
    ductedDrafts: project.ductedDrafts?.map(withoutScenario),
    wallControls: project.wallControls?.map(withoutScenario),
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
        const {
          scenarioId: _removed,
          scenarioExclusions: _excluded,
          ...rest
        } = item;
        // Null esplicito «sempre visibile», distinto dal legacy assente
        // che la normalizzazione migra ad Alternativa 1.
        return { ...rest, scenarioId: null };
      }
      const next = { ...item, scenarioId };
      if (next.scenarioExclusions) {
        const filtered = next.scenarioExclusions.filter(
          (id) => id !== scenarioId,
        );
        if (filtered.length) next.scenarioExclusions = filtered;
        else delete next.scenarioExclusions;
      }
      return next;
    }),
    // I comandi dell'impianto seguono la sua alternativa.
    wallControls: project.wallControls?.map((item) =>
      item.installationId === installationId
        ? { ...item, scenarioId }
        : item,
    ),
  };
}

/** Scenario da assegnare ai nuovi impianti, se uno è attivo e risolve. */
export function inheritableScenarioId(project: Project): string | undefined {
  const active = project.activeScenarioId;
  return active && project.scenarios.some((s) => s.id === active)
    ? active
    : undefined;
}
