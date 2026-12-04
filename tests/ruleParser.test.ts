import { describe, expect, it } from "vitest";
import { parseSalesText, wordToNumber } from "../shared/ruleParser";

const asMap = (text: string) => Object.fromEntries(parseSalesText(text).items.map((i) => [i.productId, i.quantity]));

describe("rule-based sales parser (offline fallback)", () => {
  it("reads the Mai Tendai example in Shona and English", () => {
    expect(asMap("Ndatengesa mafuta mashanu, bread gumi")).toEqual({ "cooking-oil-2l": 5, "bread-loaf": 10 });
  });

  it("reads digits before or after the product", () => {
    expect(asMap("sold 3 sugar and 2 bread")).toEqual({ "sugar-2kg": 3, "bread-loaf": 2 });
    expect(asMap("shuga 4, chingwa 6")).toEqual({ "sugar-2kg": 4, "bread-loaf": 6 });
  });

  it("understands Shona number words with noun-class prefixes", () => {
    expect(asMap("chingwa zvitatu")).toEqual({ "bread-loaf": 3 });
    expect(asMap("upfu maviri")).toEqual({ "mealie-meal-10kg": 2 });
    expect(asMap("sipo imwe")).toEqual({ "bath-soap": 1 });
  });

  it("splits the Shona 'ne-' (and) prefix off product words", () => {
    expect(asMap("chingwa zvitatu nesipo imwe")).toEqual({ "bread-loaf": 3, "bath-soap": 1 });
    expect(asMap("shuga mbiri nemafuta 1")).toEqual({ "sugar-2kg": 2, "cooking-oil-2l": 1 });
  });

  it("prefers the longest product name", () => {
    expect(asMap("two cooking oil")).toEqual({ "cooking-oil-2l": 2 });
  });

  it("defaults to one when no quantity is given", () => {
    expect(asMap("munyu")).toEqual({ "salt-1kg": 1 });
  });

  it("does not treat the Shona word 'na' (and) as a number", () => {
    expect(wordToNumber("na")).toBeNull();
    expect(asMap("mafuta 2 na shuga 1")).toEqual({ "cooking-oil-2l": 2, "sugar-2kg": 1 });
  });

  it("reports words it could not match instead of guessing", () => {
    const r = parseSalesText("sold 2 tomatoes and 1 bread");
    expect(r.items).toEqual([{ productId: "bread-loaf", quantity: 1 }]);
    expect(r.unmatched).toContain("tomatoes");
  });
});
