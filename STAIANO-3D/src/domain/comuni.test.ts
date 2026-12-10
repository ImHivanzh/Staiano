import { describe, expect, it } from "vitest";
import { cercaComuni, loadComuni, type ComuneInfo } from "./comuni";

const listaFixture: ComuneInfo[] = [
  { nome: "Sant'Antonio Abate", provincia: "NA", zona: "C" },
  { nome: "Sant'Antonio di Susa", provincia: "TO", zona: "E" },
  { nome: "Albiano d'Ivrea", provincia: "TO", zona: "E" },
  { nome: "Ala di Stura", provincia: "TO", zona: "F" },
  { nome: "Roma", provincia: "RM", zona: "D" },
  { nome: "Agliè", provincia: "TO", zona: "E" },
];

describe("cercaComuni", () => {
  it("trova per prefisso ignorando maiuscole e apostrofo", () => {
    expect(cercaComuni(listaFixture, "sant'antonio")[0]).toEqual({
      nome: "Sant'Antonio Abate",
      provincia: "NA",
      zona: "C",
    });
    expect(cercaComuni(listaFixture, "SANT ANTONIO")[0]?.nome).toBe(
      "Sant'Antonio Abate",
    );
    expect(cercaComuni(listaFixture, "santantonio")[0]?.nome).toBe(
      "Sant'Antonio Abate",
    );
  });

  it("trova per substring e mette i prefissi prima", () => {
    const risultati = cercaComuni(listaFixture, "antonio");
    expect(risultati.map((c) => c.nome)).toEqual([
      "Sant'Antonio Abate",
      "Sant'Antonio di Susa",
    ]);
  });

  it("trova per sigla di provincia digitata", () => {
    expect(cercaComuni(listaFixture, "roma rm")).toEqual([
      { nome: "Roma", provincia: "RM", zona: "D" },
    ]);
    expect(cercaComuni(listaFixture, "rm roma")).toEqual([
      { nome: "Roma", provincia: "RM", zona: "D" },
    ]);
    expect(cercaComuni(listaFixture, "antonio to")[0]?.nome).toBe(
      "Sant'Antonio di Susa",
    );
  });

  it("ignora gli accenti digitati o mancanti", () => {
    expect(cercaComuni(listaFixture, "aglie")[0]?.nome).toBe("Agliè");
    expect(cercaComuni(listaFixture, "AGLIÈ")[0]?.nome).toBe("Agliè");
  });

  it("rispetta il limite e restituisce lista ordinata per nome", () => {
    const risultati = cercaComuni(listaFixture, "a", 2);
    expect(risultati).toHaveLength(2);
    expect(risultati.map((c) => c.nome)).toEqual(["Agliè", "Ala di Stura"]);
  });

  it("query vuota non restituisce risultati", () => {
    expect(cercaComuni(listaFixture, "  ")).toEqual([]);
  });
});

describe("dataset reale", () => {
  it("carica Sant'Antonio Abate (NA, zona C) dal JSON generato", async () => {
    const lista = await loadComuni();
    expect(lista.length).toBeGreaterThan(8000);
    expect(
      lista.find(
        (c) => c.nome === "Sant'Antonio Abate" && c.provincia === "NA",
      ),
    ).toEqual({ nome: "Sant'Antonio Abate", provincia: "NA", zona: "C" });
    expect(cercaComuni(lista, "sant'antonio abate")[0]).toEqual({
      nome: "Sant'Antonio Abate",
      provincia: "NA",
      zona: "C",
    });
    expect(
      lista.find((c) => c.nome === "Albiano d'Ivrea")?.provincia,
    ).toBe("TO");
  });

  it("invarianti su tutta la lista reale: zone, sigle provincia e unicità", async () => {
    const lista = await loadComuni();
    const zone = new Set(["A", "B", "C", "D", "E", "F"]);
    expect(lista.filter((c) => !zone.has(c.zona))).toEqual([]);
    expect(lista.filter((c) => !/^[A-Z]{2}$/.test(c.provincia))).toEqual([]);
    // Stessa normalizzazione di `chiave` in cercaComuni (comuni.ts).
    const chiave = (value: string) =>
      value
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[’‘`´]/g, "'")
        .toUpperCase()
        .replace(/'/g, "")
        .replace(/-/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/ /g, "");
    const coppie = lista.map((c) => `${c.provincia}\0${chiave(c.nome)}`);
    expect(new Set(coppie).size).toBe(lista.length);
  });
});
