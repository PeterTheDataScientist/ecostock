import { describe, expect, it } from "vitest";
import { assessFinancing, POLICY, weeklyTotals } from "../shared/financing";

// 84 days of steady receipts: $40 a day -> $280 a week.
const steady = Array(84).fill(4000);

describe("simulated financing", () => {
  it("never assesses without consent", () => {
    const r = assessFinancing({ dailyReceiptsCents: steady, orderTotalCents: 30000, ownContributionCents: 10000, consent: false });
    expect(r.decision).toBe("needs_consent");
    expect(r.score).toBeNull();
    expect(r.metrics).toBeNull();
    expect(r.simulated).toBe(true);
  });

  it("approves the $100 + $200 demo case for a steady trader, with explainable reasons and capped repayment", () => {
    const r = assessFinancing({ dailyReceiptsCents: steady, orderTotalCents: 30000, ownContributionCents: 10000, consent: true });
    expect(r.requestedCents).toBe(20000);
    expect(r.decision).toBe("approved");
    expect(r.approvedCents).toBe(20000);
    expect(r.score).toBeGreaterThanOrEqual(POLICY.minScore);
    expect(r.terms?.feeCents).toBe(1000);
    expect(r.terms?.totalRepayCents).toBe(21000);
    expect(r.terms?.sweepPercent).toBe(15);
    expect(r.reasons.length).toBeGreaterThanOrEqual(5);
    expect(r.lenderName).toMatch(/fictional/i);
    expect(r.terms!.estimatedDaysToRepay!).toBeLessThanOrEqual(POLICY.termDays);
    expect(r.reasons.every((x) => x.ok)).toBe(true);
  });

  it("reduces the amount to the credit limit when the request is too large", () => {
    const r = assessFinancing({ dailyReceiptsCents: steady, orderTotalCents: 70000, ownContributionCents: 20000, consent: true });
    // monthly cap = 280 x 4 x 0.4 = $448 -> $440; affordability cap = $6/day x 42 / 1.05 = $240. Lower wins.
    expect(r.metrics?.creditLimitCents).toBe(24000);
    expect(r.decision).toBe("approved_reduced");
    expect(r.approvedCents).toBe(24000);
    expect(r.terms!.estimatedDaysToRepay!).toBeLessThanOrEqual(POLICY.termDays);
  });

  it("refers traders with too little history to the bank", () => {
    const sparse = Array(84).fill(0).map((_, i) => (i > 60 ? 4000 : 0)); // only ~3 active weeks
    const r = assessFinancing({ dailyReceiptsCents: sparse, orderTotalCents: 30000, ownContributionCents: 10000, consent: true });
    expect(r.decision).toBe("referred");
    expect(r.approvedCents).toBe(0);
    expect(r.reasons.some((x) => !x.ok)).toBe(true);
  });

  it("requires the trader's own contribution", () => {
    const r = assessFinancing({ dailyReceiptsCents: steady, orderTotalCents: 30000, ownContributionCents: 3000, consent: true });
    expect(r.decision).toBe("referred");
  });

  it("rejects an order smaller than the contribution", () => {
    const r = assessFinancing({ dailyReceiptsCents: steady, orderTotalCents: 10000, ownContributionCents: 10000, consent: true });
    expect(r.decision).toBe("invalid");
  });

  it("groups receipts into weeks, padding short histories with zeros", () => {
    expect(weeklyTotals(Array(14).fill(1), 3)).toEqual([0, 7, 7]);
  });
});
