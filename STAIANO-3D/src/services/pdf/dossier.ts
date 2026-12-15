import type { Project } from "@/schemas/project";
import { projectSchema } from "@/schemas/project";
import { validateProject } from "@/domain/validation";
import {
  resolveDossierScenarioId,
  scenarioProject,
} from "@/domain/scenarios";
import { radiatorProductAtVersion } from "@/domain/catalogs/radiators";
import {
  resolveInstalledRadiatorFinish,
  isRadiatorFinishSupported,
} from "@/domain/catalogs/radiator-finishes";
import { airTerminalFamilyAtVersion } from "@/domain/catalogs/air-terminals";
import { compactTerminalDescription } from "@/domain/air-terminals/article-description";
import { terminalFinishSpecification } from "@/domain/air-terminals/finishes";
import {
  hvacProductAtVersion,
  hvacDischargeConnection,
} from "@/domain/catalogs/hvac";
import {
  fanCoilMaximumPoint,
  fanCoilProductAtVersion,
  fanCoilControlAtVersion,
  controllerBoardFor,
  fanCoilDefaultPanelType,
  fanCoilInstallationAccessories,
  fanCoilUnitCommercial,
} from "@/domain/catalogs/fan-coils";
import {
  heatPumpProductAtVersion,
  heatPumpCapacity,
} from "@/domain/catalogs/heat-pumps";
import type { z } from "zod";
import type { sourceMetadataSchema } from "@/domain/catalogs/radiator-schema";
import { deviceCodes } from "@/services/export/device-codes";
import { airTerminalModelDescription } from "@/domain/air-terminals/description";
import { systemLinearBalances } from "@/domain/air-terminals/linear-meters";
import {
  airTerminalFaceWidthMm,
  terminalFaceDimensions,
} from "@/domain/air-terminals/geometry";
import {
  splitCombinationAtVersion,
  splitIndoorAtVersion,
} from "@/domain/catalogs/splits";
import { vrvIndoorAtVersion, vrvOutdoorAtVersion } from "@/domain/catalogs/vrv";
import { hvacOutdoorDimensions } from "@/domain/air-conditioning/outdoor";
import { terminalDataQuality } from "@/domain/air-terminals/data-quality";
import {
  calculateEcoclimaBom,
  terminalDimensionsText,
} from "@/domain/air-terminals/commercial-bom";
import { designRadiantFloor } from "@/domain/thermal/radiant-floor";

export const TECHNICAL_NOTE =
  "Dimensionamento convenzionale preliminare: Q = volume netto x coefficiente termico scelto nel progetto (W/m³). Non sostituisce un calcolo delle dispersioni dell'edificio o un progetto esecutivo. Il fabbisogno indicato deve essere verificato da un tecnico qualificato prima dell’esecuzione dell’impianto. Il coefficiente scelto non determina automaticamente clima, involucro, ricambi d'aria, apporti solari e condizioni di esercizio. Potenze e portate provengono dai cataloghi indicati; verificare condizioni nominali, installazione e disponibilità commerciale prima dell'ordine. I prezzi di listino Ecoclima, quando riportati, sono separati dal dimensionamento tecnico.";
export const TECHNICAL_NOTE_BETA =
  "Dimensionamento secondo metodo UNI 12831 semplificato (beta): dispersioni per trasmissione attraverso pareti esterne, tetto e pavimento con le trasmittanze scelte nel progetto, più ventilazione convenzionale; i divisori fra ambienti climatizzati non contribuiscono e verso un ambiente escluso si applica la trasmittanza interna dichiarata. Il metodo non considera ponti termici, apporti solari né apporti interni: è una stima per dimensionamento preliminare e non sostituisce un calcolo UNI 12831 completo o un progetto esecutivo. Il fabbisogno indicato deve essere verificato da un tecnico qualificato prima dell’esecuzione dell’impianto. Potenze e portate provengono dai cataloghi indicati; verificare condizioni nominali, installazione e disponibilità commerciale prima dell'ordine. I prezzi di listino Ecoclima, quando riportati, sono separati dal dimensionamento tecnico.";
export function technicalNoteFor(project: Project): string {
  return project.projectSettings.thermalMethod === "uni12831-beta"
    ? TECHNICAL_NOTE_BETA
    : TECHNICAL_NOTE;
}
type Source = z.infer<typeof sourceMetadataSchema>;
const displayFormatter = new Intl.NumberFormat("it-IT", {
  maximumFractionDigits: 2,
});
const display = (value: number) => displayFormatter.format(value);
export type MaterialRow = {
  mappingKey: string;
  description: string;
  /** Descrizione compatta per Danea/Easyfatt (`ECOCLIMA EDLSB20-FB BOCCHETTA ...`). */
  compactDescription?: string;
  sku?: string;
  supplierCode?: string;
  /** Prezzo netto di listino del produttore, quando il catalogo lo pubblica. */
  listPriceEuro?: number;
  quantity: number;
  /** Unita di misura della quantita ordinabile (elementi, pezzi, kit, metri). */
  unit: string;
  /** Dimensioni pubblicate dal catalogo, in millimetri; vuoto quando assenti. */
  dimensions?: string;
  details: string;
  codes: string[];
  locales: string[];
  roomQuantities: {
    room: string;
    quantity: number;
    pieces: number;
    codes: string[];
  }[];
  /** Apparecchi raggruppati dalla stessa riga. */
  pieces: number;
  /** Unita di `pieces` quando l'unita di ordine e diversa (radiatori: batterie ed elementi). */
  pieceUnit?: string;
};
export function buildDossier(
  project: Project,
  options?: { scenarioId?: string | null },
) {
  const parsed = projectSchema.parse(project);
  // Precedenza del dossier (override > attivo > finale > primo); un id
  // ignoto ricade sul default invece di propagare l'errore. Semantica API
  // documentata: scenarioId presente e null = progetto completo.
  const explicitNull =
    options !== undefined &&
    "scenarioId" in options &&
    options.scenarioId === null;
  let chosen: string | null;
  if (explicitNull) chosen = null;
  else {
    try {
      chosen = resolveDossierScenarioId(parsed, options?.scenarioId);
    } catch {
      chosen = resolveDossierScenarioId(parsed, undefined);
    }
  }
  const filtered = scenarioProject(parsed, chosen);
  // validateProject rifiltra sullo scenario attivo del progetto ricevuto:
  // deve coincidere con quello scelto, altrimenti i controlli vedrebbero
  // l'alternativa attiva invece di quella del dossier.
  const p = chosen ? { ...filtered, activeScenarioId: chosen } : filtered,
    codes = deviceCodes(p);
  const roomIdsByCode = new Map<string, string[]>();
  const assignRooms = (id: string, roomIds: string[]) => {
    const code = codes.get(id);
    if (code) roomIdsByCode.set(code, roomIds);
  };
  for (const system of p.hvacSystems) {
    assignRooms(system.id, system.roomIds);
    for (const unit of system.indoorUnits) assignRooms(unit.id, [unit.roomId]);
  }
  for (const system of p.hydronicSystems ?? [])
    assignRooms(system.id, system.roomIds);
  for (const row of p.floorHeatingSystems ?? [])
    assignRooms(row.id, [row.roomId]);
  for (const device of [
    ...p.radiators,
    ...p.airTerminals,
    ...(p.fanCoils ?? []),
  ])
    assignRooms(device.id, [device.roomId]);
  for (const plenum of p.plenums)
    assignRooms(plenum.id, plenum.roomId ? [plenum.roomId] : []);
  const localesByCode = new Map(
    [...roomIdsByCode].map(([code, roomIds]) => {
      const roomSet = new Set(roomIds);
      return [
        code,
        p.rooms.filter((room) => roomSet.has(room.id)).map((room) => room.name),
      ];
    }),
  );
  const sources = new Map<string, Source>(),
    unresolved: string[] = [];
  const addSource = (s: Source | undefined | null, description: string) => {
    if (s) sources.set(`${s.sha256}:${s.page}`, s);
    else unresolved.push(description);
  };
  const materialMap = new Map<string, MaterialRow>(),
    accessoryMap = new Map<string, MaterialRow>();
  const collect =
    (target: Map<string, MaterialRow>) =>
    (
      key: string,
      row: Omit<
        MaterialRow,
        | "quantity"
        | "codes"
        | "locales"
        | "pieces"
        | "roomQuantities"
        | "mappingKey"
      >,
      code: string,
      step = 1,
    ) => {
      const locales = localesByCode.get(code) ?? [];
      const room =
        locales.length > 1
          ? `Condivisi · ${locales.join(", ")}`
          : (locales[0] ?? "Non assegnato");
      const existing = target.get(key);
      if (existing) {
        existing.quantity += step;
        existing.pieces++;
        existing.codes.push(code);
        existing.locales = [...new Set([...existing.locales, ...locales])];
        const roomQuantity = existing.roomQuantities.find(
          (item) => item.room === room,
        );
        if (roomQuantity) {
          roomQuantity.quantity += step;
          roomQuantity.pieces++;
          roomQuantity.codes.push(code);
        } else
          existing.roomQuantities.push({
            room,
            quantity: step,
            pieces: 1,
            codes: [code],
          });
      } else
        target.set(key, {
          ...row,
          mappingKey:
            key.startsWith("rad:") || key.startsWith("fan-coil:")
              ? key.split(":").slice(0, 2).join(":")
              : key,
          quantity: step,
          pieces: 1,
          codes: [code],
          locales,
          roomQuantities: [{ room, quantity: step, pieces: 1, codes: [code] }],
        });
    };
  const material = collect(materialMap),
    accessoryMaterial = collect(accessoryMap);
  for (const d of p.radiators) {
    const product = radiatorProductAtVersion(d.productId, d.catalogVersion),
      code = codes.get(d.id)!,
      model = `${d.manufacturer} ${product?.model ?? d.family}`;
    addSource(
      product?.sourceMetadata,
      `${code}: catalogo radiatori ${d.catalogVersion} non disponibile`,
    );
    const sectional = product?.construction !== "fixed";
    material(
      `rad:${d.productId}:${d.elements}:${d.deltaTK}`,
      {
        description: model,
        ...(product?.code ? { supplierCode: product.code } : {}),
        unit: sectional ? "elementi" : "pezzi",
        ...(sectional ? { pieceUnit: "batterie" } : {}),
        dimensions: `${display(d.widthMm)} x ${display(d.heightMm)} x ${display(d.depthMm)} mm`,
        details: `${sectional ? `Batteria da ${d.elements} elementi; ` : ""}DT ${display(d.deltaTK)} K; ${display(d.outputW)} W`,
      },
      code,
      sectional ? d.elements : 1,
    );
    const accessory = (
      key: string,
      description: string,
      unit: string,
      details: string,
    ) =>
      accessoryMaterial(
        `rad-accessorio:${key}:${d.productId}`,
        { description, unit, details },
        code,
      );
    accessory(
      "staffe",
      `Staffe di sostegno ${model}`,
      "kit",
      "Fissaggio a muro: numero di staffe e inclusione nella confezione da verificare sul catalogo del produttore.",
    );
    for (const { role, noun, unit } of [
      { role: "valve", noun: "Valvola", unit: "pezzi" },
      {
        role: "lockshield",
        noun: "Detentore",
        unit: "pezzi",
      },
      {
        role: "pipeCover",
        noun: "Kit copritubo",
        unit: "kit",
      },
    ] as const) {
      const finish = resolveInstalledRadiatorFinish(d, role);
      const documented =
        finish &&
        isRadiatorFinishSupported(d.manufacturer, d.family, role, finish.id);
      accessory(
        `${role}:${finish?.id ?? "non-documentata"}`,
        `${noun} ${model}`,
        unit,
        finish
          ? `Finitura ${finish.label}${finish.ralCode ? `, RAL ${finish.ralCode}` : ""}; ${!finish.sourceUrl ? "finitura generica" : documented ? "scelta grafica separata dalla vendita" : "in tinta corpo, disponibilità della finitura accessorio da verificare"}, codice articolo da verificare sul listino del produttore.`
          : "Finitura non documentata per questo modello; disponibilita e codice articolo da verificare sul catalogo del produttore.",
      );
    }
  }
  const commercialBom = calculateEcoclimaBom(p);
  // Un terminale compare in una sola riga di listino: indice per id invece di
  // scandire tutte le righe per ogni bocchetta.
  const commercialLineByTerminal = new Map<
    string,
    (typeof commercialBom.lines)[number]
  >();
  for (const line of commercialBom.lines)
    if (line.kind === "terminal")
      for (const id of line.terminalIds)
        if (!commercialLineByTerminal.has(id))
          commercialLineByTerminal.set(id, line);
  for (const d of p.airTerminals) {
    const family = airTerminalFamilyAtVersion(d.family, d.catalogVersion);
    addSource(
      family?.sourceMetadata,
      `${codes.get(d.id)}: catalogo terminali ${d.catalogVersion} non disponibile`,
    );
    const catalogue = terminalDimensionsText(d);
    const variant = family?.variants.find((item) => item.id === d.productId);
    const nominalFace =
      family &&
      variant &&
      !d.manualDimensions &&
      terminalFaceDimensions(family, variant).nominal;
    const commercial = commercialLineByTerminal.get(d.id);
    material(
      `air:${d.productId}:${airTerminalFaceWidthMm(d)}:${d.heightMm}:${d.use}:${d.availableAirflowM3h}:${d.color}:${d.commercialOptions?.profileCode ?? ""}:${commercial?.sku ?? ""}:${d.family === "EGA6" && /push/i.test(d.style) ? "push" : ""}`,
      {
        description: commercial?.sku
          ? commercial.label
          : `Ecoclima ${airTerminalModelDescription(family, d.productId, d.commercialOptions?.profileCode)} - ${d.use === "supply" ? "mandata" : "ripresa"}`,
        compactDescription:
          commercial?.description ??
          compactTerminalDescription({
            familyCode: d.family,
            familyName: family?.name,
            use: d.use,
            modelCode:
              d.commercialOptions?.profileCode ?? variant?.modelCode ?? null,
            slotCount: variant?.slotCount,
            slotWidthMm: variant?.slotWidthMm,
            lengthMm: family?.isLinearPerMeter ? d.widthMm : variant?.lengthMm,
            widthMm: variant?.widthMm,
            heightMm: variant?.heightMm,
            diameterMm: variant?.nominalDiameterMm,
            circular: family?.shape === "circle",
            color:
              d.color ||
              d.commercialOptions?.colorCode ||
              terminalFinishSpecification(d.family)?.standardFinish,
            push: d.family === "EGA6" && /push/i.test(d.style),
          }),
        ...(commercial?.sku ? { sku: commercial.sku } : {}),
        unit: "pezzi",
        dimensions: [
          catalogue,
          `${nominalFace ? "Dimensioni nominali" : "Fronte"} ${display(airTerminalFaceWidthMm(d))} x ${display(d.heightMm)} mm`,
          `Profondità ${d.depthMm === null ? "non pubblicata" : `${display(d.depthMm)} mm`}`,
        ]
          .filter((item): item is string => !!item)
          .join("; "),
        details: `${display(d.availableAirflowM3h)} m³/h per unità${commercial?.sku ? "" : "; codice articolo Ecoclima da verificare"}${d.family === "EGA6" && /push/i.test(d.style) ? "; Chiusura PUSH allo stesso prezzo della chiusura a vite" : ""}`,
      },
      codes.get(d.id)!,
    );
  }
  for (const line of commercialBom.lines) {
    if (
      line.kind === "terminal" ||
      line.kind === "machine-plenum" ||
      line.quantity === null ||
      line.quantity <= 0
    )
      continue;
    const code = codes.get(line.terminalIds[0]);
    if (!code) continue;
    accessoryMaterial(
      `ecoclima:${line.sku ?? line.id}:${line.dimensions ?? ""}`,
      {
        description: line.label,
        ...(line.sku ? { sku: line.sku } : {}),
        unit: "pezzi",
        dimensions: line.dimensions ?? undefined,
        details: line.reason ?? "Accessorio Ecoclima di catalogo.",
      },
      code,
      line.quantity,
    );
  }
  const commercialPlenumTerminals = new Set(
    commercialBom.lines
      .filter(
        (line) =>
          line.kind === "insulated-plenum" &&
          line.quantity !== null &&
          line.quantity > 0,
      )
      .flatMap((line) => line.terminalIds),
  );
  // Una macchina canalizzata non posizionata in pianta (anche eliminata in progetti
  // vecchi, che ne hanno lasciato l'impianto) non si ordina: fuori con i suoi plenum.
  const withoutMachine = new Set(
    p.hvacSystems
      .filter(
        (s) => s.type === "ducted" && !s.fanCoilId && !s.indoorUnits.length,
      )
      .map((s) => s.id),
  );
  for (const plenum of p.plenums) {
    if (plenum.systemId && withoutMachine.has(plenum.systemId)) continue;
    if (
      plenum.attachmentId &&
      commercialPlenumTerminals.has(plenum.attachmentId)
    )
      continue;
    material(
      `plenum:${plenum.model ?? ""}:${plenum.use}:${plenum.widthMm}:${plenum.heightMm}:${plenum.depthMm}`,
      {
        description: `Plenum di ${plenum.use === "supply" ? "mandata" : "ripresa"} ${plenum.model ?? "su misura"}`,
        unit: "pezzi",
        dimensions: `${plenum.widthMm} x ${plenum.heightMm} x ${plenum.depthMm} mm`,
        details:
          "Corpo fisico del progetto; codice articolo e prezzo da verificare.",
      },
      codes.get(plenum.id)!,
    );
  }
  for (const s of p.hvacSystems) {
    // La macchina è già nella riga del ventilconvettore; plenum, percorsi e
    // bilanci hanno sezioni dedicate nel PDF.
    if (s.fanCoilId || withoutMachine.has(s.id)) continue;
    const outdoorDimensions = hvacOutdoorDimensions(s);
    const product = hvacProductAtVersion(s.productId, s.catalogVersion);
    const combination =
      s.type === "split"
        ? splitCombinationAtVersion(s.productId, s.catalogVersion)
        : null;
    const vrvOutdoor =
      s.type === "vrv"
        ? vrvOutdoorAtVersion(s.productId, s.catalogVersion)
        : null;
    addSource(
      product?.sourceMetadata ??
        vrvOutdoor?.sourceMetadata ??
        combination?.sourceMetadata,
      `${codes.get(s.id)}: catalogo HVAC ${s.catalogVersion} non disponibile`,
    );
    const inletSource =
      s.type === "ducted" && !s.genericMachine
        ? hvacDischargeConnection(product)?.sourceMetadata
        : null;
    if (inletSource) addSource(inletSource, "");
    combination?.secondarySourceMetadata.forEach((source) =>
      addSource(source, ""),
    );
    if (outdoorDimensions?.sourceMetadata)
      addSource(outdoorDimensions.sourceMetadata, "");
    material(
      `hvac:${s.productId}`,
      {
        description: `${s.manufacturer} ${s.genericMachine?.model ?? (vrvOutdoor ? vrvOutdoor.model : combination ? combination.outdoorModel : (product?.indoorModel ?? s.productId))}`,
        // Il modello del produttore è il «codice prodotto fornitore» del gestionale; le unità interne hanno righe proprie.
        ...((s.genericMachine?.model ??
        vrvOutdoor?.model ??
        combination?.outdoorModel ??
        product?.outdoorModel)
          ? {
              supplierCode: (s.genericMachine?.model ??
                vrvOutdoor?.model ??
                combination?.outdoorModel ??
                product?.outdoorModel)!,
            }
          : {}),
        unit: "sistemi",
        dimensions: s.outdoorUnit
          ? `Unità esterna L × H × P: ${s.outdoorUnit.widthMm} × ${s.outdoorUnit.heightMm} × ${s.outdoorUnit.depthMm} mm`
          : undefined,
        details: `Unità esterna: ${product?.outdoorModel ?? vrvOutdoor?.model ?? combination?.outdoorModel ?? "non dichiarata"}; ${s.type === "ducted" ? "canalizzato" : s.type === "vrv" ? "VRV/VRF" : (combination?.mode ?? "split")}; ${s.capacityW === null ? "potenza non dichiarata" : `${s.capacityW} W`}${s.airflowM3h !== null ? `; ${s.airflowM3h} m³/h massimi` : ""}${s.genericMachine ? "; dati inseriti dall’operatore" : ""}${s.outdoorUnit && outdoorDimensions && outdoorDimensions.dimensionStatus !== "published" ? "; ingombro esterno indicativo, misure e distanze di servizio da verificare sul disegno del produttore" : ""}`,
      },
      codes.get(s.id)!,
    );
    for (const d of s.indoorUnits) {
      const indoor = hvacProductAtVersion(d.productId, d.catalogVersion);
      const splitIndoor = splitIndoorAtVersion(d.productId, d.catalogVersion);
      const vrvIndoor = vrvIndoorAtVersion(d.productId, d.catalogVersion);
      addSource(
        indoor?.sourceMetadata ??
          vrvIndoor?.sourceMetadata ??
          splitIndoor?.sourceMetadata,
        `${codes.get(d.id)}: fonte unità interna non disponibile`,
      );
      material(
        `indoor:${d.productId}`,
        {
          description: `${s.manufacturer} ${indoor?.indoorModel ?? vrvIndoor?.model ?? splitIndoor?.model ?? d.productId} - unità interna`,
          ...((indoor?.indoorModel ?? vrvIndoor?.model ?? splitIndoor?.model)
            ? {
                supplierCode:
                  indoor?.indoorModel ?? vrvIndoor?.model ?? splitIndoor?.model,
              }
            : {}),
          unit: "pezzi",
          dimensions: `${d.widthMm} x ${d.heightMm} x ${d.depthMm} mm`,
          details: `Inclusa nel sistema ${codes.get(s.id)}`,
        },
        codes.get(d.id)!,
      );
    }
  }
  for (const unit of p.fanCoils ?? []) {
    const product = fanCoilProductAtVersion(
      unit.productId,
      unit.catalogVersion,
    );
    const point = product && fanCoilMaximumPoint(product).point;
    const control = unit.controllerId
      ? fanCoilControlAtVersion(unit.controllerId, unit.catalogVersion)
      : null;
    const unitCommercial = product
      ? fanCoilUnitCommercial(product, control)
      : {};
    const code = codes.get(unit.id)!;
    addSource(
      product?.sourceMetadata,
      `${code}: catalogo ventilconvettori ${unit.catalogVersion} non disponibile`,
    );
    if (unit.mounting === "ceiling" && product?.ceilingInstallation)
      addSource(product.ceilingInstallation.sourceMetadata, "");
    // Taglia non ancora scelta: il modello salvato è solo un ingombro provvisorio, non si ordina.
    if (unit.sizePending) {
      material(
        `fan-coil-pending:${unit.id}`,
        {
          description: `${product ? `${product.manufacturer} ${product.family}` : "Ventilconvettore canalizzato"} · taglia da scegliere`,
          unit: "pezzi",
          details:
            "Taglia da scegliere dopo il collegamento delle bocchette; modello, potenze e accessori non ancora definiti.",
        },
        code,
      );
    } else {
      material(
        `fan-coil:${unit.id}`,
        {
          description: product
            ? `${product.manufacturer} ${product.family} ${product.model}`
            : unit.productId,
          ...(product?.model
            ? { supplierCode: unitCommercial.code ?? product.model }
            : {}),
          ...(unitCommercial.priceEuro
            ? { listPriceEuro: unitCommercial.priceEuro }
            : {}),
          unit: "pezzi",
          dimensions: `${unit.widthMm} x ${unit.heightMm} x ${unit.depthMm} mm`,
          details: `${unit.mounting === "wall" ? "parete" : "soffitto"}${unitCommercial.code ? `; codice ${unitCommercial.code}${unitCommercial.priceEuro ? `, prezzo di listino ${unitCommercial.priceEuro} € netto` : ""}${unitCommercial.variant ? `, ${unitCommercial.variant}` : " (attacchi a sinistra; a destra + BB0646II; cassaforma e pannello esclusi)"}` : ""}; ${point ? `${display(point.coolingW)} W freddo / ${display(point.heatingW)} W caldo; ${point.label}` : "punto operativo non verificabile"}; geometria 3D orientativa: corpo e griglie schematici; verificare attacchi e spazi di manutenzione sulla scheda ufficiale${unit.mounting === "ceiling" && product?.ceilingInstallation ? `; ${product.ceilingInstallation.note}` : ""}`,
        },
        code,
      );
      if (product)
        for (const accessory of fanCoilInstallationAccessories(
          product,
          unit.mounting,
          unit.panelType ?? fanCoilDefaultPanelType(product, unit.mounting),
          unit.coverType,
          {
            telescopicDuct: unit.telescopicDuct,
            grilleColor: unit.grilleColor,
            removed: unit.accessoriesOff,
            control: control ?? null,
          },
        ))
          accessoryMaterial(
            `fan-coil-accessory:${unit.id}:${accessory.code || accessory.description}`,
            {
              description: accessory.description,
              ...(accessory.code ? { supplierCode: accessory.code } : {}),
              ...(accessory.priceEuro
                ? { listPriceEuro: accessory.priceEuro }
                : {}),
              unit: "pezzi",
              details: accessory.code
                ? [
                    `Codice produttore ${accessory.code}`,
                    accessory.sizes,
                    accessory.priceEuro
                      ? `prezzo di listino ${accessory.priceEuro} € netto`
                      : "prezzo non presente nei dati di catalogo",
                    "accessorio da ordinare separatamente",
                  ]
                    .filter(Boolean)
                    .join("; ")
                : "Pannello previsto dal manuale per la configurazione a griglie; da realizzare in cantiere, senza codice o prezzo di listino.",
            },
            code,
          );
    }
    if (unit.controllerId) {
      addSource(
        control?.sourceMetadata,
        `${code}: comando ${unit.controllerId} non disponibile nella revisione ${unit.catalogVersion}`,
      );
      const expectedBoard =
        product && control ? controllerBoardFor(product, control) : null;
      material(
        `fan-coil-control:${unit.controllerId}:${unit.catalogVersion}:${unit.controllerBoard}`,
        {
          description: control
            ? `${control.manufacturer} ${control.series} ${control.model} - comando originale`
            : `Comando ${unit.controllerId}`,
          ...(control?.model ? { supplierCode: control.model } : {}),
          unit: "pezzi",
          details: `Associato a ${code}; scheda salvata ${unit.controllerBoard ?? "non scelta"}; ${expectedBoard && unit.controllerBoard === expectedBoard ? "abbinamento documentato" : "abbinamento da verificare"}`,
        },
        code,
      );
    }
  }
  for (const system of p.hydronicSystems ?? []) {
    const product = heatPumpProductAtVersion(
      system.productId,
      system.catalogVersion,
    );
    const point = product?.operatingPoints[system.operatingPointIndex];
    const capacity = point && heatPumpCapacity(point);
    addSource(
      product?.sourceMetadata,
      `${codes.get(system.id)}: catalogo pompe di calore ${system.catalogVersion} non disponibile`,
    );
    material(
      `hydronic:${system.productId}:${system.catalogVersion}:${system.operatingPointIndex}`,
      {
        description: product
          ? `${product.manufacturer} ${product.family} ${product.model} - pompa di calore`
          : system.productId,
        unit: "pezzi",
        dimensions: `${system.outdoorUnit.widthMm} x ${system.outdoorUnit.heightMm} x ${system.outdoorUnit.depthMm} mm`,
        details: `${point && capacity ? `${display(capacity.heatingW)} W caldo / ${display(capacity.coolingW)} W freddo; potenze ${capacity.basis}; ${point.label}` : "punto operativo non verificabile"}; ventilconvettori ${system.fanCoilIds.map((id) => codes.get(id) ?? id).join(", ") || "nessuno collegato"}`,
      },
      codes.get(system.id)!,
    );
  }
  for (const row of p.floorHeatingSystems ?? []) {
    const room = p.rooms.find((item) => item.id === row.roomId);
    if (!room || room.netAreaM2 <= 0 || room.designLoadW <= 0) continue;
    let design;
    try {
      design = designRadiantFloor({
        areaM2: room.netAreaM2,
        requiredPowerW: room.designLoadW,
        supplyTempC: row.supplyTempC,
        returnTempC: row.returnTempC,
        indoorTempC: row.indoorTempC,
        pipeToSurfaceResistanceM2KperW: row.pipeToSurfaceResistanceM2KperW,
        activeAreaFraction: row.activeAreaFraction,
        pipeSpacingMm: row.pipeSpacingMm,
        maxCircuitLengthM: row.maxCircuitLengthM,
        connectionLengthPerCircuitM: row.connectionLengthPerCircuitM,
        maxSurfaceTempC: row.maxSurfaceTempC,
      });
    } catch {
      continue;
    }
    const code = codes.get(row.id)!;
    material(
      `floor-heating:${row.roomId}:circuits`,
      {
        description: "Circuiti pavimento radiante",
        unit: "circuiti",
        details: `${room.name}: passo tubi ${display(design.pipeSpacingMm)} mm; lunghezza circuito ${display(design.circuitLengthM)} m`,
      },
      code,
      design.circuits,
    );
    material(
      `floor-heating:${row.roomId}:pipe`,
      {
        description: "Tubo pavimento radiante",
        unit: "metri",
        details: `${room.name}: passo tubi ${display(design.pipeSpacingMm)} mm; portata totale ${display(design.totalFlowLmin)} l/min; ${row.connectionLengthPerCircuitM ? `collegamenti al collettore ${display(row.connectionLengthPerCircuitM)} m per circuito` : "collegamenti al collettore non stimati"}`,
      },
      code,
      design.totalPipeLengthM,
    );
  }
  const openingIds = new Set(p.openings.map((opening) => opening.id));
  return {
    project: p,
    codes,
    sources: [...sources.values()],
    unresolved,
    dataQuality: p.airTerminals.map((terminal) => ({
      code: codes.get(terminal.id) ?? terminal.family,
      ...terminalDataQuality(p, terminal, commercialBom),
    })),
    materials: [...materialMap.values()],
    accessories: [...accessoryMap.values()],
    checks: validateProject(p).filter(
      (check) => !openingIds.has(check.openingId ?? check.entityId ?? ""),
    ),
    linearBalances: p.hvacSystems
      .filter((s) => s.type === "ducted")
      .flatMap((s) =>
        systemLinearBalances(p, s.id).map((b) => ({ ...b, systemId: s.id })),
      ),
    provisionalRooms: p.rooms.filter((r) => r.geometryStatus === "unresolved"),
    totals: p.rooms
      .filter((r) => r.geometryStatus === "closed")
      .reduce(
        (a, r) => ({
          areaM2: a.areaM2 + r.netAreaM2,
          volumeM3: a.volumeM3 + r.volumeM3,
          loadW: a.loadW + r.designLoadW,
        }),
        { areaM2: 0, volumeM3: 0, loadW: 0 },
      ),
  };
}
