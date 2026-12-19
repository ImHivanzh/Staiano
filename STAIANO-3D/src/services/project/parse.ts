import {
  projectSchema,
  CURRENT_SCHEMA_VERSION,
  DEFAULT_CONTOTERMINO,
  DEFAULT_SEASONAL_ASSUMPTIONS,
  DEFAULT_THERMAL_BETA,
  type Project,
} from "@/schemas/project";
import { projectCodeFromId } from "@/domain/project-code";
import { normalizeCommentAnchors } from "@/domain/comments";
import { normalizeScenarioCategories } from "@/domain/scenarios";

// Retained original plan + raster preview can exceed the original 32 MB upload.
export const MAX_PROJECT_BYTES = 128 * 1024 * 1024;
/** Cap schema degli array di primo livello: verificati prima di ogni migrazione. */
const TOP_LEVEL_ARRAY_CAPS = {
  floors: 30,
  walls: 5000,
  rooms: 1000,
  scenarios: 20,
  comments: 500,
  installations: 2000,
  openings: 2000,
  hvacSystems: 1000,
  equipmentDrafts: 2000,
  heatPumpDrafts: 2000,
  ductedDrafts: 2000,
  plenums: 1000,
  pillars: 2000,
  solids: 5000,
  sketchLines: 20000,
  ducts: 5000,
  quoteLines: 5000,
  hydronicSystems: 1000,
  radiators: 2000,
  fanCoils: 2000,
  wallControls: 2000,
  floorHeatingSystems: 2000,
  lightingFixtures: 2000,
  airTerminals: 2000,
  sourceFilesMetadata: 100,
} as const;
function assertTopLevelArrayCaps(data: unknown) {
  if (typeof data !== "object" || data === null) return;
  const record = data as Record<string, unknown>;
  for (const [key, cap] of Object.entries(TOP_LEVEL_ARRAY_CAPS)) {
    const value = record[key];
    if (Array.isArray(value) && value.length > cap)
      throw new Error(
        `Progetto non valido: ${key} oltre il limite di ${cap} elementi.`,
      );
  }
}
/** v15 aggiunge le dichiarazioni Conto Termico: default espliciti, mai dedotti. */
function withContotermicoDefault(
  settings: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const base = settings ?? {};
  return {
    ...base,
    contotermico: base.contotermico ?? { ...DEFAULT_CONTOTERMINO },
  };
}
export function migrateProject(data: unknown): unknown {
  assertTopLevelArrayCaps(data);
  if (typeof data !== "object" || data === null || !("schemaVersion" in data))
    throw new Error("Formato progetto non riconosciuto.");
  const version = (data as { schemaVersion: unknown }).schemaVersion;
  if (typeof version !== "number" || version > CURRENT_SCHEMA_VERSION)
    throw new Error(
      "Versione progetto non supportata. Aggiornare l'applicazione.",
    );
  if (version === 0) {
    const old = data as Record<string, unknown>;
    // v0 stored the same geometry; v1 introduced separate supply/return counts.
    return migrateProject({
      ...old,
      schemaVersion: 1,
      rooms: Array.isArray(old.rooms)
        ? old.rooms.map((r: Record<string, unknown>) => ({
            ...r,
            supplyPoints: r.supplyPoints ?? 1,
            returnPoints: r.returnPoints ?? 1,
          }))
        : old.rooms,
    });
  }
  if (version === 1) {
    const old = data as Record<string, unknown>;
    return migrateProject({
      ...old,
      schemaVersion: 2,
      airTerminals: Array.isArray(old.airTerminals)
        ? old.airTerminals.map((item: Record<string, unknown>) => ({
            ...item,
            systemId: item.systemId ?? null,
            mounting: item.mounting ?? "unknown",
            shape: item.shape ?? "unknown",
            elevationM: item.elevationM ?? null,
            operatingPointIndex: item.operatingPointIndex ?? null,
            noiseUpperBoundDbA: item.noiseUpperBoundDbA ?? null,
            noiseLabel:
              item.noiseLabel ??
              (item.noiseDbA == null
                ? "Dato non disponibile"
                : String(item.noiseDbA)),
            pressureDropPa: item.pressureDropPa ?? null,
            throwM: item.throwM ?? null,
            openingMm: item.openingMm ?? null,
            pointIndex: item.pointIndex ?? null,
            unitIndex: item.unitIndex ?? null,
            legacyUnverified: true,
          }))
        : [],
    });
  }
  if (version === 2) {
    const old = data as Record<string, unknown>;
    const asArray = (v: unknown) => (Array.isArray(v) ? v : []);
    // Additive only: v3 readers fill the same defaults, so rollback is key
    // removal and no v2 information is altered or dropped.
    return migrateProject({
      ...old,
      schemaVersion: 3,
      floors: asArray(old.floors).map((f: Record<string, unknown>) => ({
        ...f,
        importAnalysis: f.importAnalysis ?? null,
      })),
      walls: asArray(old.walls).map((w: Record<string, unknown>) => ({
        ...w,
        locked: w.locked ?? false,
      })),
      rooms: asArray(old.rooms).map((r: Record<string, unknown>) => ({
        ...r,
        usage: r.usage ?? "",
      })),
      hvacSystems: asArray(old.hvacSystems).map(
        (s: Record<string, unknown>) => ({
          ...s,
          linearPlan: s.linearPlan ?? null,
          decisionOrigin: s.decisionOrigin ?? "confirmed",
          indoorUnits: asArray(s.indoorUnits).map(
            (u: Record<string, unknown>) => ({
              ...u,
              locked: u.locked ?? false,
            }),
          ),
        }),
      ),
      plenums: asArray(old.plenums),
      pillars: asArray(old.pillars),
      ducts: asArray(old.ducts),
      fanCoils: asArray(old.fanCoils),
      hydronicSystems: asArray(old.hydronicSystems),
      radiators: asArray(old.radiators).map((d: Record<string, unknown>) => ({
        ...d,
        locked: d.locked ?? false,
      })),
      airTerminals: asArray(old.airTerminals).map(
        (t: Record<string, unknown>) => ({
          ...t,
          locked: t.locked ?? false,
          decisionOrigin:
            t.decisionOrigin ?? (t.legacyUnverified ? "manual" : "calculated"),
          style: t.style ?? "",
          color: t.color ?? "",
          finish: t.finish ?? "",
          productCode: t.productCode ?? "",
          plenumId: t.plenumId ?? null,
        }),
      ),
      projectSettings: {
        ...((old.projectSettings as Record<string, unknown>) ?? {}),
        dimensionMode:
          (old.projectSettings as Record<string, unknown> | undefined)
            ?.dimensionMode ?? "internal",
      },
    });
  }
  if ([3, 4, 5, 6, 7, 8, 9, 10, 11].includes(version)) {
    const old = data as Record<string, unknown>;
    const settings = (old.projectSettings ?? {}) as Record<string, unknown>;
    return migrateProject({
      ...old,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      code:
        typeof old.code === "string" && old.code.trim()
          ? old.code
          : projectCodeFromId(
              typeof old.id === "string" ? old.id : "",
              typeof old.createdAt === "string" ? old.createdAt : undefined,
            ),
      projectSettings: withContotermicoDefault({
        ...settings,
        coefficientWm3: settings.coefficientWm3 ?? 35,
        externalWallThicknessM: settings.externalWallThicknessM ?? 0.3,
      }),
    });
  }
  if (version === 12) {
    // v13 aggiunge scenari, metodo termico beta e assunzioni stagionali:
    // solo valori di default, il comportamento convenzionale resta identico.
    const old = data as Record<string, unknown>;
    const settings = (old.projectSettings ?? {}) as Record<string, unknown>;
    return migrateProject({
      ...old,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      scenarios: Array.isArray(old.scenarios) ? old.scenarios : [],
      activeScenarioId: old.activeScenarioId ?? null,
      projectSettings: withContotermicoDefault({
        ...settings,
        thermalMethod: settings.thermalMethod ?? "conventional",
        thermalBeta: settings.thermalBeta ?? { ...DEFAULT_THERMAL_BETA },
        seasonalAssumptions:
          settings.seasonalAssumptions ?? { ...DEFAULT_SEASONAL_ASSUMPTIONS },
      }),
    });
  }
  if (version === 13) {
    // v14 aggiunge finalScenarioId (null = nessuno scenario finale).
    const old = data as Record<string, unknown>;
    const settings = old.projectSettings as
      | Record<string, unknown>
      | undefined;
    return migrateProject({
      ...old,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      finalScenarioId: old.finalScenarioId ?? null,
      projectSettings: withContotermicoDefault(settings),
    });
  }
  if (version === 14) {
    // v15 aggiunge le dichiarazioni Conto Termico 3.0 in projectSettings.
    const old = data as Record<string, unknown>;
    const settings = old.projectSettings as
      | Record<string, unknown>
      | undefined;
    return migrateProject({
      ...old,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      projectSettings: withContotermicoDefault(settings),
    });
  }
  if (version === 15) {
    // v16 aggiunge i comandi a parete con display: nessun comando nei file vecchi.
    // v18 generalizza systemId→systemIds: normalizzato alla sezione finale.
    const old = data as Record<string, unknown>;
    return migrateProject({
      ...old,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      wallControls: Array.isArray(old.wallControls) ? old.wallControls : [],
    });
  }
  if (version === 16) {
    // v17 aggiunge i sistemi a pavimento radiante: nessun sistema nei file vecchi.
    const old = data as Record<string, unknown>;
    return migrateProject({
      ...old,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      floorHeatingSystems: Array.isArray(old.floorHeatingSystems)
        ? old.floorHeatingSystems
        : [],
    });
  }
  if (version === 17) {
    // v18: comando a parete da systemId singolo a systemIds (sezione finale).
    return migrateProject({
      ...(data as Record<string, unknown>),
      schemaVersion: CURRENT_SCHEMA_VERSION,
    });
  }
  if (version !== CURRENT_SCHEMA_VERSION)
    throw new Error("Migration mancante per questa versione progetto.");
  const old = data as Record<string, unknown>;
  // v18: systemId legacy → systemIds (una sola volta, tutti i cammini).
  const normalized: Record<string, unknown> = Array.isArray(old.wallControls)
    ? {
        ...old,
        wallControls: old.wallControls.map((item) => {
          if (!item || typeof item !== "object") return item;
          const c = item as Record<string, unknown>;
          const { systemId, ...rest } = c;
          return {
            ...rest,
            systemIds: Array.isArray(c.systemIds)
              ? c.systemIds
              : typeof systemId === "string" && systemId
                ? [systemId]
                : [],
          };
        }),
      }
    : old;
  if (!Array.isArray(normalized.plenums) || !Array.isArray(normalized.airTerminals))
    return normalized;
  const terminals = normalized.airTerminals as Record<string, unknown>[];
  return {
    ...normalized,
    // Le scelte storiche passano al corpo già salvato; nessun plenum implicito.
    plenums: (normalized.plenums as Record<string, unknown>[]).map((plenum) => {
      if (!plenum || typeof plenum !== "object" || !plenum.attachmentId)
        return plenum;
      const options = terminals.find(
        (terminal) => terminal?.id === plenum.attachmentId,
      )?.commercialOptions as Record<string, string | undefined> | undefined;
      if (!options || typeof options !== "object") return plenum;
      return {
        ...plenum,
        model: plenum.model ?? options.plenumModelCode,
        material: plenum.material ?? options.plenumMaterial,
        shape: plenum.shape ?? options.plenumShape,
        connectionPosition:
          plenum.connectionPosition ?? options.connectionPosition,
        connectionNote: plenum.connectionNote ?? options.connectionNote,
      };
    }),
  };
}
export function parseProject(data: unknown): Project {
  const parsed = projectSchema.safeParse(migrateProject(data));
  if (!parsed.success)
    throw new Error(
      `Progetto non valido: ${parsed.error.issues[0]?.message ?? "schema errato"}.`,
    );
  // Idempotente e mai bloccante: le ancore orfane tornano al progetto e gli
  // impianti legacy senza scenario sono assegnati alla prima alternativa.
  return normalizeScenarioCategories(normalizeCommentAnchors(parsed.data));
}
export function decodeProject(text: string): Project {
  if (new TextEncoder().encode(text).byteLength > MAX_PROJECT_BYTES)
    throw new Error("Progetto troppo grande. Limite 128 MB.");
  return decodeProjectText(text);
}
export function decodeProjectBuffer(buffer: ArrayBuffer): Project {
  return decodeProjectBufferWithVersion(buffer).project;
}
/** Come `decodeProjectBuffer`, ma dice anche se il file andava migrato. */
export function decodeProjectBufferWithVersion(buffer: ArrayBuffer): {
  project: Project;
  migrated: boolean;
} {
  if (buffer.byteLength > MAX_PROJECT_BYTES)
    throw new Error("Progetto troppo grande. Limite 128 MB.");
  return decodeProjectTextWithVersion(new TextDecoder().decode(buffer));
}
function decodeProjectText(text: string): Project {
  return decodeProjectTextWithVersion(text).project;
}
function decodeProjectTextWithVersion(text: string): {
  project: Project;
  migrated: boolean;
} {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Il file non contiene un progetto JSON valido.");
  }
  const version =
    data && typeof data === "object" && "schemaVersion" in data
      ? (data as { schemaVersion?: unknown }).schemaVersion
      : undefined;
  return {
    project: parseProject(data),
    migrated: version !== CURRENT_SCHEMA_VERSION,
  };
}
