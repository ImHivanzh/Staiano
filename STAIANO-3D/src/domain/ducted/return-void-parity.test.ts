import { expect, it } from "vitest";
import { guidedProjectFixture } from "../../../tests/guided-fixture";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import {
  addOperatorTerminal,
  editOperatorTerminal,
} from "@/domain/air-terminals/operator";
import { wallTerminalElevationM } from "@/domain/air-terminals/wall-level";
import { placeMachineOnPlan } from "./graphic-installation";
import { addMachinePlenum } from "./placement";
import { addTerminalPlenum } from "./attached-plenums";
import { ductRoute, generateDuctRoutes } from "./routes";
import { setWallDrywall } from "../geometry/drywall";

/**
 * Mandata e ripresa usano lo stesso algoritmo: il flessibile corre nel vuoto
 * sopra il controsoffitto e scende solo sul collare, anche per la bocchetta a
 * parete. Prima la stanza della bocchetta a parete era esclusa dal vuoto, e il
 * collare di catalogo usciva dal retro del corpo (dentro il muro): il tubo di
 * ripresa non aveva un percorso nel controsoffitto.
 */
function wallRoute(use: "supply" | "return", withCavity = true) {
  let p = guidedProjectFixture();
  p = { ...p, rooms: p.rooms.map((r) => ({ ...r, ceilingHeightM: 2.3 })) };
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  const systemId = p.hvacSystems[0].id;
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EBLS")!
    .variants.find((v) => v.id === "ecoclima-ebls-400x200")!;
  p = addOperatorTerminal(p, {
    familyCode: "EBLS",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === use),
    ),
    roomId: p.rooms[0].id,
    systemId,
    use,
    mounting: "wall",
    lengthMm: 400,
  } as Parameters<typeof addOperatorTerminal>[1]);
  // Stessa quota per mandata e ripresa: il confronto è sull'algoritmo.
  p = editOperatorTerminal(p, p.airTerminals[0].id, {
    elevationM: wallTerminalElevationM(
      p.rooms[0],
      p.airTerminals[0].heightMm,
      "high",
    ),
  });
  // Il plenum EBLS (faccia doppia upper/lateral) sta dietro il muro pieno:
  // senza controparete la guardia in routes.ts azzera la route (centro corpo
  // y=0.02 dentro il prisma da 300 mm, soglia 0.13, lato rear dopo la heal
  // upper→lateral). La parità mandata/ripresa nel vuoto si prova sul caso
  // legittimo: intercapedine di cartongesso dichiarata (600 mm, plenum nel
  // vano a y=0.67) e faccia superiore scelta dall'operatore — il default di
  // catalogo ora è lateral/rear, con approccio orizzontale al collare invece
  // della discesa verticale dal vuoto che questo test asserisce.
  if (withCavity)
    p = setWallDrywall(p, p.airTerminals[0].wallId!, {
      roomId: p.rooms[0].id,
      offsetM: 0.6,
    });
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  if (withCavity) {
    const terminalId = p.airTerminals[0].id;
    p = {
      ...p,
      plenums: p.plenums.map((plenum) =>
        plenum.attachmentId === terminalId ||
        plenum.directTerminalId === terminalId
          ? { ...plenum, connectionPosition: "upper" as const }
          : plenum,
      ),
    };
  }
  const machine = p.hvacSystems[0].indoorUnits[0];
  p = addMachinePlenum(p, machine.id);
  p = addMachinePlenum(p, machine.id);
  p = generateDuctRoutes(p, systemId);
  const duct = p.ducts!.find((d) => d.terminalId)!;
  return {
    route: ductRoute(p, duct),
    ceiling: p.rooms[0].ceilingHeightM!,
    terminal: p.airTerminals[0],
  };
}

it("il canale di ripresa corre nel vuoto come quello di mandata", () => {
  const supply = wallRoute("supply");
  const returned = wallRoute("return");
  for (const { route, ceiling } of [supply, returned]) {
    expect(route.length).toBeGreaterThan(1);
    // Tutto il tronco, tranne la discesa finale sul collare, sta sopra il pannello.
    expect(route.slice(0, -2).every((point) => point.elevationM > ceiling)).toBe(
      true,
    );
    // La discesa è verticale sul collare: ultimo tratto nello stesso punto in pianta.
    const end = route.at(-1)!;
    const penultimate = route.at(-2)!;
    expect(
      Math.hypot(end.x - penultimate.x, end.y - penultimate.y),
    ).toBeLessThan(1e-6);
  }
});

it("senza intercapedine il plenum dietro il muro pieno non ha percorso", () => {
  // Semantica voluta dalla guardia plenum-a-parete: stesso esito per mandata
  // e ripresa, invece del percorso inventato attraverso il vano della griglia.
  expect(wallRoute("supply", false).route).toHaveLength(0);
  expect(wallRoute("return", false).route).toHaveLength(0);
});

it("il percorso salvato va macchina→bocchetta anche in ripresa", () => {
  // Il 3D inverte le particelle della ripresa: la direzione dei punti salvati
  // deve restare macchina→bocchetta, o l'aria uscirebbe dalla griglia.
  const returned = wallRoute("return");
  const distance = (point: { x: number; y: number }) =>
    Math.hypot(
      point.x - returned.terminal.position.x,
      point.y - returned.terminal.position.y,
    );
  expect(distance(returned.route.at(-1)!)).toBeLessThan(
    distance(returned.route[0]),
  );
});
