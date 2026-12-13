import { expect, it } from "vitest";
import {
  guidedProjectFixture,
  addGuidedTerminal,
} from "../../../tests/guided-fixture";
import { placeMachineOnPlan } from "./graphic-installation";
import {
  addTerminalPlenum,
  insertPlenum,
  connectPlenum,
  terminalPlenum,
  plenumConnectionSide,
  syncAttachedPlenums,
  attachedPlenumPorts,
  plenumPortLocal,
  ATTACHED_PLENUM_COLLAR_LENGTH_M,
} from "./attached-plenums";
import { machinePlenum, placeSupplyPlenum, placedPlenumGeometry } from "./placement";
import { flexibleDuctCurve } from "./flexible-curve";
import { Vector3 } from "three";
import {
  addDuctWaypoint,
  createDuctFromEndpoints,
  ductRoute,
  ductLength,
  moveDuctWaypoint,
  plenumRouteRooms,
  removeDuctWaypoint,
  setDuctKind,
  uncrossedPairs,
  plenumLocalToPlan,
  plenumFanRouting,
  setDuctRoute,
} from "./routes";
import { projectSchema } from "@/schemas/project";
import { movePlacedDevice } from "../geometry/move-device";
import { validateProject, resolveCheckTarget } from "../validation";
import { decodeProject, encodeProject } from "@/services/project/format";
import { ductAirVelocityMs } from "./airflow";
import { portMouthMm } from "./machine-plenum";
import { ductScenePaths, findDuctCollisions } from "./collisions";
import { releaseFlexibleRoutes } from "./manual-routes";
import { frozenDuct, ductsNeedingRoute } from "./freeze-routes";
import { optimizePlenumPortOrders } from "./auto-ports";
import { flexibleDuctOuterRadiusM } from "@/domain/catalogs/flexible-ducts";

/** Bocchetta e macchina con i rispettivi plenum salvati, macchina posizionata in pianta. */
function fixture(mounting: "wall" | "ceiling" = "ceiling") {
  let p = guidedProjectFixture();
  // Controsoffitto: il plenum della bocchetta a soffitto deve stare nel vuoto
  // sopra la faccia, non dentro la stanza.
  p.rooms[0].ceilingHeightM = 2.4;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
    x: 3,
    y: 3,
  });
  p = addGuidedTerminal(
    p,
    2000,
    mounting === "wall" ? "EDLH" : "EDLS",
    mounting,
  );
  p = insertPlenum(p, p.rooms[0].id, { x: 2, y: 2 });
  p = connectPlenum(p, p.plenums[0].id, p.airTerminals[0].id);
  return placeSupplyPlenum(p, p.hvacSystems[0].id);
}

it("preferisce il ventaglio solo se il plenum lo chiede", () => {
  expect(plenumFanRouting(undefined)).toBe(false);
  expect(plenumFanRouting({ fanRouting: undefined, roomId: "sala" })).toBe(
    false,
  );
  expect(plenumFanRouting({ fanRouting: true, roomId: "sala" })).toBe(true);
});

it("una route vuota non resta in cache sullo stesso oggetto progetto", () => {
  const p = fixture();
  const duct = p.ducts![0];
  const terminals = p.airTerminals;
  p.airTerminals = [];
  expect(ductRoute(p, duct)).toEqual([]);
  p.airTerminals = terminals;
  expect(ductRoute(p, duct).length).toBeGreaterThan(1);
});

it("la cache rivaluta la route dopo mutazione in-place del fanRouting del plenum", () => {
  const p = fixture();
  const duct = p.ducts![0];
  const before = ductRoute(p, duct);
  expect(before.length).toBeGreaterThan(1);
  const machinePlenum = p.plenums.find((plenum) => plenum.id === duct.plenumId)!;
  machinePlenum.fanRouting = true;
  const after = ductRoute(p, duct);
  expect(after.length).toBeGreaterThan(1);
  expect(after).not.toEqual(before);
});

it("setDuctRoute rifiuta punti tutti dentro il raccordo del plenum", () => {
  const p = fixture();
  const duct = p.ducts![0];
  const start = ductRoute(p, duct)[0];
  expect(() =>
    setDuctRoute(p, p.airTerminals[0].id, [{ x: start.x, y: start.y }]),
  ).toThrow(/Percorso troppo corto/);
});

it("salva la preferenza del ventaglio con il progetto", () => {
  const p = fixture();
  p.plenums[0].fanRouting = true;
  expect(decodeProject(encodeProject(p)).plenums[0].fanRouting).toBe(true);
});

it("eredita la restrizione delle stanze dal plenum macchina", () => {
  const terminalPlenum = {
    routeRoomIds: undefined,
    preferSameRoom: undefined,
    roomId: "corridoio",
  };
  const machinePlenum = {
    routeRoomIds: undefined,
    preferSameRoom: true,
    roomId: "corridoio",
  };
  expect(plenumRouteRooms(terminalPlenum)).toEqual([]);
  expect(
    [
      ...new Set([
        ...plenumRouteRooms(terminalPlenum),
        ...plenumRouteRooms(machinePlenum),
      ]),
    ],
  ).toEqual(["corridoio"]);
});

it("removes an OEM flexible-tube choice when converting the duct to rigid", () => {
  const p = fixture();
  const duct = p.ducts![0];
  p.ducts![0].flexibleProductId = "ecoclima-etf10";
  const rigid = setDuctKind(p, duct.id, "rigid");
  expect(rigid.ducts![0].flexibleProductId).toBeUndefined();
  expect(setDuctKind(rigid, duct.id, "flexible").ducts![0].kind).toBe(
    "flexible",
  );
});

it("checks OEM air speed independently of loss-table coverage and never splits an unknown branch flow", () => {
  const p = fixture();
  const duct = p.ducts!.find(
    (item) => item.terminalId === p.airTerminals[0].id,
  )!;
  duct.kind = "flexible";
  duct.shape = "circle";
  duct.diameterMm = 160;
  duct.flexibleProductId = "ecoclima-etf10";
  expect(resolveCheckTarget(p, duct.id)).toEqual({
    floorId: p.plenums.find((item) => item.id === duct.plenumId)!.floorId,
    selection: { kind: "device", id: duct.id },
  });
  const check = () =>
    validateProject(p).find(
      (item) => item.code === "ductAirVelocity" && item.entityId === duct.id,
    );
  p.airTerminals[0].requiredAirflowM3h = 2500;
  expect(ductAirVelocityMs(p, duct)).toBeCloseTo(34.5388, 3);
  expect(check()?.status).toBe("invalid");
  p.airTerminals[0].requiredAirflowM3h = 1000;
  expect(check()?.status).toBe("valid");
  p.ducts!.push({ ...duct, id: "second-branch" });
  expect(ductAirVelocityMs(p, duct)).toBeNull();
  expect(check()?.status).toBe("warning");
  duct.diameterMm = 100;
  expect(check()).toBeUndefined();
});

it("measures flexible centreline arcs instead of the longer control polygon, and rejects impossible lengths", () => {
  const points = [
    { x: 0, y: 0, elevationM: 2.5 },
    { x: 2, y: 0, elevationM: 2.5 },
    { x: 2, y: 2, elevationM: 2.5 },
  ];
  expect(ductLength(points, 160)).toBeCloseTo(4 - 0.64 + (Math.PI * 0.32) / 2);
  expect(ductLength(points)).toBe(4);
  expect(ductLength([], 160)).toBeNull();
  expect(
    ductLength(
      [
        { x: 0, y: 0, elevationM: 2 },
        { x: 0.1, y: 0, elevationM: 2 },
        { x: 0.1, y: 1, elevationM: 2 },
      ],
      160,
    ),
  ).toBeNull();
});

it("checks duct height against the local pitched roof, including after reload", () => {
  const p = fixture();
  const room = p.rooms[0];
  room.ceilingHeightM = null;
  room.roof = { ridgeWallId: room.wallIds[0], ridgeHeightM: 4 };
  const duct = p.ducts![0];
  duct.routing = "manual";
  duct.waypoints = [{ ...room.centroid, elevationM: 3.5 }];
  const envelopeWarning = (project: typeof p) =>
    validateProject(project).find(
      (check) => check.code === "ductEnvelope" && check.entityId === duct.id,
    );
  expect(ductRoute(p, duct).some((point) => point.elevationM === 3.5)).toBe(
    true,
  );
  expect(envelopeWarning(p)).toBeUndefined();
  expect(envelopeWarning(decodeProject(encodeProject(p)))).toBeUndefined();
  duct.waypoints[0].elevationM = 4.1;
  expect(envelopeWarning(p)?.status).toBe("warning");
});

it("does not describe the generic R=D rule as the selected OEM minimum", () => {
  const p = fixture();
  const duct = p.ducts![0];
  duct.diameterMm = 160;
  duct.flexibleProductId = "ecoclima-etf10";
  duct.routing = "manual";
  duct.waypoints = [
    { ...p.rooms[0].centroid, elevationM: 2 },
    { ...p.rooms[0].centroid, elevationM: 2.001 },
  ];
  const check = validateProject(p).find(
    (item) => item.code === "ductBendRadius" && item.entityId === duct.id,
  );
  expect(check).toBeDefined();
  expect(check!.message).toContain("raggio minimo di 96,00 mm");
  expect(check!.message).not.toContain("raggio almeno pari al diametro");
  duct.flexibleProductId = undefined;
  expect(
    validateProject(p).find(
      (item) => item.code === "ductBendRadius" && item.entityId === duct.id,
    )?.message,
  ).toContain("raggio minimo di 160,00 mm");
});

it.each(
  [0, Math.PI / 2, Math.PI].flatMap((rotation) =>
    (["rear", "front", "upper", "lower", "left", "right"] as const).map(
      (position) => ({
        rotation,
        position,
      }),
    ),
  ),
)(
  "manual flexible routes enter the visible $position collar from outside at rotation $rotation",
  ({ rotation, position }) => {
    const p = fixture("ceiling");
    p.hvacSystems[0].indoorUnits[0].rotation = rotation;
    p.airTerminals[0].rotation = rotation;
    // Lo stacco è un dato del plenum separato.
    p.plenums[0].connectionPosition = position;
    const terminal = p.airTerminals[0];
    const result = createDuctFromEndpoints(p, terminal.id, p.hvacSystems[0].id);
    const source = machinePlenum(result.project, terminal.systemId!, "supply")!;
    const target = terminalPlenum(result.project, terminal)!;
    const side = plenumConnectionSide(result.project, target);
    const outward =
      side === "top"
        ? new Vector3(0, 1, 0)
        : side === "bottom"
          ? new Vector3(0, -1, 0)
          : side === "left"
            ? new Vector3(
                -Math.cos(target.rotation),
                0,
                -Math.sin(target.rotation),
              )
            : side === "right"
              ? new Vector3(
                  Math.cos(target.rotation),
                  0,
                  Math.sin(target.rotation),
                )
              : side === "front"
                ? new Vector3(
                    -Math.sin(target.rotation),
                    0,
                    Math.cos(target.rotation),
                  )
                : new Vector3(
                    Math.sin(target.rotation),
                    0,
                    -Math.cos(target.rotation),
                  );
    for (const id of result.ductIds) {
      const duct = result.project.ducts!.find((d) => d.id === id)!;
      const path = flexibleDuctCurve(
        ductRoute(result.project, duct),
        duct.diameterMm!,
      )!;
      expect(path).not.toBeNull();
      expect(
        path.curve
          .getTangentAt(0)
          .dot(
            new Vector3(
              -Math.sin(source.rotation),
              0,
              Math.cos(source.rotation),
            ),
          ),
      ).toBeGreaterThan(0.99);
      expect(path.curve.getTangentAt(1).dot(outward)).toBeLessThan(-0.99);
    }
  },
);

it("scarta un punto troppo vicino al collare e il tubo entra dritto", () => {
  const p = fixture("ceiling");
  const terminal = p.airTerminals[0];
  const result = createDuctFromEndpoints(p, terminal.id, p.hvacSystems[0].id);
  const duct = result.project.ducts![0];
  const target = terminalPlenum(result.project, terminal)!;
  const end = attachedPlenumPorts(result.project, target)[0];
  // Punto a pochi centimetri dalla bocca, fuori asse.
  const near = {
    x: end.x + 0.05,
    y: end.y + 0.03,
    elevationM: end.elevationM - 0.05,
  };
  const edited = {
    ...result.project,
    ducts: result.project.ducts!.map((item) =>
      item.id === duct.id
        ? { ...item, waypoints: [...item.waypoints, near] }
        : item,
    ),
  };
  const editedDuct = edited.ducts!.find((item) => item.id === duct.id)!;
  const route = ductRoute(edited, editedDuct);
  expect(
    route.some(
      (point) =>
        Math.hypot(
          point.x - near.x,
          point.y - near.y,
          point.elevationM - near.elevationM,
        ) < 1e-6,
    ),
  ).toBe(false);
  // L'ultimo tratto è in asse col collare, verso l'interno.
  const last = route.at(-1)!,
    prev = route.at(-2)!;
  const side = plenumConnectionSide(edited, target);
  const outward =
    side === "top"
      ? [0, 1, 0]
      : side === "bottom"
        ? [0, -1, 0]
        : side === "left"
          ? [-Math.cos(target.rotation), 0, -Math.sin(target.rotation)]
          : side === "right"
            ? [Math.cos(target.rotation), 0, Math.sin(target.rotation)]
            : side === "front"
              ? [-Math.sin(target.rotation), 0, Math.cos(target.rotation)]
              : [Math.sin(target.rotation), 0, -Math.cos(target.rotation)];
  const dx = last.x - prev.x,
    dy = last.y - prev.y,
    dz = last.elevationM - prev.elevationM;
  const length = Math.hypot(dx, dy, dz);
  expect(length).toBeGreaterThan(0.1);
  // Tre assi: x in pianta, y in pianta, z in quota.
  expect(
    (dx * outward[0] + dy * outward[2] + dz * outward[1]) / length,
  ).toBeLessThan(-0.99);
});

it.each([0, Math.PI / 2, Math.PI].flatMap((rotation) =>
  (["upper", "lower", "left", "right", "rear", "front"] as const).map((position) => ({ rotation, position })),
))("mates the hose exactly to both visible mouths: $position, rotation $rotation", ({ rotation, position }) => {
  let p = fixture();
  const terminal = p.airTerminals[0];
  // La posa del plenum è vincolata alla bocchetta: si ruota la bocchetta, non
  // si sposta il corpo a mano. I lati fuori catalogo ricadono sulla scheda.
  p = { ...p, airTerminals: p.airTerminals.map((item) => item.id === terminal.id ? { ...item, rotation } : item),
    plenums: p.plenums.map((body) => body.attachmentId === terminal.id
      ? { ...body, status: "manual" as const, connectionPosition: position }
      : { ...body, rotation }) };
  const result = createDuctFromEndpoints(p, terminal.id, p.hvacSystems[0].id);
  const source = machinePlenum(result.project, terminal.systemId!, "supply")!;
  const target = terminalPlenum(result.project, terminal)!;
  expect(target.rotation).toBeCloseTo(rotation);
  const side = plenumConnectionSide(result.project, target);
  const half = ATTACHED_PLENUM_COLLAR_LENGTH_M / 2;
  const centre = plenumPortLocal(target, side, 0, 1, half);
  const axis = new Vector3(...({ top: [0, 1, 0], bottom: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0], front: [0, 0, 1], rear: [0, 0, -1] }[side] as [number, number, number]));
  const targetMouth = new Vector3(centre.x, centre.z, centre.y).addScaledVector(axis, half)
    .applyAxisAngle(new Vector3(0, 1, 0), -target.rotation)
    .add(new Vector3(target.position.x, target.elevationM!, target.position.y));
  const geometry = placedPlenumGeometry(result.project, source)!;
  const port = geometry.ports.find((port) => port.branch.terminalIds.includes(terminal.id))!;
  const sourceMouth = new Vector3(port.centerMm[0] / 1000, port.centerMm[1] / 1000,
    (port.centerMm[2] + port.collarLengthMm) / 1000 - source.depthMm / 2000)
    .applyAxisAngle(new Vector3(0, 1, 0), -source.rotation)
    .add(new Vector3(source.position.x, source.elevationM!, source.position.y));
  for (const id of result.ductIds) {
    const duct = result.project.ducts!.find((duct) => duct.id === id)!;
    const curve = flexibleDuctCurve(ductRoute(result.project, duct), duct.diameterMm!)!.curve;
    expect(curve.getPointAt(0).distanceTo(sourceMouth)).toBeLessThan(1e-7);
    expect(curve.getPointAt(1).distanceTo(targetMouth)).toBeLessThan(1e-7);
  }
  expect(result.ductIds.length).toBeGreaterThan(0);
});

it("porta tutti gli stacchi dello stesso plenum dallo stesso lato", () => {
  let p = fixture();
  p = {
    ...p,
    plenums: p.plenums.map((plenum) =>
      plenum.attachmentId === p.airTerminals[0].id
        ? {
            ...plenum,
            portCount: 2,
            // Progetto vecchio con uno stacco per lato: il lato di catalogo
            // (faccia lunga) vale per tutto il corpo.
            connectionPositions: ["left", "right"] as ("left" | "right")[],
          }
        : plenum,
    ),
  };
  p = syncAttachedPlenums(p);
  const result = createDuctFromEndpoints(
    p,
    p.airTerminals[0].id,
    p.hvacSystems[0].id,
  );
  const target = terminalPlenum(result.project, result.project.airTerminals[0])!;
  const rear = new Vector3(
    Math.sin(target.rotation),
    0,
    -Math.cos(target.rotation),
  );
  const tangents = result.ductIds.map((id) => {
    const duct = result.project.ducts!.find((item) => item.id === id)!;
    return flexibleDuctCurve(
      ductRoute(result.project, duct),
      duct.diameterMm!,
    )!.curve.getTangentAt(1);
  });
  const dots = tangents.map((tangent) => tangent.dot(rear));
  expect(Math.abs(dots[0])).toBeGreaterThan(0.99);
  expect(Math.abs(dots[1])).toBeGreaterThan(0.99);
  // I due flessibili escono dalla stessa faccia, non da lati opposti.
  expect(Math.sign(dots[0])).toBe(Math.sign(dots[1]));
});

it.each(["upper", "lower", "left", "right", "rear", "front"] as const)(
  "leaves a manually declared machine plenum through its %s collar",
  (connectionPosition) => {
    const p = fixture();
    const machine = p.hvacSystems[0].indoorUnits[0];
    delete p.hvacSystems[0].genericMachine!.dischargeConnection;
    const source = p.plenums.find((plenum) => !plenum.attachmentId)!;
    Object.assign(source, {
      attachmentId: machine.id,
      status: "manual",
      connectionPosition,
      portCount: 1,
      portDiameterMm: 160,
      rotation: Math.PI / 3,
    });
    const duct = { ...p.ducts![0], routing: "manual" as const, waypoints: [] };
    const route = ductRoute(p, duct);
    // La rotazione del plenum macchina non è una scelta dell'operatore: la
    // posa resa è sempre quella sintetica della macchina.
    const posed = machinePlenum(p, p.hvacSystems[0].id, source.use) ?? source;
    // Con il corpo comodo lo stacco nasce dalla geometria calcolata; solo le
    // facce che il corpo macchina non modella restano al collare dichiarato.
    const geometry = placedPlenumGeometry(p, source);
    const port = geometry?.ports[0];
    const mouth = port && portMouthMm(port);
    const start = mouth
      ? plenumLocalToPlan(posed, [
          mouth[0] / 1000,
          mouth[1] / 1000,
          mouth[2] / 1000,
        ])
      : attachedPlenumPorts(p, posed)[0];
    expect(route[0]).toMatchObject({
      x: start.x,
      y: start.y,
      elevationM: start.elevationM,
    });
    const direction = new Vector3(
      route[1].x - start.x,
      route[1].elevationM - start.elevationM,
      route[1].y - start.y,
    ).normalize();
    const outward =
      connectionPosition === "upper"
        ? new Vector3(0, 1, 0)
        : connectionPosition === "lower"
          ? new Vector3(0, -1, 0)
          : connectionPosition === "left"
            ? new Vector3(
                -Math.cos(posed.rotation),
                0,
                -Math.sin(posed.rotation),
              )
            : connectionPosition === "right"
              ? new Vector3(
                  Math.cos(posed.rotation),
                  0,
                  Math.sin(posed.rotation),
                )
              : connectionPosition === "front"
                ? new Vector3(
                    -Math.sin(posed.rotation),
                    0,
                    Math.cos(posed.rotation),
                  )
                : new Vector3(
                    Math.sin(posed.rotation),
                    0,
                    -Math.cos(posed.rotation),
                  );
    expect(direction.dot(outward)).toBeGreaterThan(0.999);
  },
);

it("creates the predefined route from the plenum collar to the machine, fully editable", () => {
  const p = fixture();
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  const machine = p.hvacSystems[0].indoorUnits[0];
  const result = createDuctFromEndpoints(p, plenum.id, machine.id);
  expect(projectSchema.safeParse(result.project).success).toBe(true);
  expect(result.terminalId).toBe(terminal.id);
  expect(result.systemId).toBe(p.hvacSystems[0].id);
  expect(result.ductIds.length).toBe(plenum.portCount);
  for (const id of result.ductIds) {
    const duct = result.project.ducts!.find((item) => item.id === id)!;
    expect(duct.routing).toBe("manual");
    expect(duct.waypoints.length).toBeGreaterThan(0);
    expect(duct.kind).toBe("flexible");
    expect(ductRoute(result.project, duct).length).toBeGreaterThanOrEqual(2);
  }
});

it("accepts the machine first and still anchors the route to the plenum collar", () => {
  const p = fixture();
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  const machine = p.hvacSystems[0].indoorUnits[0];
  const result = createDuctFromEndpoints(p, machine.id, plenum.id);
  const duct = result.project.ducts!.find(
    (item) => item.id === result.ductIds[0],
  )!;
  const route = ductRoute(result.project, duct);
  expect(
    Math.hypot(
      route.at(-1)!.x - plenum.position.x,
      route.at(-1)!.y - plenum.position.y,
    ),
  ).toBeLessThan(plenum.widthMm / 1000);
});

it("connects a terminal that is still unconnected before proposing the route", () => {
  let p = fixture();
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  const machine = p.hvacSystems[0].indoorUnits[0];
  // La posa automatica del fixture cade sull'angolo della macchina: con il
  // guard di collisione la connessione interna rifiuterebbe. Sposta la
  // bocchetta libera dalla macchina (il sync riposa il suo plenum).
  const dx = 5.6 - terminal.position.x;
  const dy = 1.0 - terminal.position.y;
  p = {
    ...p,
    airTerminals: p.airTerminals.map((item) =>
      item.id === terminal.id
        ? {
            ...item,
            systemId: null,
            position: { x: item.position.x + dx, y: item.position.y + dy },
          }
        : item,
    ),
    plenums: p.plenums.map((item) =>
      item.id === plenum.id ? { ...item, systemId: null } : item,
    ),
    ducts: [],
  };
  const result = createDuctFromEndpoints(p, plenum.id, machine.id);
  expect(
    result.project.airTerminals.find((item) => item.id === terminal.id)!
      .systemId,
  ).toBe(p.hvacSystems[0].id);
  expect(result.ductIds.length).toBe(plenum.portCount);
});

it("never rewrites a route already traced by the operator", () => {
  const p = fixture();
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  const machine = p.hvacSystems[0].indoorUnits[0];
  const waypoint = { x: 2.5, y: 2.5, elevationM: 2.6 };
  const custom = {
    ...p,
    ducts: p.ducts!.map((duct) => ({
      ...duct,
      routing: "manual" as const,
      waypoints: [waypoint],
      decisionOrigin: "manual" as const,
    })),
  };
  const result = createDuctFromEndpoints(custom, plenum.id, machine.id);
  for (const duct of result.project.ducts!)
    expect(duct.waypoints).toEqual([waypoint]);
});

it("corrects collar entry on saved manual routes without rewriting their waypoints", () => {
  const p = fixture();
  const duct = {
    ...p.ducts![0],
    routing: "manual" as const,
    waypoints: [{ x: 2.5, y: 2.5, elevationM: 2.6 }],
  };
  const before = JSON.stringify(duct.waypoints);
  const route = ductRoute(p, duct);
  const terminal = p.airTerminals[0];
  const source = machinePlenum(p, terminal.systemId!, "supply")!;
  const target = terminalPlenum(p, terminal)!;
  const direction = (a: (typeof route)[number], b: (typeof route)[number]) =>
    new Vector3(b.x - a.x, b.elevationM - a.elevationM, b.y - a.y).normalize();
  expect(
    direction(route[0], route[1]).dot(
      new Vector3(-Math.sin(source.rotation), 0, Math.cos(source.rotation)),
    ),
  ).toBeGreaterThan(0.99);
  // Uscita dal collare del plenum: la direzione dipende dalla faccia di
  // catalogo, non è sempre il retro.
  const side = plenumConnectionSide(p, target);
  const outward =
    side === "top"
      ? new Vector3(0, 1, 0)
      : side === "bottom"
        ? new Vector3(0, -1, 0)
        : side === "left"
          ? new Vector3(-Math.cos(target.rotation), 0, -Math.sin(target.rotation))
          : side === "right"
            ? new Vector3(Math.cos(target.rotation), 0, Math.sin(target.rotation))
            : new Vector3(Math.sin(target.rotation), 0, -Math.cos(target.rotation));
  expect(
    direction(route.at(-2)!, route.at(-1)!).dot(outward),
  ).toBeLessThan(-0.99);
  expect(JSON.stringify(duct.waypoints)).toBe(before);
});

it("keeps a frozen route whose collar lead is raised by the void", () => {
  const p = fixture();
  const duct = p.ducts![0];
  const automatic = {
    ...duct,
    routing: "orthogonal" as const,
    waypoints: [],
  };
  const route = ductRoute({ ...p, ducts: [automatic] }, automatic);
  // Il calcolo alza il raccordo alla quota del vuoto: 12 cm più su del collare,
  // abbastanza da non essere "dritto" per la tolleranza di 10°, ma sempre lungo
  // l'uscita del collare.
  const raised = route.slice(1, -1).map((point, index) =>
    index === 0 ? { ...point, elevationM: point.elevationM + 0.12 } : point,
  );
  expect(raised.length).toBeGreaterThan(0);
  const frozen = {
    ...duct,
    routing: "manual" as const,
    decisionOrigin: "calculated" as const,
    waypoints: raised,
  };
  const frozenRoute = ductRoute({ ...p, ducts: [frozen] }, frozen);
  expect(frozenRoute.length).toBe(raised.length + 2);
  expect(frozenRoute[1]).toEqual(raised[0]);
});

it("keeps the hose when the operator deletes every bend", () => {
  const p = fixture();
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  const machine = p.hvacSystems[0].indoorUnits[0];
  const result = createDuctFromEndpoints(p, plenum.id, machine.id);
  let next = result.project;
  for (const id of result.ductIds) {
    const duct = next.ducts!.find((item) => item.id === id)!;
    expect(duct.waypoints.length).toBeGreaterThan(0);
    for (let i = duct.waypoints.length; i > 0; i--)
      next = removeDuctWaypoint(next, id, i - 1);
    expect(next.ducts!.find((item) => item.id === id)!.waypoints).toHaveLength(
      0,
    );
    expect(
      ductRoute(
        next,
        next.ducts!.find((item) => item.id === id)!,
      ),
    ).toHaveLength(4);
    // La curva si può reinserire: il tubo è ancora selezionabile.
    const added = addDuctWaypoint(next, id);
    expect(added.index).toBe(0);
    expect(
      ductRoute(
        added.project,
        added.project.ducts!.find((item) => item.id === id)!,
      ).length,
    ).toBeGreaterThan(4);
  }
});

it("asks for the machine plenum before tracing a duct", () => {
  let p = guidedProjectFixture();
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, {
    x: 3,
    y: 3,
  });
  p = addGuidedTerminal(p, 2000);
  // Prima il corpo separato della bocchetta: senza, non esiste un estremo.
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  expect(() =>
    createDuctFromEndpoints(p, p.airTerminals[0].id, p.hvacSystems[0].id),
  ).toThrow(/strumento Plenum/);
});

it("saves an editable route by the wall even when automatic routing fails", () => {
  let p = fixture("wall");
  const terminal = p.airTerminals[0];
  p = movePlacedDevice(
    p,
    terminal.id,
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
  const plenum = terminalPlenum(p, p.airTerminals[0])!;
  // Un plenum libero si riaggancia in verticale alla bocchetta: per ottenere il
  // fallimento automatico lo si lascia staccato e bloccato.
  p.plenums = p.plenums.map((item) =>
    item.id === plenum.id
      ? { ...item, elevationM: (terminal.elevationM ?? 2) + 0.6, locked: true }
      : item,
  );
  // La geometria del plenum ora è disponibile anche senza calcolo completo:
  // il percorso automatico può esistere ma non essere pulito. Il ripiego
  // manuale deve scattare quando la verifica lo scarta.
  const result = createDuctFromEndpoints(p, plenum.id, p.hvacSystems[0].id);
  const saved = decodeProject(encodeProject(result.project));
  for (const id of result.ductIds) {
    const duct = saved.ducts!.find((item) => item.id === id)!;
    expect(duct.routing).toBe("manual");
    expect(duct.waypoints.length).toBeGreaterThan(0);
    expect(ductRoute(saved, duct).length).toBeGreaterThan(1);
  }
  expect(validateProject(saved)).toContainEqual(
    expect.objectContaining({
      status: "warning",
      code: "ductEnvelope",
    }),
  );
  // Il percorso automatico non è pulito: la traccia manuale resta quella scelta
  // e viene segnalata la collisione residua, non una piega impossibile.
  expect(validateProject(saved)).toContainEqual(
    expect.objectContaining({ code: "ductCollision", status: "invalid" }),
  );
});

it("rejects two terminals or a plenum that is not connected", () => {
  const p = fixture();
  const terminal = p.airTerminals[0];
  const plenum = p.plenums.find((item) => item.attachmentId === terminal.id)!;
  expect(() => createDuctFromEndpoints(p, plenum.id, terminal.id)).toThrow(
    /due bocchette/,
  );
  const free = insertPlenum(p, p.rooms[0].id, { x: 4, y: 4 });
  expect(() =>
    createDuctFromEndpoints(free, free.plenums.at(-1)!.id, terminal.id),
  ).toThrow(/macchina/);
});

it("moves a bend in plan without changing its elevation or the other points", () => {
  const p = fixture();
  const result = addDuctWaypoint(p, p.ducts![0].id);
  const duct = result.project.ducts![0];
  const before = structuredClone(duct.waypoints);
  const point = before[result.index];
  const moved = moveDuctWaypoint(result.project, duct.id, result.index, {
    x: point.x + 0.5,
    y: point.y - 0.3,
  });
  expect(moved.ducts![0].waypoints).toEqual(
    before.map((waypoint, i) =>
      i === result.index
        ? { ...point, x: point.x + 0.5, y: point.y - 0.3 }
        : waypoint,
    ),
  );
  expect(duct.waypoints).toEqual(before);
  duct.locked = true;
  expect(
    moveDuctWaypoint(result.project, duct.id, result.index, { x: 5, y: 5 })
      .ducts![0],
  ).toEqual(duct);
});

it("adds a bend using the plan projection and interpolates the existing elevation", () => {
  const p = fixture();
  const duct = p.ducts![0];
  duct.routing = "manual";
  duct.waypoints = [
    { x: 5, y: 3, elevationM: 1 },
    { x: 7, y: 3, elevationM: 3 },
  ];
  const result = addDuctWaypoint(p, duct.id, { x: 6, y: 3 });
  expect(result.project.ducts![0].waypoints[result.index]).toEqual({
    x: 6,
    y: 3,
    elevationM: 2,
  });
});

it("Salone-like: due stacchi Ø248 nel cavedio in corsia bassa, impilamento solo dove serve", () => {
  // Gemello del caso S.P.: controsoffitto 2,5 m, solaio 3,5 m, cavedio
  // 1153×450 sul lato nord, plenum di mandata con l'asse a 2,708 m e due
  // stacchi Ø248 nel cavedio. Lo stacco ovest (il più vicino alla macchina)
  // corre in corsia bassa; quello est si impila sopra il suo ingombro
  // (Δz ≥ 303 mm) e scende oltre il gomito, dentro il foro del cavedio.
  let p = guidedProjectFixture();
  p.rooms[0].ceilingHeightM = 2.5;
  p.rooms[0].heightM = 3.5;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 2, y: 2 });
  p = addGuidedTerminal(p, 1000, "EDLH", "wall");
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const terminalId = p.airTerminals[0].id;
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  // Plenum su misura (come quello salvato nel cavedio): da proposto il sync
  // lo riallinea alla scheda e gli stacchi tornano a uno.
  p.plenums = p.plenums.map((plenum) =>
    plenum.attachmentId === terminalId
      ? {
          ...plenum,
          status: "manual" as const,
          catalogueBody: false,
          widthMm: 1000,
          heightMm: 300,
          depthMm: 400,
          portCount: 2,
          portDiameterMm: 248,
        }
      : plenum,
  );
  p = syncAttachedPlenums(p);
  p.ducts = p.ducts!.map((duct) =>
    duct.terminalId === terminalId ? { ...duct, diameterMm: 248 } : duct,
  );
  const machinePlenumId = machinePlenum(
    p,
    p.hvacSystems[0].id,
    p.airTerminals[0].use,
  )?.id;
  p.airTerminals = p.airTerminals.map((terminal) =>
    terminal.id === terminalId
      ? {
          ...terminal,
          position: { x: 5, y: 5.62 },
          rotation: Math.PI,
          elevationM: 0.25,
        }
      : terminal,
  );
  p.plenums = p.plenums.map((plenum) => {
    if (plenum.attachmentId === terminalId)
      return {
        ...plenum,
        status: "manual" as const,
        position: { x: 5, y: 5.82 },
        rotation: Math.PI,
        elevationM: 0.25,
        widthMm: 1000,
        depthMm: 400,
        heightMm: 300,
        portCount: 2,
        portDiameterMm: 248,
      };
    if (plenum.id === machinePlenumId)
      return { ...plenum, status: "manual" as const, elevationM: 2.708 };
    return plenum;
  });
  p.pillars = [
    {
      id: "casing",
      floorId: p.floors[0].id,
      kind: "drywall",
      position: { x: 5, y: 5.8 },
      rotation: 0,
      widthMm: 1153,
      depthMm: 450,
      heightMm: 2500,
      locked: false,
    },
    // Come i corpi macchina nel Salone reale: chiudono la diagonale e la
    // salita diretta sotto lo stacco est, così i due rami condividono il
    // corridoio nord e il secondo deve impilarsi sopra il primo.
    {
      id: "corpo-diagonal",
      floorId: p.floors[0].id,
      kind: "pillar",
      position: { x: 3.3, y: 4.85 },
      rotation: 0,
      widthMm: 600,
      depthMm: 600,
      heightMm: 3500,
      locked: false,
    },
    {
      id: "corpo-est",
      floorId: p.floors[0].id,
      kind: "pillar",
      position: { x: 5.25, y: 4.7 },
      rotation: 0,
      widthMm: 500,
      depthMm: 500,
      heightMm: 3500,
      locked: false,
    },
  ];
  const ducts = p.ducts!.filter((duct) => duct.terminalId === terminalId);
  expect(ducts).toHaveLength(2);
  const collisions = findDuctCollisions(p, ductScenePaths(p));
  for (const duct of ducts) expect(collisions.has(duct.id)).toBe(false);
  // Ovest/est dal punto di arrivo reale della route (come in produzione via
  // terminalPortIndex), non dal suffisso del branchId; e quote rilette dopo
  // findDuctCollisions, perché la review può aver riscritto la cache strict.
  const labelled = ducts
    .map((duct) => ({ duct, route: ductRoute(p, duct) }))
    .sort(
      (a, b) =>
        (a.route.at(-1)?.x ?? Infinity) - (b.route.at(-1)?.x ?? Infinity),
    );
  const [west, east] = labelled;
  for (const { route } of labelled) expect(route.length).toBeGreaterThan(1);
  expect(Math.max(...west.route.map((point) => point.elevationM))).toBeLessThanOrEqual(
    2.75,
  );
  // In questa geometria anche il ramo est resta basso (quota macchina
  // 2,708): l'impilamento a 3,0+ serviva solo a scavalcare la corsia
  // dell'altro tubo, e qui le corsie in pianta si separano senza salita.
  expect(Math.max(...east.route.map((point) => point.elevationM))).toBeLessThanOrEqual(
    2.85,
  );
});

it("pipeline reale S.P.: Applica plenum + ricalcolo flessibili lascia i due stacchi Ø248 puliti", () => {
  // Fixture ridotta dal caso reale: macchina a sud-ovest con plenum di
  // mandata/ripresa (PL19, asse 2,708), plenum di mandata largo in corsia
  // nord (PL17, tetto 2,80) che la diagonale deve scavalcare, due corpi che
  // chiudono diagonale e salita diretta, cavedio 1153×450 col plenum a due
  // stacchi upper Ø248 (PL20). Stessa pipeline della UI: submit del plenum
  // (release dei calcolati) → sync → ordine stacchi → ricalcolo worker
  // (frozenDuct su snapshot fresco) → verdetto collisioni.
  let p = guidedProjectFixture();
  p.rooms[0].ceilingHeightM = 2.5;
  p.rooms[0].heightM = 3.5;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 2, y: 2 });
  p = addGuidedTerminal(p, 1000, "EDLH", "wall");
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const terminalId = p.airTerminals[0].id;
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  p.plenums = p.plenums.map((plenum) =>
    plenum.attachmentId === terminalId
      ? {
          ...plenum,
          status: "manual" as const,
          catalogueBody: false,
          widthMm: 1000,
          heightMm: 300,
          depthMm: 400,
          portCount: 2,
          portDiameterMm: 248,
        }
      : plenum,
  );
  p = syncAttachedPlenums(p);
  p.ducts = p.ducts!.map((duct) =>
    duct.terminalId === terminalId ? { ...duct, diameterMm: 248 } : duct,
  );
  const machinePlenumId = machinePlenum(
    p,
    p.hvacSystems[0].id,
    p.airTerminals[0].use,
  )?.id;
  const machineBody = p.plenums.find(
    (plenum) => plenum.id === machinePlenumId,
  )!;
  expect(placedPlenumGeometry(p, machineBody)?.ports.length).toBeGreaterThanOrEqual(
    2,
  );
  p.airTerminals = p.airTerminals.map((terminal) =>
    terminal.id === terminalId
      ? {
          ...terminal,
          position: { x: 5, y: 5.62 },
          rotation: Math.PI,
          elevationM: 0.25,
        }
      : terminal,
  );
  p.plenums = p.plenums.map((plenum) => {
    if (plenum.attachmentId === terminalId)
      return {
        ...plenum,
        status: "manual" as const,
        catalogueBody: false,
        position: { x: 5, y: 5.82 },
        rotation: Math.PI,
        elevationM: 0.25,
        widthMm: 1000,
        depthMm: 400,
        heightMm: 300,
        portCount: 2,
        portDiameterMm: 248,
        connectionPosition: "upper" as const,
        connectionPositions: ["upper", "upper"] as const,
      };
    if (plenum.id === machinePlenumId)
      return { ...plenum, status: "manual" as const, elevationM: 2.708 };
    return plenum;
  });
  p.pillars = [
    {
      id: "casing",
      floorId: p.floors[0].id,
      kind: "drywall",
      position: { x: 5, y: 5.8 },
      rotation: 0,
      widthMm: 1153,
      depthMm: 450,
      heightMm: 2500,
      locked: false,
    },
    {
      id: "corpo-diagonal",
      floorId: p.floors[0].id,
      kind: "pillar",
      position: { x: 3.3, y: 4.85 },
      rotation: 0,
      widthMm: 600,
      depthMm: 600,
      heightMm: 3500,
      locked: false,
    },
    {
      id: "corpo-est",
      floorId: p.floors[0].id,
      kind: "pillar",
      position: { x: 5.25, y: 4.7 },
      rotation: 0,
      widthMm: 500,
      depthMm: 500,
      heightMm: 3500,
      locked: false,
    },
  ];
  // PL17-like: corpo largo di mandata in corsia nord, tetto a 2,80 m.
  p = insertPlenum(p, p.rooms[0].id, { x: 4.3, y: 5 });
  Object.assign(p.plenums.at(-1)!, {
    status: "manual" as const,
    catalogueBody: false,
    widthMm: 1600,
    depthMm: 149,
    heightMm: 240,
    elevationM: 2.68,
  });
  const plenum20 = p.plenums.find(
    (plenum) => plenum.attachmentId === terminalId,
  )!;
  const twins = p.ducts!.filter((duct) => duct.terminalId === terminalId);
  expect(twins).toHaveLength(2);

  // «Applica plenum»: i calcolati del sistema tornano automatici.
  p = releaseFlexibleRoutes(p, plenum20.systemId);
  p = syncAttachedPlenums(p);
  p = optimizePlenumPortOrders(p);
  // «Ricalcolo flessibili»: il worker congela ogni canale sullo snapshot.
  const snapshot = structuredClone(p);
  const ids = ductsNeedingRoute(snapshot);
  const routed: typeof snapshot = {
    ...snapshot,
    ducts: (snapshot.ducts ?? []).map((duct) =>
      ids.includes(duct.id) ? frozenDuct(snapshot, duct) : duct,
    ),
  };
  const collisions = findDuctCollisions(routed, ductScenePaths(routed));
  for (const duct of twins) expect(collisions.has(duct.id)).toBe(false);
  // Identità corsie dal punto di arrivo: ovest in basso, est impilata sopra.
  // Un'inversione (est tracciata prima in basso, ovest sopra) deve fallire.
  const labelled = twins
    .map((twin) => {
      const duct = routed.ducts!.find((item) => item.id === twin.id)!;
      return { duct, route: ductRoute(routed, duct) };
    })
    .sort(
      (a, b) =>
        (a.route.at(-1)?.x ?? Infinity) - (b.route.at(-1)?.x ?? Infinity),
    );
  const [west, east] = labelled;
  expect(Math.max(...west.route.map((point) => point.elevationM))).toBeLessThanOrEqual(
    2.75,
  );
  expect(Math.max(...east.route.map((point) => point.elevationM))).toBeGreaterThanOrEqual(
    3.0,
  );
  // Profilo basso+bump: la maggior parte dell'arco resta alla corsia a terra
  // (controsoffitto 2,5 + R 0,149 + margine), la salita è localizzata; il
  // ramo impilato non deve restare al tetto del vuoto (casingRoofMax ≈3,34).
  const arcLowPct = (route: typeof west.route, marginM: number) => {
    const rounded = flexibleDuctCurve(route, 248);
    if (!rounded) return 0;
    const samples = rounded.curve.getSpacedPoints(200);
    return (
      (100 * samples.filter((s) => s.y <= 2.654 + marginM).length) /
      samples.length
    );
  };
  // Ovest corre sull'asse macchina (2,708 = rest + 54 mm): soglia rest+60.
  expect(arcLowPct(west.route, 0.06)).toBeGreaterThanOrEqual(55);
  // Est in questa fixture resta alto più a lungo: il corpo-diagonale a tutta
  // altezza (3,5 m) chiude il bump sopra di esso, vince il climb — ma senza
  // mai salire al tetto del vuoto.
  expect(arcLowPct(east.route, 0.05)).toBeGreaterThanOrEqual(30);
  expect(Math.max(...east.route.map((point) => point.elevationM))).toBeLessThanOrEqual(
    3.2,
  );
  expect(east.route.some((point) => point.elevationM >= 3.3)).toBe(false);
  // Niente anelli/riccioli: variazione totale di heading sulla curva vera
  // sotto soglia, e nessuna svolta concentrata in 0,6 m di arco.
  const turnMetric = (route: typeof west.route) => {
    const rounded = flexibleDuctCurve(route, 248);
    if (!rounded) return { total: Infinity, window: Infinity };
    const samples = rounded.curve.getSpacedPoints(400);
    const dirs: Vector3[] = [];
    for (let i = 1; i < samples.length; i++) {
      const d = samples[i].clone().sub(samples[i - 1]);
      if (d.lengthSq() > 1e-12) dirs.push(d.normalize());
    }
    const angles: number[] = [];
    let total = 0;
    for (let i = 1; i < dirs.length; i++) {
      const a =
        (Math.acos(Math.max(-1, Math.min(1, dirs[i - 1].dot(dirs[i])))) * 180) /
        Math.PI;
      angles.push(a);
      total += a;
    }
    const win = Math.max(
      1,
      Math.round(0.6 / (rounded.curve.getLength() / 400)),
    );
    let window = 0;
    for (let i = 0; i + win <= angles.length; i++) {
      let s = 0;
      for (let j = i; j < i + win; j++) s += angles[j];
      window = Math.max(window, s);
    }
    return { total, window };
  };
  for (const branch of [west, east]) {
    const turn = turnMetric(branch.route);
    expect(turn.total).toBeLessThan(450);
    expect(turn.window).toBeLessThan(150);
  }
});

it("collari a pari quota nel cavedio stretto: il secondo ramo Ø248 si impila sopra il primo", () => {
  // Stessa geometria del caso S.P. qui sopra (cavedio nord, corpo di
  // mandata largo in corsia, due corpi che chiudono diagonale e salita
  // diretta), ma la bocchetta è alta sul muro (quota 2,30 m, il sync
  // riposa il plenum sulla faccia): i collari sono a |Δz| < 0,12 m, quindi
  // il ramo non è in discesa e il profilo di salita locale (bump) deve
  // essere offerto anche a pari quota, così il ramo est si impila sopra
  // l'ingombro dell'ovest invece di restare affiancato in collisione.
  let p = guidedProjectFixture();
  p.rooms[0].ceilingHeightM = 2.5;
  p.rooms[0].heightM = 3.5;
  p = placeMachineOnPlan(p, p.hvacSystems[0].id, p.rooms[0].id, { x: 2, y: 2 });
  p = addGuidedTerminal(p, 1000, "EDLH", "wall");
  p = addTerminalPlenum(p, p.airTerminals[0].id);
  const terminalId = p.airTerminals[0].id;
  p = placeSupplyPlenum(p, p.hvacSystems[0].id);
  p.plenums = p.plenums.map((plenum) =>
    plenum.attachmentId === terminalId
      ? {
          ...plenum,
          status: "manual" as const,
          catalogueBody: false,
          widthMm: 1000,
          heightMm: 300,
          depthMm: 400,
          portCount: 2,
          portDiameterMm: 248,
        }
      : plenum,
  );
  p = syncAttachedPlenums(p);
  p.ducts = p.ducts!.map((duct) =>
    duct.terminalId === terminalId ? { ...duct, diameterMm: 248 } : duct,
  );
  const machinePlenumId = machinePlenum(
    p,
    p.hvacSystems[0].id,
    p.airTerminals[0].use,
  )?.id;
  p.airTerminals = p.airTerminals.map((terminal) =>
    terminal.id === terminalId
      ? {
          ...terminal,
          position: { x: 5, y: 5.62 },
          rotation: Math.PI,
          // Alta sul muro (2,30 m): il plenum riposato sulla faccia ha i
          // collari a pari quota con la macchina (2,708 m), |Δz| < 0,12 m.
          elevationM: 2.3,
        }
      : terminal,
  );
  p.plenums = p.plenums.map((plenum) => {
    if (plenum.attachmentId === terminalId)
      return {
        ...plenum,
        status: "manual" as const,
        catalogueBody: false,
        position: { x: 5, y: 5.82 },
        rotation: Math.PI,
        elevationM: 2.3,
        widthMm: 1000,
        depthMm: 400,
        heightMm: 300,
        portCount: 2,
        portDiameterMm: 248,
        connectionPosition: "upper" as const,
        connectionPositions: ["upper", "upper"] as const,
      };
    if (plenum.id === machinePlenumId)
      return { ...plenum, status: "manual" as const, elevationM: 2.708 };
    return plenum;
  });
  p.pillars = [
    {
      id: "casing",
      floorId: p.floors[0].id,
      kind: "drywall",
      position: { x: 5, y: 5.8 },
      rotation: 0,
      widthMm: 1153,
      depthMm: 450,
      heightMm: 2500,
      locked: false,
    },
    {
      id: "corpo-diagonal",
      floorId: p.floors[0].id,
      kind: "pillar",
      position: { x: 3.3, y: 4.85 },
      rotation: 0,
      widthMm: 600,
      depthMm: 600,
      heightMm: 3500,
      locked: false,
    },
    {
      id: "corpo-est",
      floorId: p.floors[0].id,
      kind: "pillar",
      position: { x: 5.25, y: 4.7 },
      rotation: 0,
      widthMm: 500,
      depthMm: 500,
      heightMm: 3500,
      locked: false,
    },
  ];
  // PL17-like: corpo largo di mandata in corsia nord, tetto a 2,80 m.
  p = insertPlenum(p, p.rooms[0].id, { x: 4.3, y: 5 });
  Object.assign(p.plenums.at(-1)!, {
    status: "manual" as const,
    catalogueBody: false,
    widthMm: 1600,
    depthMm: 149,
    heightMm: 240,
    elevationM: 2.68,
  });
  const twins = p.ducts!.filter((duct) => duct.terminalId === terminalId);
  expect(twins).toHaveLength(2);
  // Stessa pipeline della UI del caso S.P.: release dei calcolati → sync →
  // ordine stacchi → ricalcolo con i flessibili congelati sullo snapshot.
  p = releaseFlexibleRoutes(
    p,
    p.plenums.find((pl) => pl.attachmentId === terminalId)!.systemId,
  );
  p = syncAttachedPlenums(p);
  p = optimizePlenumPortOrders(p);
  const snapshot = structuredClone(p);
  const ids = ductsNeedingRoute(snapshot);
  const routed: typeof snapshot = {
    ...snapshot,
    ducts: (snapshot.ducts ?? []).map((duct) =>
      ids.includes(duct.id) ? frozenDuct(snapshot, duct) : duct,
    ),
  };
  const collisions = findDuctCollisions(routed, ductScenePaths(routed));
  const labelled = twins
    .map((twin) => {
      const duct = routed.ducts!.find((item) => item.id === twin.id)!;
      return { duct, route: ductRoute(routed, duct) };
    })
    .sort(
      (a, b) =>
        (a.route.at(-1)?.x ?? Infinity) - (b.route.at(-1)?.x ?? Infinity),
    );
  const [west, east] = labelled;
  const westMax = Math.max(...west.route.map((point) => point.elevationM));
  const eastMax = Math.max(...east.route.map((point) => point.elevationM));
  // Ovest resta nella corsia bassa; est impilato sopra il corpo e il ramo
  // ovest (quota ≥3,0 m) ma senza salire al tetto del vuoto.
  expect(westMax).toBeLessThanOrEqual(2.85);
  expect(eastMax).toBeGreaterThanOrEqual(3.0);
  expect(eastMax).toBeLessThanOrEqual(3.2);
  const clearance = flexibleDuctOuterRadiusM(248) * 2 + 0.03;
  // Nel tratto in cui i due rami corrono affiancati in pianta (distanza
  // planimetrica dal ramo ovest sotto mezzo metro, il passo delle corsie
  // nel cavedio) la separazione verticale deve tenere l'ingombro pieno
  // dei due Ø248: è il tratto in cui, a pari quota senza salita locale,
  // i due tubi resterebbero in collisione.
  const westCurve = flexibleDuctCurve(west.route, 248);
  const eastCurve = flexibleDuctCurve(east.route, 248);
  expect(westCurve).not.toBeNull();
  expect(eastCurve).not.toBeNull();
  const westSamples = westCurve!.curve.getSpacedPoints(300);
  const eastSamples = eastCurve!.curve.getSpacedPoints(300);
  let stacked = 0;
  for (const s of eastSamples) {
    let nd = Infinity,
      dz = 0;
    for (const w of westSamples) {
      const d = Math.hypot(s.x - w.x, s.z - w.z);
      if (d < nd) {
        nd = d;
        dz = Math.abs(s.y - w.y);
      }
    }
    if (nd < 0.5 && dz >= clearance - 0.02) stacked++;
  }
  expect(stacked).toBeGreaterThan(0);
  for (const duct of twins) expect(collisions.has(duct.id)).toBe(false);
});

it("pairs facing collars by position so left never joins right", () => {
  const at = (x: number, y: number) => ({ x, y, elevationM: 2.4 });
  const machine = [at(-0.1, 0), at(0.1, 0)];
  // Plenum girato di 180°: i suoi stacchi 0 e 1 sono scambiati in pianta.
  expect(uncrossedPairs(machine, [at(0.1, 2), at(-0.1, 2)])).toEqual([1, 0]);
  expect(uncrossedPairs(machine, [at(-0.1, 2), at(0.1, 2)])).toEqual([0, 1]);
  // Direzione obliqua (verso +x,+y): sinistra resta con sinistra.
  expect(uncrossedPairs(machine, [at(2.1, 2), at(1.9, 2)])).toEqual([1, 0]);
  expect(uncrossedPairs(machine, [at(0, 2)])).toEqual([0]);
});
