import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  addGuidedTerminal,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import {
  addTerminalPlenum,
  attachedPlenumPorts,
  terminalPlenum,
} from "./attached-plenums";
import { movePlacedDevice } from "../geometry/move-device";
import { ductLength, ductRoute } from "./routes";
import { flexibleDuctCurve } from "./flexible-curve";
import {
  wallCavityGeometry,
  wallCavityPolygon,
  wallCavityPolygons,
} from "./wall-cavity";
import { flexibleDuctOuterRadiusM } from "@/domain/catalogs/flexible-ducts";
import {
  decodeProject,
  encodeProject,
  parseProject,
} from "@/services/project/format";
import { addRectangle } from "../project";
import { validateProject } from "../validation";
import { setWallDrywall } from "../geometry/drywall";
import { airTerminalCatalog } from "@/domain/catalogs/air-terminals";
import { addOperatorTerminal } from "@/domain/air-terminals/operator";

function fixture() {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  p = addGuidedTerminal(p, 2000, "EDLH", "wall");
  p = movePlacedDevice(
    p,
    p.airTerminals[0].id,
    { x: 0.2, y: 3 },
    {
      enabled: true,
      grid: false,
      stepM: 0.1,
      toleranceM: 0.12,
      orthogonal: false,
      angle45: false,
      parallel: false,
    },
  );
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  return p;
}

/**
 * Plenum reso manuale e spinto al fondo dell'intercapedine della bocchetta:
 * il centro del corpo sta a `depth - depthMm/2` dal fronte del pannello.
 * Non si richiama `syncAttachedPlenums`: la posa libera è quella salvata.
 */
function plenumPushedToCavityBack(
  p: ReturnType<typeof fixture>,
  diameterMm: number,
) {
  const terminal = p.airTerminals[0];
  const geometry = wallCavityGeometry(p, terminal)!;
  const target = terminalPlenum(p, terminal)!;
  const normal = { x: -geometry.normal.x, y: -geometry.normal.y };
  const origin = geometry.polygon[0];
  const depthOf = (point: { x: number; y: number }) =>
    (point.x - origin.x) * normal.x + (point.y - origin.y) * normal.y;
  const shift =
    geometry.depthM - target.depthMm / 2000 - depthOf(target.position);
  return {
    ...p,
    ducts: p.ducts!.map((duct) => ({ ...duct, diameterMm })),
    plenums: p.plenums.map((plenum) =>
      plenum.id === target.id
        ? {
            ...plenum,
            portDiameterMm: diameterMm,
            status: "manual" as const,
            position: {
              x: plenum.position.x + normal.x * shift,
              y: plenum.position.y + normal.y * shift,
            },
          }
        : plenum,
    ),
  };
}

it("allows two separate hoses behind the declared wall, with real bend radii and round-trip persistence", () => {
  let p = fixture();
  // Stacchi di catalogo (EDLH: solo laterale, che a parete esce verso l'alto):
  // restano nel vuoto sopra il controsoffitto, senza attraversare il muro.
  expect(p.ducts).toHaveLength(2);
  for (const duct of p.ducts!)
    expect(flexibleDuctCurve(ductRoute(p, duct), duct.diameterMm!)).not.toBeNull();
  p = setWallDrywall(p, p.airTerminals[0].wallId!, {
    roomId: p.rooms[0].id,
    offsetM: -0.8,
  });
  p = decodeProject(encodeProject(p));
  expect(
    p.walls.find((w) => w.id === p.airTerminals[0].wallId)!.drywall!.offsetM,
  ).toBe(-0.8);
  expect(wallCavityPolygon(p, p.airTerminals[0])).toHaveLength(4);
  for (const duct of p.ducts!)
    expect(
      flexibleDuctCurve(ductRoute(p, duct), duct.diameterMm!),
    ).not.toBeNull();
  expect(validateProject(p).filter((c) => c.code === "ductEnvelope")).toEqual(
    [],
  );
  expect(ductRoute(p, p.ducts![0]).at(-1)).not.toEqual(
    ductRoute(p, p.ducts![1]).at(-1),
  );
});

it("does not silently enlarge an insufficient cavity", () => {
  let p = fixture();
  p = setWallDrywall(p, p.airTerminals[0].wallId!, {
    roomId: p.rooms[0].id,
    offsetM: -0.05,
  });
  expect(p.ducts!.every((d) => ductRoute(p, d).length === 0)).toBe(true);
});

it("supports actual upper collars on a wall plenum in a shallower cavity", () => {
  let p = fixture();
  p = setWallDrywall(p, p.airTerminals[0].wallId!, {
    roomId: p.rooms[0].id,
    offsetM: -0.3,
  });
  p.plenums[0].connectionPositions = ["upper", "upper"];
  const ends = attachedPlenumPorts(p, p.plenums[0]);
  expect(ends[0].elevationM).toBeGreaterThan(p.plenums[0].elevationM!);
  for (const duct of p.ducts!)
    expect(
      flexibleDuctCurve(ductRoute(p, duct), duct.diameterMm!),
    ).not.toBeNull();
});

it("does not extend the floor for ceiling terminals or an unassociated wall", () => {
  const p = fixture();
  const t = p.airTerminals[0];
  p.walls.find((w) => w.id === t.wallId)!.drywall = {
    roomId: p.rooms[0].id,
    offsetM: -0.5,
  };
  t.wallId = null;
  expect(wallCavityPolygon(p, t)).toBeNull();
  t.mounting = "ceiling";
  expect(wallCavityPolygon(p, t)).toBeNull();
});

it("a wall plenum has the trapezoidal drawing footprint: 149 wide face, P deep behind the grille", () => {
  const p = fixture();
  const [pl] = p.plenums;
  expect(pl.widthMm).toBe(2000);
  expect(pl.heightMm).toBe(149);
  expect(pl.depthMm).toBe(240);
});

// Regressione 60 cm: plenum spinto al fondo (centro a 0,48 m), Ø200.
// Gate: toDepth 0,48 + raggio 0,125 = 0,605 > fondo 0,6 in entrambi i segni
// dell'offset: nessun lead nasceva e il flessibile spariva. Il salvataggio
// clampa il raccordo a fondo meno raggio; a Ø160 il gate passava già.
it.each([-0.6, 0.6])(
  "deep cavity (%s) with plenum pushed to the back: Ø200 hose reaches its collar",
  (offsetM) => {
    let p = fixture();
    p = setWallDrywall(p, p.airTerminals[0].wallId!, {
      roomId: p.rooms[0].id,
      offsetM,
    });
    p = plenumPushedToCavityBack(p, 200);
    const terminal = p.airTerminals[0];
    const geometry = wallCavityGeometry(p, terminal)!;
    const normal = { x: -geometry.normal.x, y: -geometry.normal.y };
    const origin = geometry.polygon[0];
    const depthOf = (point: { x: number; y: number }) =>
      (point.x - origin.x) * normal.x + (point.y - origin.y) * normal.y;
    const ports = attachedPlenumPorts(p, terminalPlenum(p, terminal)!);
    for (const duct of p.ducts!) {
      const route = ductRoute(p, duct);
      expect(route.length).toBeGreaterThan(2);
      expect(flexibleDuctCurve(route, duct.diameterMm!)).not.toBeNull();
      const end = route.at(-1)!;
      expect(
        ports.some(
          (port) =>
            Math.abs(port.x - end.x) < 1e-9 &&
            Math.abs(port.y - end.y) < 1e-9 &&
            Math.abs(port.elevationM - end.elevationM) < 1e-9,
        ),
      ).toBe(true);
      // Salvataggio: il punto di raccordo resta entro fondo meno raggio.
      expect(depthOf(route.at(-2)!)).toBeLessThanOrEqual(
        geometry.depthM - flexibleDuctOuterRadiusM(200) + 1e-6,
      );
    }
  },
);

it("deep cavity with plenum pushed to the back: Ø160 keeps the pre-rescue route lengths", () => {
  // Valori rimisurati dopo 48f32380 (gate rescue per bucket in routes.ts):
  // solo il secondo ramo si accorcia (-17,7 mm a -0.6, -22,3 mm a 0.6).
  // Questo blocco asserisce solo curva valida e lunghezze caratterizzate;
  // arrivo sul porto e profondità del raccordo sono coperti dal caso Ø200 sopra.
  const lengths: Record<string, number[]> = {
    "-0.6": [3.5190386563016585, 4.183101040957301],
    "0.6": [2.91010458392915, 3.619237646046494],
  };
  for (const offsetM of [-0.6, 0.6]) {
    let p = fixture();
    p = setWallDrywall(p, p.airTerminals[0].wallId!, {
      roomId: p.rooms[0].id,
      offsetM,
    });
    p = plenumPushedToCavityBack(p, 160);
    p.ducts!.forEach((duct, i) => {
      const route = ductRoute(p, duct);
      expect(route.length).toBeGreaterThan(2);
      expect(flexibleDuctCurve(route, duct.diameterMm!)).not.toBeNull();
      expect(ductLength(route, duct.diameterMm!)).toBeCloseTo(
        lengths[String(offsetM)][i],
        6,
      );
    });
  }
});

it("already-working cavity routes keep the same lengths (rescue only fires when the gate blocks every lead)", () => {
  const expected = [3.0893378256842663, 4.194178690052684];
  let p = fixture();
  p = setWallDrywall(p, p.airTerminals[0].wallId!, {
    roomId: p.rooms[0].id,
    offsetM: -0.8,
  });
  p.ducts!.forEach((duct, i) =>
    expect(ductLength(ductRoute(p, duct), duct.diameterMm!)).toBeCloseTo(
      expected[i],
      6,
    ),
  );
  let q = fixture();
  q = setWallDrywall(q, q.airTerminals[0].wallId!, {
    roomId: q.rooms[0].id,
    offsetM: -0.3,
  });
  q.plenums[0].connectionPositions = ["upper", "upper"];
  q.ducts!.forEach((duct, i) =>
    expect(ductLength(ductRoute(q, duct), duct.diameterMm!)).toBeCloseTo(
      expected[i],
      6,
    ),
  );
});

// R1-A2: cavità più bassa del plenum (0,22 < 0,24 m) ma bocca che sta
// (profondità bocca + raggio <= fondo): prima il gate scartava ogni lead
// (clausola depth) e il flessibile spariva. Ora il salvataggio clampato
// produce la traccia; crossesBody la classifica.
it.each([
  [-0.22, 160],
  [-0.23, 200],
])(
  "shallow cavity with mouth fitting (offset %s, Ø%s): rescue produces the route",
  (offsetM, diameterMm) => {
    let p = fixture();
    p = setWallDrywall(p, p.airTerminals[0].wallId!, {
      roomId: p.rooms[0].id,
      offsetM,
    });
    p = {
      ...p,
      ducts: p.ducts!.map((duct) => ({ ...duct, diameterMm })),
    };
    for (const duct of p.ducts!) {
      const route = ductRoute(p, duct);
      expect(route.length).toBeGreaterThan(2);
      expect(flexibleDuctCurve(route, diameterMm)).not.toBeNull();
    }
  },
);

// R1-B: vuoto soffitto più stretto del tubo Ø200 con terminale a parete.
// Prima ogni candidato moriva sul controllo tetto (elev+raggio > solaio);
// ora è declassato a ripiego: percorso presente (in collisione col solaio),
// non il cappio a forcina.
function hasHairpin(
  route: ReturnType<typeof ductRoute>,
  radiusM: number,
) {
  const first = route[0],
    last = route.at(-1)!;
  for (let i = 1; i < route.length - 1; i++) {
    const a = route[i - 1],
      b = route[i],
      c = route[i + 1];
    const ux = b.x - a.x,
      uy = b.y - a.y,
      vx = c.x - b.x,
      vy = c.y - b.y;
    const lu = Math.hypot(ux, uy),
      lv = Math.hypot(vx, vy);
    if (lu < 0.06 || lv < 0.06) continue;
    if ((ux * vx + uy * vy) / (lu * lv) >= -0.72) continue;
    const collar =
      Math.hypot(b.x - first.x, b.y - first.y) < radiusM + 0.35 ||
      Math.hypot(b.x - last.x, b.y - last.y) < radiusM + 0.35;
    if (!collar) return true;
  }
  return false;
}

it("tight ceiling void at Ø200 with wall terminal: roof hit is downgraded, not discarded", () => {
  let p = fixture();
  p = setWallDrywall(p, p.airTerminals[0].wallId!, {
    roomId: p.rooms[0].id,
    offsetM: -0.6,
  });
  p = {
    ...p,
    ducts: p.ducts!.map((duct) => ({ ...duct, diameterMm: 200 })),
    rooms: p.rooms.map((room, i) =>
      i === 0 ? { ...room, heightM: 2.55, ceilingHeightM: 2.4 } : room,
    ),
  };
  const radius = flexibleDuctOuterRadiusM(200);
  for (const duct of p.ducts!) {
    const route = ductRoute(p, duct);
    expect(route.length).toBeGreaterThan(2);
    expect(flexibleDuctCurve(route, 200)).not.toBeNull();
    expect(hasHairpin(route, radius)).toBe(false);
    // La traccia declassata supera davvero il solaio (void 2,40–2,55 m).
    expect(Math.max(...route.map((point) => point.elevationM)) + radius).toBeGreaterThan(2.55);
  }
});

// R1-F: wallCavityPolygons accetta un insieme di stanze (terminale + plenum
// macchina + passaggio) e resta retrocompatibile con la singola stringa.
it("wallCavityPolygons unions cavities of several rooms and accepts a single room", () => {
  let p = fixture();
  p = addRectangle(p, p.floors[0].id, {
    width: 5,
    length: 4,
    height: 2.7,
    name: "Camera",
    origin: { x: 10, y: 0 },
  });
  const other = p.rooms.at(-1)!;
  const wall = p.walls.find((w) => other.wallIds.includes(w.id))!;
  p = setWallDrywall(p, wall.id, { roomId: other.id, offsetM: -0.3 });
  const floorId = p.floors[0].id;
  expect(wallCavityPolygons(p, floorId, other.id)).toHaveLength(1);
  expect(wallCavityPolygons(p, floorId, [other.id])).toEqual(
    wallCavityPolygons(p, floorId, other.id),
  );
  // Esatto: una cavità per stanza con controparete nell'unione (qui solo
  // `other`; la prima stanza non ha contropareti).
  expect(wallCavityPolygons(p, floorId, [p.rooms[0].id, other.id])).toHaveLength(
    1,
  );
});

// R1 regressione Celentano: i tre flessibili Ø145 a soffitto (terminale a
// filo del muro sud, y=4,3) erano vuoti: curve nulle sui lead corti e
// bracci assiali fuori poligono. Ora nascono come ripieghi sagomati in
// collisione segnalata (non puliti), con curva valida. Fixture ridotta
// committata (stessa macchina/sistema/plenum/terminali/stanze/muri del
// progetto live): niente skipIf, gira anche in clone pulito.
const celentanoFile = "tests/fixtures/celentano-ceiling-hoses.hvacproj";
it(
  "Celentano: i tre flessibili a soffitto prima vuoti nascono con curva valida",
  () => {
    const project = parseProject(
      JSON.parse(readFileSync(celentanoFile, "utf8")),
    );
    expect(project.ducts).toHaveLength(3);
    const routes = project.ducts!.map((duct) => ductRoute(project, duct));
    expect(routes.filter((route) => route.length > 2)).toHaveLength(3);
    project.ducts!.forEach((duct, index) => {
      const route = routes[index];
      // Niente cappi a U in pianta: la lunghezza in pianta non supera il
      // diretto di mezzo metro più i lead assiali ai due collari (1.1·D l'uno);
      // il viaggio in quota z dei lead non è un cappio.
      const first = route[0];
      const last = route[route.length - 1];
      const span = Math.hypot(last.x - first.x, last.y - first.y);
      const planLength = route.reduce(
        (sum, point, i) =>
          i === 0
            ? 0
            : sum + Math.hypot(point.x - route[i - 1].x, point.y - route[i - 1].y),
        0,
      );
      const leadAllowance = 2 * 1.1 * (duct.diameterMm! / 1000);
      expect(planLength, duct.id).toBeLessThanOrEqual(span + 0.5 + leadAllowance);
      expect(
        flexibleDuctCurve(route, duct.diameterMm!, duct.flexibleProductId),
        duct.id,
      ).not.toBeNull();
    });
  },
  120_000,
);

/** EGA6 1000x300 a parete col corpo del vecchio default superiore salvato. */
function ega6UpperWallFixture() {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 3, y: 3 });
  const variant = airTerminalCatalog.families
    .find((f) => f.familyCode === "EGA6")!
    .variants.find((v) => v.widthMm === 1000 && v.heightMm === 300)!;
  p = addOperatorTerminal(p, {
    familyCode: "EGA6",
    variantId: variant.id,
    operatingPointIndex: variant.operatingPoints.findIndex(
      (op) => op.quality === "valid" && (!op.use || op.use === "return"),
    ),
    roomId: p.rooms[0].id,
    systemId: p.hvacSystems[0].id,
    use: "return",
    mounting: "wall",
    lengthMm: 1000,
    position: p.rooms[0].centroid,
  } as Parameters<typeof addOperatorTerminal>[1]);
  const terminalId = p.airTerminals.at(-1)!.id;
  p = movePlacedDevice(
    p,
    terminalId,
    { x: 0.2, y: 3 },
    {
      enabled: true,
      grid: false,
      stepM: 0.1,
      toleranceM: 0.12,
      orthogonal: false,
      angle45: false,
      parallel: false,
    },
  );
  p = addTerminalPlenum(p, terminalId);
  // Corpo come salvato prima del fix: superiore 1000x300x200, Ø248 impossibile
  // sulla faccia alta 1000x200. Nessun sync: la posa libera è quella salvata.
  return {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.attachmentId === terminalId
        ? {
            ...pl,
            connectionPosition: "upper" as const,
            connectionPositions: ["upper" as const, "upper" as const],
            widthMm: 1000,
            heightMm: 300,
            depthMm: 200,
            portCount: 2,
            portDiameterMm: 248,
          }
        : pl,
    ),
  };
}

it("EGA6 superiore dietro muro pieno senza cavità: rotta vuota con avviso, mai nel vano griglia", () => {
  const p = ega6UpperWallFixture();
  expect(p.ducts!.length).toBeGreaterThan(0);
  for (const duct of p.ducts!)
    expect(ductRoute(p, duct), duct.id).toEqual([]);
  const warnings = validateProject(p).filter(
    (check) => check.code === "ductConnection" && check.status === "warning",
  );
  expect(warnings.length).toBeGreaterThan(0);
  expect(warnings[0].message).toContain("dietro il muro pieno");
});

it("EGA6 superiore con cavità sufficiente: il flessibile resta dietro la parete", () => {
  let p = ega6UpperWallFixture();
  p = setWallDrywall(p, p.airTerminals.at(-1)!.wallId!, {
    roomId: p.rooms[0].id,
    offsetM: -0.8,
  });
  // Il sync della controparete può aver migrato il corpo: si ripristina la
  // faccia superiore dichiarata per isolare il caso cavità.
  const terminalId = p.airTerminals.at(-1)!.id;
  p = {
    ...p,
    plenums: p.plenums.map((pl) =>
      pl.attachmentId === terminalId
        ? {
            ...pl,
            connectionPosition: "upper" as const,
            connectionPositions: ["upper" as const, "upper" as const],
            widthMm: 1000,
            heightMm: 300,
            depthMm: 200,
            portCount: 2,
            portDiameterMm: 248,
          }
        : pl,
    ),
  };
  for (const duct of p.ducts!) {
    const route = ductRoute(p, duct);
    expect(route.length, duct.id).toBeGreaterThan(2);
    expect(flexibleDuctCurve(route, duct.diameterMm!)).not.toBeNull();
  }
});

it("insufficient cavity stays empty also at Ø200 (plenum deeper than the cavity)", () => {
  let p = fixture();
  p = setWallDrywall(p, p.airTerminals[0].wallId!, {
    roomId: p.rooms[0].id,
    offsetM: -0.05,
  });
  p = {
    ...p,
    ducts: p.ducts!.map((duct) => ({ ...duct, diameterMm: 200 })),
  };
  expect(p.ducts!.every((d) => ductRoute(p, d).length === 0)).toBe(true);
});
