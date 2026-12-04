import { describe, expect, it } from "vitest";
import { forecastProduct, mean, standardDeviation, toDailySeries } from "../shared/forecast";

describe("forecastProduct", () => {
  const steady = Array(14).fill(3); // 3 a day, no variation

  it("computes days remaining from the moving average", () => {
    const r = forecastProduct({ dailySales: steady, currentStock: 30, leadTimeDays: 2, packSize: 6 });
    expect(r.averageDailySales).toBe(3);
    expect(r.daysRemaining).toBe(10);
    expect(r.status).toBe("ok");
    expect(r.recommendedOrderQty).toBe(0);
  });

  it("flags reorder_now when stock is at or below the reorder point", () => {
    // reorder point = 3 x 2 + 0 safety = 6
    const r = forecastProduct({ dailySales: steady, currentStock: 6, leadTimeDays: 2, packSize: 6 });
    expect(r.reorderPoint).toBe(6);
    expect(r.status).toBe("reorder_now");
    expect(r.orderWithinDays).toBe(0);
  });

  it("rounds the order up to whole packs and covers lead time plus cover days", () => {
    // target = 3 x (2 + 14) = 48, shortfall 48 - 6 = 42 -> 7 packs of 6 = 42
    const r = forecastProduct({ dailySales: steady, currentStock: 6, leadTimeDays: 2, packSize: 6 });
    expect(r.recommendedOrderQty).toBe(42);
    expect(r.recommendedOrderQty % 6).toBe(0);
  });

  it("adds safety stock when sales vary", () => {
    const noisy = [1, 5, 2, 6, 1, 5, 2, 6, 1, 5, 2, 6, 1, 5];
    const r = forecastProduct({ dailySales: noisy, currentStock: 20, leadTimeDays: 2, packSize: 1 });
    expect(r.safetyStock).toBeGreaterThan(0);
    expect(r.reorderPoint).toBeGreaterThan(r.averageDailySales * 2);
  });

  it("does not say 'order soon' when the stock already covers delivery plus the cover period", () => {
    // 10 a day, 1 day delivery, cover 2 days: target 30. 35 in stock is 3.5 days, inside lead + 3, but no order is needed.
    const r = forecastProduct({ dailySales: Array(14).fill(10), currentStock: 35, leadTimeDays: 1, packSize: 10, coverDays: 2 });
    expect(r.recommendedOrderQty).toBe(0);
    expect(r.status).toBe("ok");
  });

  it("says 'order soon' with a quantity when stock will not cover the next delivery cycle", () => {
    const r = forecastProduct({ dailySales: Array(14).fill(10), currentStock: 25, leadTimeDays: 1, packSize: 10, coverDays: 2 });
    expect(r.status).toBe("reorder_soon");
    expect(r.recommendedOrderQty).toBe(10);
    expect(r.explanation).toMatch(/Order 10/);
  });

  it("marks out of stock", () => {
    const r = forecastProduct({ dailySales: steady, currentStock: 0, leadTimeDays: 2, packSize: 6 });
    expect(r.status).toBe("out");
    expect(r.recommendedOrderQty).toBeGreaterThan(0);
  });

  it("does not suggest orders for products with no recent sales", () => {
    const r = forecastProduct({ dailySales: Array(14).fill(0), currentStock: 5, leadTimeDays: 2, packSize: 6 });
    expect(r.status).toBe("no_sales");
    expect(r.daysRemaining).toBeNull();
    expect(r.recommendedOrderQty).toBe(0);
  });

  it("rejects impossible inputs", () => {
    expect(() => forecastProduct({ dailySales: steady, currentStock: -1, leadTimeDays: 2, packSize: 6 })).toThrow();
    expect(() => forecastProduct({ dailySales: steady, currentStock: 1, leadTimeDays: 2, packSize: 0 })).toThrow();
  });
});

describe("helpers", () => {
  it("mean and sample standard deviation", () => {
    expect(mean([2, 4, 6])).toBe(4);
    expect(standardDeviation([2, 4, 6])).toBe(2);
    expect(standardDeviation([5])).toBe(0);
  });

  it("zero-fills a daily series ending today", () => {
    const s = toDailySeries(
      [
        { date: "2026-12-04", quantity: 2 },
        { date: "2026-12-04", quantity: 1 },
        { date: "2026-12-02", quantity: 5 },
      ],
      "2026-12-04",
      4,
    );
    expect(s).toEqual([0, 5, 0, 3]);
  });
});
