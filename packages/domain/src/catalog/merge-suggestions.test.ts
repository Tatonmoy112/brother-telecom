import { describe, expect, it } from "vitest";

import { mergeSuggestions } from "./merge-suggestions.js";

describe("mergeSuggestions (FR-CAT-007)", () => {
  it("keeps the listed values first, in their order, and adds the used ones after them", () => {
    expect(mergeSuggestions(["Silver", "Black"], ["Teal", "Amber"])).toEqual([
      "Silver",
      "Black",
      "Amber",
      "Teal",
    ]);
  });

  it("gives an empty list when nothing is listed and nothing is used", () => {
    expect(mergeSuggestions([], [])).toEqual([]);
  });

  it("gives the listed values when nothing is used, and the used ones when nothing is listed", () => {
    expect(mergeSuggestions(["64 GB", "128 GB"], [])).toEqual(["64 GB", "128 GB"]);
    expect(mergeSuggestions([], ["8 GB", "12 GB"])).toEqual(["12 GB", "8 GB"]);
  });

  it("does not repeat a used value that is listed in another letter case, and keeps the listed spelling", () => {
    expect(mergeSuggestions(["Rose Gold"], ["rose gold", "ROSE GOLD", "Mint"])).toEqual([
      "Rose Gold",
      "Mint",
    ]);
  });

  it("shows a value used in two spellings once, the first of them in text order", () => {
    expect(mergeSuggestions([], ["mint", "Mint", "MINT"])).toEqual(["MINT"]);
    expect(mergeSuggestions([], ["MINT", "Mint", "mint"])).toEqual(["MINT"]);
  });

  it("orders the added values as text, whatever their letter case", () => {
    expect(mergeSuggestions([], ["cyan", "Amber", "blue"])).toEqual(["Amber", "blue", "cyan"]);
  });

  it("ignores the spaces around a used value", () => {
    expect(mergeSuggestions(["Black"], ["  Black ", " Teal  "])).toEqual(["Black", "Teal"]);
  });

  it("drops used values that are empty or only spaces", () => {
    expect(mergeSuggestions(["Global"], ["", "   ", "India"])).toEqual(["Global", "India"]);
  });

  it("gives the same answer whatever the order of the used values", () => {
    const used = ["Teal", "amber", "Coral", "teal", "AMBER"];

    expect(mergeSuggestions(["Black"], used)).toEqual(
      mergeSuggestions(["Black"], used.toReversed()),
    );
  });

  it("does not change the lists it is given", () => {
    const listed = ["Silver", "Black"];
    const used = ["Teal", "Amber"];

    mergeSuggestions(listed, used);

    expect(listed).toEqual(["Silver", "Black"]);
    expect(used).toEqual(["Teal", "Amber"]);
  });

  it("joins many values, each once", () => {
    const listed = Array.from({ length: 50 }, (_, n) => `Listed ${String(n)}`);
    const used = Array.from({ length: 2000 }, (_, n) => `used ${String(n % 500)}`);

    const merged = mergeSuggestions(listed, [...used, ...listed.map((v) => v.toUpperCase())]);

    expect(merged).toHaveLength(550);
    expect(merged.slice(0, 50)).toEqual(listed);
    expect(new Set(merged.map((value) => value.toLowerCase())).size).toBe(550);
  });
});
