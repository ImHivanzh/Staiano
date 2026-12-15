import { describe, expect, it } from "vitest";
import {
  EYE_M,
  SNAP_RAD,
  clamp,
  desktopMoveVector,
  ratioLabel,
  realScale,
  realScaleFromSpan,
  recenter,
  roomWorldTarget,
  snapTurn,
  stepMove,
  stickMoveVector,
  teleport,
  wrapAngle,
  type Pose,
} from "./vr-scale";

const pose = (x = 0, z = -2, y = 0, yaw = 0): Pose => ({ x, y, z, yaw });
const feet = { x: 0, y: 0, z: 0 };

describe("rotazione a scatti", () => {
  it("gira di 30° senza spostare il giocatore", () => {
    const turned = snapTurn(pose(0, 0), feet, 1);
    expect(turned.yaw).toBeCloseTo(SNAP_RAD);
    expect(turned.x).toBeCloseTo(0);
    expect(turned.z).toBeCloseTo(0);
  });

  it("porta il punto davanti a sinistra quando si gira a destra", () => {
    // Mondo con il modello 2 m davanti (-z): girando a destra il mondo ruota
    // in senso antiorario visto dall'alto.
    const turned = snapTurn(pose(0, -2), feet, 1);
    expect(turned.x).toBeCloseTo(-1);
    expect(turned.z).toBeCloseTo(-Math.sqrt(3));
  });

  it("mantiene l'ancoraggio al giocatore anche se è fuori centro", () => {
    const turned = snapTurn(pose(1, 1), { x: 1, y: 0, z: 0 }, 1);
    expect(turned.x).toBeCloseTo(1.5);
    expect(turned.z).toBeCloseTo(Math.sqrt(3) / 2);
  });

  it("due scatti opposti tornano al punto di partenza", () => {
    const there = snapTurn(pose(0.3, -2.4, 0, 0.2), feet, 1);
    const back = snapTurn(there, feet, -1);
    expect(back.x).toBeCloseTo(0.3);
    expect(back.z).toBeCloseTo(-2.4);
    expect(back.yaw).toBeCloseTo(0.2);
  });

  it("riporta l'angolo in [-π, π)", () => {
    expect(wrapAngle(Math.PI)).toBeCloseTo(-Math.PI);
    expect(wrapAngle(Math.PI * 3)).toBeCloseTo(-Math.PI);
    expect(wrapAngle(-Math.PI * 1.5)).toBeCloseTo(Math.PI * 0.5);
  });
});

describe("teletrasporto", () => {
  it("porta il punto toccato sotto i piedi", () => {
    const start = pose(0, -2);
    const hit = { x: 1.5, y: 0, z: -2.5 };
    const moved = teleport(start, feet, hit);
    // Traslazione applicata al mondo: il punto toccato finisce sui piedi (0,0,0).
    expect(hit.x + moved.x - start.x).toBeCloseTo(0);
    expect(hit.z + moved.z - start.z).toBeCloseTo(0);
    expect(hit.y + moved.y - start.y).toBeCloseTo(0);
  });

  it("abbassa il mondo se si sale su un ripiano", () => {
    const moved = teleport(pose(0, 0, 0), feet, { x: 0, y: 0.4, z: 0 });
    expect(moved.y).toBeCloseTo(-0.4);
  });

  it("con fallback `local` tiene il pavimento sotto i piedi", () => {
    const low = { x: 0, y: -EYE_M, z: 0 };
    const moved = teleport(pose(0, 0, -EYE_M), low, { x: 0, y: -EYE_M, z: 0 });
    expect(moved.y).toBeCloseTo(-EYE_M);
  });
});

describe("passo continuo (stepMove)", () => {
  it("passo avanti: il giocatore va verso -z, il mondo si sposta dell'opposto", () => {
    const start = pose(0, -2);
    const moved = stepMove(start, 0, -1);
    expect(moved.x).toBeCloseTo(0);
    expect(moved.z).toBeCloseTo(-1);
    // Invariante teleport: il punto davanti al giocatore si avvicina dei piedi.
    expect(-2.5 + (moved.z - start.z)).toBeCloseTo(-1.5);
  });

  it("passo indietro e laterale sono l'opposto del passo avanti", () => {
    expect(stepMove(pose(0, 0), 0, 1).z).toBeCloseTo(-1);
    expect(stepMove(pose(0, 0), 1, 0).x).toBeCloseTo(-1);
    expect(stepMove(pose(0, 0), -1, 0).x).toBeCloseTo(1);
  });

  it("non tocca quota né yaw e due passi uguali si sommano", () => {
    const start = pose(1, 2, -1.6, 0.7);
    const once = stepMove(start, 0.3, -0.4);
    expect(once.y).toBeCloseTo(-1.6);
    expect(once.yaw).toBeCloseTo(0.7);
    const twice = stepMove(once, 0.3, -0.4);
    expect(twice.x).toBeCloseTo(start.x - 0.6);
    expect(twice.z).toBeCloseTo(start.z + 0.8);
  });

  it("compone con yaw e scala: lo yaw del mondo resta, i metri sono quelli di scena", () => {
    // Mondo ruotato/scalato: stepMove è traslazione pura del gruppo mondo,
    // lo spostamento orizzontale del giocatore è già in coordinate mondo.
    const start = pose(0, 0, 0, Math.PI / 3);
    const moved = stepMove(start, 2, 0);
    expect(moved.x).toBeCloseTo(-2);
    expect(moved.z).toBeCloseTo(0);
    expect(moved.yaw).toBeCloseTo(Math.PI / 3);
  });
});

describe("direzioni di moto (desktop WASD / stick XR)", () => {
  it("desktop: avanti/indietro/destra/sinistra a yaw 0", () => {
    const near = (v: { x: number; z: number }, x: number, z: number) => {
      expect(v.x).toBeCloseTo(x);
      expect(v.z).toBeCloseTo(z);
    };
    near(desktopMoveVector(0, 1, 0), 0, -1);
    near(desktopMoveVector(0, -1, 0), 0, 1);
    near(desktopMoveVector(0, 0, 1), 1, 0);
    near(desktopMoveVector(0, 0, -1), -1, 0);
    near(desktopMoveVector(0, 0, 0), 0, 0);
  });

  it("desktop: diagonale normalizzata e rotazione con lo yaw", () => {
    const near = (v: { x: number; z: number }, x: number, z: number) => {
      expect(v.x).toBeCloseTo(x);
      expect(v.z).toBeCloseTo(z);
    };
    const diag = desktopMoveVector(0, 1, 1);
    expect(Math.hypot(diag.x, diag.z)).toBeCloseTo(1);
    expect(diag.x).toBeCloseTo(Math.SQRT1_2);
    expect(diag.z).toBeCloseTo(-Math.SQRT1_2);
    const turned = desktopMoveVector(Math.PI / 2, 1, 0);
    expect(turned.x).toBeCloseTo(-1);
    expect(turned.z).toBeCloseTo(0);
    // Strafe destra ruotata: forward=(-sin, -cos)=(-1, 0) ⇒ destra=(-fz, fx)=(0, -1).
    near(desktopMoveVector(Math.PI / 2, 0, 1), 0, -1);
    near(desktopMoveVector(Math.PI / 2, 0, -1), 0, 1);
  });

  it("stick XR: spinta in su (negativa) = avanti, giù = indietro, scala con la deflessione", () => {
    const near = (v: { x: number; z: number }, x: number, z: number) => {
      expect(v.x).toBeCloseTo(x);
      expect(v.z).toBeCloseTo(z);
    };
    near(stickMoveVector(0, -1), 0, -1);
    near(stickMoveVector(0, 1), 0, 1);
    near(stickMoveVector(0, -0.5), 0, -0.5);
    near(stickMoveVector(Math.PI / 2, -1), -1, 0);
    // Indietro ruotato: stickY>0 a heading π/2 ⇒ opposto dell'avanti (-1, 0) = (1, 0).
    near(stickMoveVector(Math.PI / 2, 1), 1, 0);
    near(stickMoveVector(0, 0), 0, 0);
  });
});

describe("recenter", () => {
  it("mette il modello davanti allo sguardo", () => {
    expect(recenter(feet, 0, 2)).toEqual({ x: 0, y: 0, z: -2, yaw: 0 });
  });

  it("ruota la posizione con lo sguardo del visore", () => {
    const place = recenter(feet, Math.PI / 2, 2);
    expect(place.x).toBeCloseTo(-2);
    expect(place.z).toBeCloseTo(0);
  });

  it("parte dai piedi del giocatore", () => {
    const place = recenter({ x: 3, y: -1.6, z: 1 }, 0, 1);
    expect(place.x).toBeCloseTo(3);
    expect(place.z).toBeCloseTo(0);
    expect(place.y).toBeCloseTo(-1.6);
  });
});

describe("scala reale", () => {
  it("un piano di 2,7 m in 1 m di plastica vale 1:12", () => {
    expect(realScale(1, 0.225)).toBeCloseTo(12);
  });

  it("due piani danno la stessa scala di un piano", () => {
    expect(realScale(2, 0.45)).toBeCloseTo(12);
  });

  it("limita i modelli senza pareti o quasi piatti", () => {
    expect(realScale(1, 0)).toBe(80);
    expect(realScale(1, 3)).toBe(3);
    expect(realScale(Number.NaN, 0.3)).toBeCloseTo(9);
  });

  it("scala vera dallo span reale: 5,4 m in 0,45 m di plastico vale 1:12", () => {
    expect(realScaleFromSpan(5.4, 0.45)).toBeCloseTo(12);
    // Span fuori euristica dei piani: un piano alto 3,3 m, non 2,7.
    expect(realScaleFromSpan(3.3, 0.225)).toBeCloseTo(14.6667);
    expect(realScaleFromSpan(3.3, 0.225)).not.toBeCloseTo(realScale(1, 0.225));
  });

  it("span assente o non valido: null e ripiego sull'euristica", () => {
    expect(realScaleFromSpan(null, 0.45)).toBeNull();
    expect(realScaleFromSpan(undefined, 0.45)).toBeNull();
    expect(realScaleFromSpan(0, 0.45)).toBeNull();
    expect(realScaleFromSpan(250, 0.45)).toBeNull();
    expect(realScaleFromSpan(Number.NaN, 0.45)).toBeNull();
    // Stesso clamp dell'euristica.
    expect(realScaleFromSpan(100, 0.1)).toBe(80);
    expect(realScaleFromSpan(1, 3)).toBe(3);
  });

  it("etichetta il rapporto per la HUD", () => {
    expect(ratioLabel(12.4)).toBe("1:12");
    expect(ratioLabel(1)).toBe("1:1");
    expect(clamp(0.3, 0, 1)).toBe(0.3);
  });
});

describe("stanza in coordinate mondo", () => {
  const model = { x: 10, y: 0, z: 5 };

  it("senza scala né rotazione somma la posizione del modello", () => {
    expect(roomWorldTarget({ x: 2, z: -3 }, model, 1, 0)).toEqual({
      x: 12,
      y: 0,
      z: 2,
    });
  });

  it("applica la scala del modello", () => {
    const point = roomWorldTarget({ x: 1, z: 1 }, model, 2, 0);
    expect(point.x).toBeCloseTo(12);
    expect(point.z).toBeCloseTo(7);
  });

  it("ruota con il modello di 90°", () => {
    const point = roomWorldTarget(
      { x: 2, z: 0 },
      { x: 0, y: 0, z: 0 },
      1,
      Math.PI / 2,
    );
    expect(point.x).toBeCloseTo(0);
    expect(point.z).toBeCloseTo(-2);
  });

  it("combina scala, rotazione, traslazione e quota del pavimento", () => {
    const point = roomWorldTarget(
      { x: 1, z: 0 },
      { x: 1, y: -1.6, z: 3 },
      10,
      Math.PI / 2,
    );
    expect(point.x).toBeCloseTo(1);
    expect(point.y).toBe(-1.6);
    expect(point.z).toBeCloseTo(-7);
  });

  it("una rotazione completa riporta il punto di partenza", () => {
    const point = roomWorldTarget({ x: 2, z: 4 }, model, 1, Math.PI * 2);
    expect(point.x).toBeCloseTo(12);
    expect(point.z).toBeCloseTo(9);
  });
});
