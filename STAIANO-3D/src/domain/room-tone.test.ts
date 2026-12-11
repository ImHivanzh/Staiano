import { expect, it } from "vitest";
import {
  roomTone,
  roomToneColors,
  roomTonePalette,
  type RoomTone,
} from "./room-tone";

it("riconosce la famiglia dell'ambiente da nome e destinazione", () => {
  expect(roomTone("Cucina")).toBe("kitchen");
  expect(roomTone("Bagno padronale")).toBe("bath");
  expect(roomTone("Camera")).toBe("bedroom");
  expect(roomTone("Soggiorno")).toBe("living");
  expect(roomTone("Studio")).toBe("study");
  expect(roomTone("Corridoio")).toBe("passage");
  expect(roomTone("Locale 7", "Zona notte")).toBe("bedroom");
  expect(roomTone("Locale 7")).toBe("other");
  expect(roomToneColors[roomTone("Salone-Cucina")].solid).toBe("#d98a3d");
});

it("riconosce i nomi italiani frequenti", () => {
  const cases: [string, RoomTone][] = [
    ["Soggiorno", "living"],
    ["Salone-Cucina", "living"],
    ["Soggiorno-Cucina", "living"],
    ["Sala da pranzo", "living"],
    ["Camera matrimoniale", "bedroom"],
    ["Cameretta", "bedroom"],
    ["Antibagno", "bath"],
    ["Lavanderia", "bath"],
    ["Disimpegno", "passage"],
    ["Taverna", "living"],
    ["Mansarda", "bedroom"],
    ["Veranda", "outdoor"],
    ["Garage", "service"],
    ["Cabina armadio", "passage"],
    ["Locale tecnico", "service"],
    ["Tinello", "living"],
    ["Bagno di servizio", "bath"],
    ["WC", "bath"],
    ["Bagno-soggiorno", "bath"],
    ["Camera-soggiorno", "bedroom"],
  ];
  for (const [name, tone] of cases) expect(roomTone(name), name).toBe(tone);
  // Nome vuoto: decide la sola destinazione d'uso.
  expect(roomTone("", "Zona notte")).toBe("bedroom");
  expect(roomTone("", "Soggiorno")).toBe("living");
});

it("distingue le stanze omonime e lascia diverse le famiglie", () => {
  const rooms = [
    { id: "a", name: "Camera" },
    { id: "b", name: "  camera  " },
    { id: "c", name: "Cucina" },
  ];
  const colors = roomTonePalette(rooms);
  expect(colors.get("a")!.solid).not.toBe(colors.get("b")!.solid);
  expect(colors.get("a")!.soft).not.toBe(colors.get("b")!.soft);
  expect(roomTone("Camera")).not.toBe(roomTone("Cucina"));
  // La stanza unica mantiene la tinta piena della famiglia.
  expect(colors.get("c")).toEqual(roomToneColors.kitchen);
  // Stesso input, stesso output.
  expect(roomTonePalette(rooms)).toEqual(colors);
});
