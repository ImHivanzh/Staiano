import { describe, expect, it } from "vitest";
import { PHOTO_BRAND, photoFrameLayout, trackedWidth } from "./photo-brand";

describe("cornice del render F4", () => {
  it("lascia la fotografia intatta dentro il passe-partout", () => {
    const frame = photoFrameLayout(1600, 900);
    expect(frame.width).toBe(1600 + frame.margin * 2);
    expect(frame.height).toBe(frame.margin + 900 + frame.footer);
    expect(frame.image).toEqual({
      x: frame.margin,
      y: frame.margin,
      width: 1600,
      height: 900,
    });
    expect(frame.ruleY).toBe(frame.image.y + 900);
    expect(frame.content.top).toBeGreaterThan(frame.ruleY);
    expect(frame.content.top + frame.content.height).toBeLessThan(frame.height);
  });

  it("scala con il render ma tiene un margine leggibile", () => {
    const small = photoFrameLayout(320, 200);
    const large = photoFrameLayout(3200, 2000);
    expect(small.margin).toBeGreaterThanOrEqual(24);
    expect(large.margin).toBeGreaterThan(small.margin);
    expect(large.footer).toBeGreaterThan(small.footer);
    expect(large.footer).toBeLessThanOrEqual(260);
  });

  it("porta marchio e recapiti approvati, non l'email di un altro dominio", () => {
    expect(PHOTO_BRAND.phone).toBe("351 805 1095");
    expect(PHOTO_BRAND.email).toBe("expo@staianopoint.com");
    expect(PHOTO_BRAND.address).toContain("Sant'Antonio Abate");
    expect(PHOTO_BRAND.name).toBe("STAIANO");
    expect(PHOTO_BRAND.subtitle).toBe("POINT");
  });

  it("misura il nome con la spaziatura del marchio", () => {
    const measure = (text: string) => text.length * 10;
    expect(trackedWidth(measure, "AB", 2)).toBe(22);
    expect(trackedWidth(measure, "A", 2)).toBe(10);
    expect(trackedWidth(measure, "", 2)).toBe(0);
  });
});
