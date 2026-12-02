import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseProject } from "@/services/project/format";
import { pointInPolygon } from "@/domain/geometry/primitives";
import { pdfQaFixture } from "../../../scripts/verification/pdf-fixture";
import { comfortFields } from "./comfort-fields";

it("uses real devices, reverses return flow and emits radiator convection only in heating", () => {
  const project = pdfQaFixture();
  const ductedTerminalIds = new Set(
    project.airTerminals
      .filter((terminal) => terminal.systemId)
      .map((terminal) => terminal.id),
  );
  const returnedTerminal = project.airTerminals.find(
    (terminal) => terminal.use === "return",
  )!;
  project.airTerminals.push({
    ...returnedTerminal,
    id: "standalone-return",
    systemId: null,
  });
  const cool = comfortFields(project, project.floors[0].id, "cool");
  const heat = comfortFields(project, project.floors[0].id, "heat");
  const ids = new Set(
    [
      ...project.airTerminals,
      ...project.radiators,
      ...(project.fanCoils ?? []),
      ...project.hvacSystems.flatMap((s) => s.indoorUnits),
    ].map((d) => d.id),
  );
  expect(cool.length).toBeGreaterThan(0);
  expect(cool.every((field) => !ductedTerminalIds.has(field.deviceId))).toBe(
    true,
  );
  expect(
    cool.every((f) => ids.has(f.deviceId) && f.kind !== "convection"),
  ).toBe(true);
  const radiator = project.radiators[0];
  expect(
    heat
      .filter((f) => f.deviceId === radiator.id)
      .every((f) => f.end[1] > f.start[1]),
  ).toBe(true);
  const returned = project.airTerminals.find(
    (terminal) => terminal.id === "standalone-return",
  )!;
  expect(cool.find((f) => f.deviceId === returned.id)?.end[1]).toBeCloseTo(
    returned.elevationM! - 0.01,
  );
});

it("rises in heating and sinks in cooling for real split, ceiling and wall outlets", () => {
  const project = pdfQaFixture();
  const house = parseProject(
    JSON.parse(readFileSync("tests/fixtures/realistic-home.hvacproj", "utf8")),
  );
  const split = house.hvacSystems.find((s) => s.type === "split")!;
  project.hvacSystems.push(split);
  project.rooms.push(...house.rooms);
  const supply = project.airTerminals.find(
    (terminal) => terminal.use === "supply",
  )!;
  project.airTerminals.push({
    ...supply,
    id: "standalone-supply",
    systemId: null,
  });
  project.fanCoils!.push({
    ...project.fanCoils![0],
    id: "ceiling-fan",
    mounting: "ceiling",
    elevationM: project.rooms.find((r) => r.id === project.fanCoils![0].roomId)!
      .heightM,
  });
  const floorId = project.floors[0].id;
  // Include the split on the fixture's active floor.
  split.indoorUnits.forEach((unit) => {
    unit.floorId = floorId;
  });
  const cool = comfortFields(project, floorId, "cool");
  const heat = comfortFields(project, floorId, "heat");
  const outlets = [
    ...project.airTerminals.filter((t) => t.use === "supply" && !t.systemId),
    ...project.fanCoils!,
    ...split.indoorUnits,
  ];
  for (const outlet of outlets) {
    const room = project.rooms.find((r) => r.id === outlet.roomId)!;
    const cooling = cool.filter((f) => f.deviceId === outlet.id);
    const heating = heat.filter((f) => f.deviceId === outlet.id);
    expect(cooling).toHaveLength(3);
    expect(heating).toHaveLength(3);
    // A pavimento o a parete il ventilconvettore soffia dalla griglia superiore:
    // l'aria sale un po' prima di piegarsi verso il basso.
    const topOutlet =
      project.fanCoils!.some((unit) => unit.id === outlet.id) &&
      (outlet as { mounting?: string }).mounting !== "ceiling";
    for (const field of cooling) {
      expect(field.end[1]).toBeLessThan(field.control[1]);
      if (topOutlet) {
        const unit = outlet as {
          elevationM: number;
          heightMm: number;
          depthMm?: number;
          position: { x: number; y: number };
          rotation: number;
        };
        expect(field.start[1]).toBeCloseTo(
          Math.min(unit.elevationM + unit.heightMm / 2000, room.heightM - 0.08),
          3,
        );
        expect(field.control[1]).toBeGreaterThan(field.start[1]);
        expect(field.end[1]).toBeLessThan(field.start[1]);
        // La mandata superiore esce dal bordo frontale della griglia, non dal
        // centro del corpo: lo stacco centrale (i = 1) non ha scostamento laterale.
        if (field === cooling[1]) {
          const forward = {
            x: -Math.sin(unit.rotation),
            y: Math.cos(unit.rotation),
          };
          const front = (unit.depthMm ?? 0) / 2000 / 2;
          expect(field.start[0]).toBeCloseTo(
            unit.position.x + forward.x * front,
            3,
          );
          expect(field.start[2]).toBeCloseTo(
            unit.position.y + forward.y * front,
            3,
          );
          expect(front).toBeGreaterThan(0.02);
        }
      } else expect(field.control[1]).toBeLessThan(field.start[1]);
      expect(field.end[1]).toBeGreaterThan(0);
    }
    for (const field of heating) {
      // A soffitto il getto caldo non attraversa il controsoffitto: si lancia
      // in ambiente (Coandă) e scende, invece di salire nel plenum.
      if ((outlet as { mounting?: string }).mounting === "ceiling") {
        expect(field.end[1]).toBeLessThan(field.control[1]);
        expect(field.control[1]).toBeLessThanOrEqual(field.start[1]);
        expect(field.end[1]).toBeLessThan(room.heightM);
      } else {
        expect(field.end[1]).toBeGreaterThan(field.control[1]);
        expect(field.control[1]).toBeGreaterThan(field.start[1]);
        expect(field.end[1]).toBeLessThan(room.heightM);
      }
    }
  }
  expect(heat.filter((f) => f.kind === "return")).toEqual(
    cool.filter((f) => f.kind === "return"),
  );
});

it("il getto a soffitto aderisce al piano (Coandă) e non attraversa i divisori", () => {
  const project = pdfQaFixture();
  const base = project.airTerminals.find((t) => t.use === "supply")!;
  project.airTerminals.push({
    ...base,
    id: "coanda",
    systemId: null,
    mounting: "ceiling",
  });
  const fields = comfortFields(project, project.floors[0].id, "cool").filter(
    (field) => field.deviceId === "coanda",
  );
  expect(fields).toHaveLength(3);
  const room = project.rooms.find((r) => r.id === base.roomId)!;
  for (const field of fields) {
    expect(field.coanda).toBe(true);
    // Aderisce al soffitto nel primo tratto (controllo a filo piano) e poi
    // scende verso l'ambiente, invece di restare appeso in avanti.
    expect(field.control[1]).toBeGreaterThan(field.end[1] + 0.8);
    expect(field.start[1] - field.end[1]).toBeGreaterThan(0.6);
    // La vena si ferma dentro il contorno della stanza.
    expect(
      pointInPolygon({ x: field.end[0], y: field.end[2] }, room.polygon),
    ).toBe(true);
  }
});

it("never blows air from a ducted fan coil body, even before vents are connected", async () => {
  const { fanCoilCatalog } = await import("@/domain/catalogs/fan-coils");
  const project = pdfQaFixture();
  const fcz = fanCoilCatalog.products.find((p) => p.family === "FCZ P")!;
  project.fanCoils!.push({
    ...project.fanCoils![0],
    id: "ducted-fan",
    productId: fcz.id,
    catalogVersion: fanCoilCatalog.version,
    sizePending: true,
  });
  const fields = comfortFields(project, project.floors[0].id, "cool");
  expect(fields.some((f) => f.deviceId === "ducted-fan")).toBe(false);
  expect(fields.some((f) => f.deviceId === project.fanCoils![0].id)).toBe(true);
});
