import { describe, expect, it } from "vitest";
import {
  customerViewSchema,
  customerViewValues,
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
    });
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
  it("trasmette radiografia, sole e render F4", () => {
    useCustomerView.setState({
      systemOn: true,
      xray: true,
      photo: true,
      light: { hour: 9, dayOfYear: 355, latitude: 41.9, northDeg: 45 },
    });
    expect(customerViewValues()).toMatchObject({
      systemOn: true,
      xray: true,
      photo: true,
      light: { hour: 9, dayOfYear: 355 },
    });
    useCustomerView.setState({
      systemOn: false,
      xray: false,
      photo: false,
      light: null,
    });
  });
});
