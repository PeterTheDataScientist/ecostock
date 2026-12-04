import { describe, expect, it } from "vitest";
import { planWithinBudget, type BudgetCandidate } from "../shared/budget";
import { SUPPLIERS } from "../shared/catalog";
import { assessApplication, buildSchedule, POLICY, simulateLenderResponse } from "../shared/financing";
import { forecastProduct, weekdayFactors } from "../shared/forecast";
import { buildHealthProfile } from "../shared/health";
import { analysePerformance } from "../shared/performance";
import { compareSuppliers, supplierPerformance, type DeliveryRecord } from "../shared/suppliers";

describe("weekday demand patterns", () => {
  // 4 weeks ending Friday 2026-12-04: Fridays and Saturdays sell double.
  const end = "2026-12-04";
  const series = Array.from({ length: 28 }, (_, i) => {
    const dow = (5 - (27 - i) + 700) % 7;
    return dow === 5 || dow === 6 ? 8 : 4;
  });

  it("needs three weeks of history before using a pattern", () => {
    expect(weekdayFactors(series.slice(-14), end)).toBeNull();
  });

  it("finds the busy days", () => {
    const f = weekdayFactors(series, end)!;
    expect(f[5]).toBeGreaterThan(1.3);
    expect(f[6]).toBeGreaterThan(1.3);
    expect(f[2]).toBeLessThan(1);
  });

  it("runs out sooner when the next days are busy, and says why", () => {
    const factors = weekdayFactors(series, end)!;
    const flat = forecastProduct({ dailySales: series, currentStock: 12, leadTimeDays: 2, packSize: 1, windowDays: 28 });
    // Today is Friday, so tomorrow (Saturday) is busy.
    const shaped = forecastProduct({ dailySales: series, currentStock: 12, leadTimeDays: 2, packSize: 1, windowDays: 28, weekdayFactors: factors, todayWeekday: 5 });
    expect(shaped.daysRemaining!).toBeLessThan(flat.daysRemaining!);
    expect(shaped.patternNote).toMatch(/Fri|Sat/);
    expect(shaped.why?.leadTimeDays).toBe(2);
  });
});

describe("supplier reliability and best value", () => {
  const basket = [{ productId: "cooking-oil-2l", quantity: 12 }];
  const history: DeliveryRecord[] = [
    { supplierId: "supplier-b", expectedOn: "2026-11-10", receivedOn: "2026-11-14", ordered: basket, received: [{ productId: "cooking-oil-2l", quantity: 8 }], rating: 2 },
    { supplierId: "supplier-b", expectedOn: "2026-11-20", receivedOn: "2026-11-23", ordered: basket, received: basket, rating: 2 },
    { supplierId: "supplier-a", expectedOn: "2026-11-12", receivedOn: "2026-11-12", ordered: basket, received: basket, rating: 5 },
  ];
  const perf = supplierPerformance(history, SUPPLIERS.map((s) => s.id));

  it("computes on-time rate, fill rate and rating", () => {
    const b = perf.get("supplier-b")!;
    expect(b.onTimeRate).toBe(0);
    expect(b.late).toBe(2);
    expect(b.fillRate).toBeCloseTo(20 / 24, 2);
    expect(perf.get("supplier-a")!.reliability).toBeGreaterThan(b.reliability);
    expect(perf.get("supplier-c")!.deliveries).toBe(0);
  });

  it("can pick a best-value supplier that is not the cheapest, with reasons", () => {
    const cmp = compareSuppliers(SUPPLIERS, basket, perf);
    const cheapest = cmp.quotes.find((q) => q.supplierId === cmp.bestSupplierId)!;
    expect(cmp.bestValueSupplierId).not.toBeNull();
    expect(cheapest.notes.join(" ")).toMatch(/Lowest total cost/);
    const b = cmp.quotes.find((q) => q.supplierId === "supplier-b")!;
    expect(b.notes.join(" ")).toMatch(/Late on 2 of 2/);
    const c = cmp.quotes.find((q) => q.supplierId === "supplier-c")!;
    expect(c.notes.join(" ")).toMatch(/Not a verified business/);
  });
});

describe("purchasing budget", () => {
  const c = (over: Partial<BudgetCandidate>): BudgetCandidate => ({
    productId: "x", name: "X", status: "reorder_now", recommendedOrderQty: 10, packSize: 10, daysRemaining: 1,
    leadTimeDays: 1, averageDailySales: 5, priceCents: 200, unitCostCents: 100, ...over,
  });

  it("buys the most urgent items first and defers the rest", () => {
    const plan = planWithinBudget(
      [
        c({ productId: "slow", name: "Slow", status: "reorder_soon", daysRemaining: 4 }),
        c({ productId: "out", name: "Out", status: "out", daysRemaining: 0 }),
        c({ productId: "now", name: "Now", status: "reorder_now", daysRemaining: 1.5 }),
      ],
      2000,
    );
    expect(plan.lines.map((l) => l.productId)).toEqual(["out", "now"]);
    expect(plan.deferred.map((d) => d.productId)).toContain("slow");
    expect(plan.totalCents).toBeLessThanOrEqual(2000);
    expect(plan.leftoverCents).toBe(2000 - plan.totalCents);
  });

  it("buys part of an order in whole packs when money is short", () => {
    const plan = planWithinBudget([c({ recommendedOrderQty: 30, packSize: 10 })], 2500);
    expect(plan.lines[0]!.quantity).toBe(20);
    expect(plan.deferred[0]!.quantity).toBe(10);
  });
});

describe("business performance", () => {
  const products = [{ id: "cooking-oil-2l", name: "Cooking oil 2L", priceCents: 450, costCents: 350, stockQty: 10 }];
  const base = { days: 7, from: "2026-11-28", to: "2026-12-04", products };

  it("computes gross profit, losses, expenses, net profit and cash flow", () => {
    const p = analysePerformance({
      ...base,
      sales: [
        { date: "2026-12-01", productId: "cooking-oil-2l", quantity: 10, totalCents: 4500, paymentMethod: "cash" },
        { date: "2026-12-02", productId: "cooking-oil-2l", quantity: 10, totalCents: 4500, paymentMethod: "ecocash" },
      ],
      purchases: [{ date: "2026-12-01", productId: "cooking-oil-2l", quantity: 12, totalCents: 4200 }],
      expenses: [{ date: "2026-12-01", category: "transport", amountCents: 500 }],
      adjustments: [{ date: "2026-12-02", productId: "cooking-oil-2l", quantity: -1, reason: "damaged" }],
    });
    expect(p.revenueCents).toBe(9000);
    expect(p.byPayment).toEqual({ cash: 4500, ecocash: 4500, other: 0 });
    expect(p.costOfSalesCents).toBe(7000);
    expect(p.grossProfitCents).toBe(2000);
    expect(p.stockLossCents).toBe(350);
    expect(p.netProfitCents).toBe(2000 - 350 - 500);
    expect(p.cashFlowCents).toBe(9000 - 4200 - 500);
    expect(p.savings?.weeklyAmountCents).toBeGreaterThan(0);
  });

  it("warns when expenses are missing", () => {
    const p = analysePerformance({ ...base, sales: [], purchases: [], expenses: [], adjustments: [] });
    expect(p.warnings.join(" ")).toMatch(/No expenses recorded/);
    expect(p.savings).toBeNull();
  });
});

describe("Business Health Profile", () => {
  const input = {
    weeklySalesCents: [30000, 32000, 31000, 33000],
    recordDays: 26,
    grossMarginPct: 22,
    netProfitCents: 15000,
    monthlyTurnover: 4.5,
    weeklyNetCashFlowCents: 6000,
    existingDebtWeeklyCents: 0,
    ecocashWeeklyCents: null,
  };

  it("works without EcoCash history", () => {
    const p = buildHealthProfile(input);
    expect(p.ecocashIncluded).toBe(false);
    expect(p.components.map((c) => c.key)).not.toContain("ecocash");
    expect(p.score).toBeGreaterThanOrEqual(75);
    expect(p.band).toBe("Strong");
    expect(p.disclaimer).toMatch(/does not approve or decline/);
  });

  it("adds EcoCash only when shared, as supporting evidence", () => {
    const p = buildHealthProfile({ ...input, ecocashWeeklyCents: Array(12).fill(20000) });
    expect(p.ecocashIncluded).toBe(true);
    expect(p.components.find((c) => c.key === "ecocash")?.detail).toMatch(/supporting evidence/);
  });

  it("counts existing debts and losses", () => {
    const weak = buildHealthProfile({ ...input, netProfitCents: -500, existingDebtWeeklyCents: 5000, recordDays: 6 });
    expect(weak.score).toBeLessThan(55);
    expect(weak.band).toBe("Building");
  });
});

describe("responsible financing", () => {
  const base = {
    orderTotalCents: 30000,
    ownContributionCents: 10000,
    weeklyNetCashFlowCents: 12000,
    existingDebtWeeklyCents: 0,
    consentShareProfile: true,
    profileScore: 80,
    startDate: "2026-12-04",
    weeklySavingCents: 2000,
  };

  it("shows the full cost and dated weekly instalments before anything is sent", () => {
    const a = assessApplication(base);
    expect(a.requestedCents).toBe(20000);
    expect(a.feeCents).toBe(1000);
    expect(a.totalRepayCents).toBe(20000 + 1000 + POLICY.adminFeeCents);
    expect(a.schedule).toHaveLength(6);
    expect(a.schedule[0]!.dueOn).toBe("2026-12-11");
    expect(a.schedule.reduce((s, i) => s + i.amountCents, 0)).toBe(a.totalRepayCents);
    expect(a.recommendation).toBe("apply");
    expect(a.repaymentMethod).toMatch(/No automatic deductions/);
  });

  it("counts existing debts and suggests a smaller order when the full amount is not affordable", () => {
    const a = assessApplication({ ...base, weeklyNetCashFlowCents: 9000, existingDebtWeeklyCents: 2000 });
    expect(a.availableWeeklyCents).toBe(7000);
    expect(a.recommendation).toBe("apply_smaller");
    expect(a.maxAffordablePrincipalCents).toBeLessThan(20000);
    expect(a.alternatives[0]).toMatch(/Order about/);
  });

  it("recommends saving first, or not borrowing, when cash flow is too thin", () => {
    expect(assessApplication({ ...base, weeklyNetCashFlowCents: 2000 }).recommendation).toBe("save_first");
    expect(assessApplication({ ...base, weeklyNetCashFlowCents: 0, weeklySavingCents: null }).recommendation).toBe("do_not_borrow");
  });

  it("needs consent and a fair own contribution", () => {
    expect(assessApplication({ ...base, consentShareProfile: false }).recommendation).toBe("needs_consent");
    expect(assessApplication({ ...base, ownContributionCents: 2000 }).recommendation).toBe("increase_contribution");
  });

  it("splits odd cents onto the last instalment", () => {
    const s = buildSchedule(1001, 6, "2026-12-04");
    expect(s.reduce((a, i) => a + i.amountCents, 0)).toBe(1001);
    expect(s[5]!.amountCents).toBeGreaterThan(s[0]!.amountCents);
  });

  it("simulates the lender: approve, approve smaller, or refer", () => {
    expect(simulateLenderResponse(assessApplication(base), 80, base.startDate).decision).toBe("approved");
    const smaller = simulateLenderResponse(assessApplication({ ...base, weeklyNetCashFlowCents: 9000, existingDebtWeeklyCents: 2000 }), 80, base.startDate);
    expect(smaller.decision).toBe("approved_smaller");
    expect(smaller.schedule.reduce((s, i) => s + i.amountCents, 0)).toBe(smaller.totalRepayCents);
    expect(simulateLenderResponse(assessApplication(base), 40, base.startDate).decision).toBe("referred");
  });
});

describe("honest cost of credit", () => {
  it("shows the true rate of a flat fee repaid weekly, higher than the flat fee suggests", async () => {
    const { effectiveRates } = await import("../shared/financing");
    const a = assessApplication({ orderTotalCents: 30000, ownContributionCents: 10000, weeklyNetCashFlowCents: 12000, existingDebtWeeklyCents: 0, consentShareProfile: true, profileScore: 80, startDate: "2026-12-04", weeklySavingCents: null });
    // $200 borrowed, $211 repaid over 6 weeks: about 1.5% a week, so roughly 6 to 8% a month.
    expect(a.monthlyRateEquivalentPct).toBeGreaterThan(6);
    expect(a.monthlyRateEquivalentPct).toBeLessThan(8);
    expect(a.annualRatePct).toBeGreaterThan(100);
    expect(effectiveRates(0, [])).toEqual({ monthlyRateEquivalentPct: 0, annualRatePct: 0 });
    // A loan with no cost has a zero rate.
    expect(effectiveRates(600, buildSchedule(600, 6, "2026-12-04")).monthlyRateEquivalentPct).toBe(0);
  });
});
