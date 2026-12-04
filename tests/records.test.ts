import { describe, expect, it } from "vitest";
import { parseRecordsText } from "../shared/records";

describe("whole-business rule parser (offline fallback)", () => {
  it("keeps the v1 sales behaviour, defaulting to cash", () => {
    const r = parseRecordsText("Ndatengesa mafuta mashanu, bread gumi");
    expect(r.entries).toEqual([
      { type: "sale", productId: "cooking-oil-2l", quantity: 5, paymentMethod: "cash" },
      { type: "sale", productId: "bread-loaf", quantity: 10, paymentMethod: "cash" },
    ]);
  });

  it("records the payment method per clause", () => {
    const r = parseRecordsText("sold 2 sugar neEcoCash, 3 bread cash");
    expect(r.entries).toEqual([
      { type: "sale", productId: "sugar-2kg", quantity: 2, paymentMethod: "ecocash" },
      { type: "sale", productId: "bread-loaf", quantity: 3, paymentMethod: "cash" },
    ]);
  });

  it("reads a purchase with a unit price and a supplier", () => {
    const r = parseRecordsText("Ndatenga shuga 20 pa $2.25 each kubva kuMutapa");
    expect(r.entries[0]).toMatchObject({ type: "purchase", productId: "sugar-2kg", quantity: 20, unitCostCents: 225 });
  });

  it("treats a large figure as the line total", () => {
    const r = parseRecordsText("bought 12 cooking oil for $42");
    expect(r.entries[0]).toMatchObject({ type: "purchase", quantity: 12, unitCostCents: 350 });
  });

  it("uses the usual cost price when a purchase has no price", () => {
    const r = parseRecordsText("ndatenga upfu 4");
    expect(r.entries[0]).toMatchObject({ type: "purchase", productId: "mealie-meal-10kg", quantity: 4, unitCostCents: 590 });
  });

  it("reads expenses with categories and amounts", () => {
    const r = parseRecordsText("transport $5, zesa $10 neEcoCash");
    expect(r.entries).toEqual([
      expect.objectContaining({ type: "expense", category: "transport", amountCents: 500, paymentMethod: "cash" }),
      expect.objectContaining({ type: "expense", category: "electricity", amountCents: 1000, paymentMethod: "ecocash" }),
    ]);
  });

  it("reads damaged goods and customer returns as adjustments", () => {
    const r = parseRecordsText("chingwa 2 zvakaora; 1 rice returned");
    expect(r.entries).toEqual([
      { type: "adjustment", productId: "bread-loaf", quantity: 2, reason: "damaged" },
      { type: "adjustment", productId: "rice-2kg", quantity: 1, reason: "returned" },
    ]);
  });

  it("handles a mixed day in one message", () => {
    const r = parseRecordsText("Ndatengesa mafuta 3, ndatenga bread 20 pa $0.95 each, transport $4");
    expect(r.entries.map((e) => e.type)).toEqual(["sale", "purchase", "expense"]);
  });

  it("does not record an expense without an amount", () => {
    const r = parseRecordsText("paid transport");
    expect(r.entries).toHaveLength(0);
    expect(r.unmatched.length).toBeGreaterThan(0);
  });
});

describe("unrecognised words", () => {
  it("does not report the record-type words themselves as unrecognised", () => {
    const r = parseRecordsText("Ndatengesa mafuta mashanu, chingwa zviviri zvakaora, transport $4");
    expect(r.unmatched).toEqual([]);
    expect(r.entries.map((e) => e.type)).toEqual(["sale", "adjustment", "expense"]);
  });

  it("still reports products it does not know", () => {
    expect(parseRecordsText("sold 3 tomatoes").unmatched).toContain("tomatoes");
  });
});
