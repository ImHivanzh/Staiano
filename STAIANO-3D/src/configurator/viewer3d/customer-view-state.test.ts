import { describe, expect, it } from "vitest";
import {
  customerViewSchema,
  customerViewValues,
  photoMounted,
  useCustomerView,
} from "./customer-view-state";

describe("customerViewSchema", () => {
  it("accetta un payload della versione precedente e riempie i nuovi campi", () => {
    const parsed = customerViewSchema.parse({
      systemOn: true,
      comfort: "heat",
      tour: false,
      explain: true,
    });
    expect(parsed).toEqual({
      systemOn: true,
      comfort: "heat",
      tour: false,
      explain: true,
      xray: false,
      light: null,
      photo: false,
      // Payload legacy senza fase F4: default render (comportamento odierno).
      photoStage: "render",
      interiorLights: true,
      interiorLevel: "normal",
    });
  });

  it("preserva una fase F4 esplicita preview dal payload", () => {
    const parsed = customerViewSchema.parse({
      systemOn: false,
      comfort: "cool",
      tour: false,
      explain: false,
      photo: true,
      photoStage: "preview",
    });
    expect(parsed.photoStage).toBe("preview");
  });

  it("accetta radiografia e sole validi", () => {
    const light = {
      hour: 18,
      dayOfYear: 172,
      latitude: 41.9,
      northDeg: 180,
    };
    expect(
      customerViewSchema.parse({
        systemOn: false,
        comfort: "cool",
        tour: false,
        explain: false,
        xray: true,
        light,
      }),
    ).toMatchObject({ xray: true, light });
  });

  it("rifiuta ora, giorno e nord fuori intervallo", () => {
    const base = {
      systemOn: false,
      comfort: "cool",
      tour: false,
      explain: false,
      xray: false,
    };
    const light = { hour: 12, dayOfYear: 80, latitude: 41.9, northDeg: 0 };
    expect(
      customerViewSchema.safeParse({
        ...base,
        light: { ...light, hour: 25 },
      }).success,
    ).toBe(false);
    expect(
      customerViewSchema.safeParse({
        ...base,
        light: { ...light, dayOfYear: 0 },
      }).success,
    ).toBe(false);
    expect(
      customerViewSchema.safeParse({
        ...base,
        light: { ...light, northDeg: 361 },
      }).success,
    ).toBe(false);
  });
});

describe("customerViewValues", () => {
  it("trasmette radiografia, sole, luci interne e render F4 con la sua fase", () => {
    useCustomerView.setState({
      systemOn: true,
      xray: true,
      photo: true,
      photoStage: "preview",
      interiorLights: true,
      light: { hour: 9, dayOfYear: 355, latitude: 41.9, northDeg: 45 },
    });
    expect(customerViewValues()).toMatchObject({
      systemOn: true,
      xray: true,
      photo: true,
      photoStage: "preview",
      interiorLights: true,
      light: { hour: 9, dayOfYear: 355 },
    });
    // Un payload esplicito con luci accese viene preservato dal parse.
    expect(
      customerViewSchema.parse({
        systemOn: false,
        comfort: "cool",
        tour: false,
        explain: false,
        interiorLights: true,
      }).interiorLights,
    ).toBe(true);
    useCustomerView.setState({
      systemOn: false,
      xray: false,
      photo: false,
      photoStage: "render",
      interiorLights: false,
      light: null,
    });
  });
});

describe("photoMounted", () => {
  it("monta il tracer solo in fase render (o legacy sulla TV)", () => {
    expect(photoMounted(true, "render", false)).toBe(true);
    expect(photoMounted(true, "render", true)).toBe(true);
    // Esc propagato: preview sincronizzata sulla TV spegne il tracer.
    expect(photoMounted(true, "preview", true)).toBe(false);
    expect(photoMounted(true, "preview", false)).toBe(false);
    // Payload legacy senza stage: render ovunque (legacy coerente).
    expect(photoMounted(true, undefined, true)).toBe(true);
    expect(photoMounted(true, undefined, false)).toBe(true);
    expect(photoMounted(false, "render", true)).toBe(false);
    expect(photoMounted(false, undefined, true)).toBe(false);
  });
});
