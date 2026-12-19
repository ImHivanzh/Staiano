import { describe, expect, it } from "vitest";
import { osmBuildings } from "./buildings";

describe("edifici OpenStreetMap", () => {
  const geometry = [
    { lat: 41.8999, lon: 12.4999 },
    { lat: 41.8999, lon: 12.5001 },
    { lat: 41.9001, lon: 12.5001 },
    { lat: 41.9001, lon: 12.4999 },
    { lat: 41.8999, lon: 12.4999 },
  ];
  it("converte la geometria in metri, nasconde l'edificio sull'ancora e conserva la fonte dell'altezza", () => {
    const result = osmBuildings(
      [{ type: "way", id: 1, geometry, tags: { height: "12.5 m" } }],
      41.9,
      12.5,
      150,
    );
    expect(result.items[0].hidden).toBe(true);
    expect(result.items[0].heightM).toBe(12.5);
    expect(result.items[0].heightSource).toBe("height");
    expect(result.items[0].footprint[0].east).toBeLessThan(-8);
    expect(result.items[0].footprint[0].north).toBeLessThan(-11);
  });
  it("usa i piani o una stima quando manca l'altezza", () => {
    const result = osmBuildings(
      [
        { type: "way", id: 1, geometry, tags: { "building:levels": "3" } },
        { type: "way", id: 2, geometry },
      ],
      41.9,
      12.5,
      150,
    );
    expect(
      result.items.map((item) => [item.heightM, item.heightSource]),
    ).toEqual([
      [9, "levels"],
      [6, "estimated"],
    ]);
  });
  it("unisce i membri delle relazioni, conserva i cortili e scarta i duplicati", () => {
    const hole = [
      { lat: 41.89998, lon: 12.49998 },
      { lat: 41.89998, lon: 12.50002 },
      { lat: 41.90002, lon: 12.50002 },
      { lat: 41.90002, lon: 12.49998 },
      { lat: 41.89998, lon: 12.49998 },
    ];
    const result = osmBuildings(
      [
        { type: "way", id: 1, geometry },
        {
          type: "relation",
          id: 9,
          members: [
            {
              type: "way",
              ref: 1,
              role: "outer",
              geometry: geometry.slice(0, 3),
            },
            { type: "way", ref: 2, role: "outer", geometry: geometry.slice(2) },
            { type: "way", ref: 3, role: "inner", geometry: hole },
          ],
        },
      ],
      41.9,
      12.5,
      150,
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0].holes).toHaveLength(1);
    expect(result.items[0].hidden).toBeUndefined();
  });
  it("mantiene vicini i vertici a cavallo dell'antimeridiano", () => {
    const crossing = [
      { lat: 0, lon: 179.9998 },
      { lat: 0, lon: -179.9999 },
      { lat: 0.0001, lon: -179.9999 },
      { lat: 0.0001, lon: 179.9998 },
      { lat: 0, lon: 179.9998 },
    ];
    const result = osmBuildings(
      [{ type: "way", id: 1, geometry: crossing }],
      0,
      179.9999,
      150,
    );
    expect(result.items[0].footprint[0].east).toBeCloseTo(-11.13, 1);
    expect(result.items[0].footprint[1].east).toBeCloseTo(22.26, 1);
  });
});
