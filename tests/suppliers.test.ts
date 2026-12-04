import { describe, expect, it } from "vitest";
import { SUPPLIERS } from "../shared/catalog";
import { compareSuppliers, quoteSupplier } from "../shared/suppliers";

const [a, b, c] = SUPPLIERS as [typeof SUPPLIERS[number], typeof SUPPLIERS[number], typeof SUPPLIERS[number]];

describe("supplier comparison", () => {
  it("adds delivery and totals each quote", () => {
    const q = quoteSupplier(b, [{ productId: "cooking-oil-2l", quantity: 12 }]);
    expect(q.subtotalCents).toBe(345 * 12);
    expect(q.deliveryCents).toBe(300);
    expect(q.totalCents).toBe(345 * 12 + 300);
    expect(q.complete).toBe(true);
  });

  it("gives free delivery over the threshold", () => {
    const q = quoteSupplier(a, [{ productId: "mealie-meal-10kg", quantity: 40 }]); // 24000 >= 20000
    expect(q.deliveryCents).toBe(0);
  });

  it("lists items a supplier does not stock and ranks complete quotes first", () => {
    const basket = [
      { productId: "cooking-oil-2l", quantity: 12 },
      { productId: "bread-loaf", quantity: 10 },
    ];
    const qc = quoteSupplier(c, basket);
    expect(qc.missing).toEqual(["bread-loaf"]);
    expect(qc.complete).toBe(false);
    const cmp = compareSuppliers(SUPPLIERS, basket);
    expect(cmp.quotes[cmp.quotes.length - 1]!.supplierId).toBe("supplier-c");
    expect(cmp.bestSupplierId).not.toBe("supplier-c");
  });

  it("picks the cheapest complete quote and reports the saving", () => {
    const basket = [{ productId: "cooking-oil-2l", quantity: 12 }];
    const cmp = compareSuppliers(SUPPLIERS, basket);
    const totals = cmp.quotes.filter((q) => q.complete).map((q) => q.totalCents);
    expect(cmp.quotes[0]!.totalCents).toBe(Math.min(...totals));
    expect(cmp.savingCents).toBe(Math.max(...totals) - Math.min(...totals));
  });

  it("ignores zero quantities", () => {
    const q = quoteSupplier(a, [{ productId: "salt-1kg", quantity: 0 }]);
    expect(q.lines).toHaveLength(0);
    expect(q.totalCents).toBe(0);
    expect(q.complete).toBe(false);
  });
});
