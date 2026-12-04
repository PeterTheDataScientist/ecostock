import { describe, expect, it } from "vitest";
import { financedOrderProblem, financedOrderSplit, PAID_BY_BANK } from "../shared/financing";
import { buildHealthProfile } from "../shared/health";
import { econetValue, repaymentRecord } from "../shared/partner";

describe("stock loan pays the supplier", () => {
  const loan = { loanStatus: "accepted", approvedCents: 20000, ownContributionCents: 10000, ordersAlreadyPlaced: 0 };

  it("lets the bank pay up to the approved amount and the trader the rest", () => {
    expect(financedOrderSplit(15000, 20000)).toEqual({ bankPaysCents: 15000, traderPaysCents: 0 });
    expect(financedOrderSplit(26000, 20000)).toEqual({ bankPaysCents: 20000, traderPaysCents: 6000 });
    expect(PAID_BY_BANK).toBe("Paid to supplier by Demo Partner Bank (simulated)");
  });

  it("allows an order up to the approved amount plus the trader's own money", () => {
    expect(financedOrderProblem({ ...loan, orderTotalCents: 30000 })).toBeNull();
    const over = financedOrderProblem({ ...loan, orderTotalCents: 30001 });
    expect(over?.status).toBe(422);
    expect(over?.message).toMatch(/at most \$300\.00: \$200\.00 from the bank plus your own \$100\.00/);
  });

  it("allows one order per loan, and only once the offer is accepted", () => {
    expect(financedOrderProblem({ ...loan, orderTotalCents: 100, ordersAlreadyPlaced: 1 })).toMatchObject({ status: 409 });
    expect(financedOrderProblem({ ...loan, orderTotalCents: 100, loanStatus: "submitted" })).toMatchObject({ status: 422, message: /not been accepted/ });
  });
});

describe("repayment record", () => {
  const schedule = [1, 2, 3, 4].map((n) => ({ number: n, dueOn: `2026-12-${String(10 + n).padStart(2, "0")}`, amountCents: 3500 }));

  it("counts on time, late, overdue and upcoming instalments", () => {
    const payments = [
      { number: 1, paidOn: "2026-12-11", amountCents: 3500 },
      { number: 2, paidOn: "2026-12-13", amountCents: 3500 },
    ];
    expect(repaymentRecord(schedule, payments, "2026-12-14")).toEqual({ made: 2, onTime: 1, late: 1, overdue: 1, upcoming: 1 });
  });
});

describe("value to Econet, one sample shop", () => {
  it("works out the EcoCash share, EcoCash per week, stock financed and repayments on time", () => {
    const v = econetValue({
      sales: [
        { paymentMethod: "cash", totalCents: 60000 },
        { paymentMethod: "ecocash", totalCents: 40000 },
      ],
      days: 28,
      financedOrders: [{ bankPaysCents: 20000 }],
      repayments: [{ made: 2, onTime: 2, late: 0, overdue: 0, upcoming: 4 }],
    });
    expect(v).toEqual({
      ecocashSharePct: 40,
      ecocashPerWeekCents: 10000,
      takingsPerWeekCents: 25000,
      stockFinancedCents: 20000,
      financedOrders: 1,
      repaymentsMade: 2,
      repaymentsOnTime: 2,
    });
  });

  it("reports zeros, not invented figures, for a shop with no records", () => {
    expect(econetValue({ sales: [], days: 28, financedOrders: [], repayments: [] })).toMatchObject({ ecocashSharePct: 0, stockFinancedCents: 0, repaymentsMade: 0 });
  });
});

describe("trust in the Business Health Profile", () => {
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

  it("labels typed records as self-reported", () => {
    const p = buildHealthProfile(input);
    expect(p.components.every((c) => c.evidence === "self-reported")).toBe(true);
    expect(p.verifiedWeightPct).toBe(0);
  });

  it("labels EcoCash receipts and supplier-confirmed deliveries as verified", () => {
    const p = buildHealthProfile({ ...input, ecocashWeeklyCents: Array(12).fill(20000), purchases: { totalCents: 40000, confirmedCents: 30000 } });
    const byKey = Object.fromEntries(p.components.map((c) => [c.key, c]));
    expect(byKey.ecocash).toMatchObject({ evidence: "verified", source: "EcoCash receipts, shared with consent" });
    expect(byKey.deliveries).toMatchObject({ evidence: "verified", source: "Supplier-confirmed deliveries", score: 75 });
    expect(byKey.consistency!.evidence).toBe("self-reported");
    expect(p.verifiedWeightPct).toBe(Math.round((20 / 120) * 100));
  });

  it("adds the deliveries component only when some stock arrived through supplier orders", () => {
    expect(buildHealthProfile({ ...input, purchases: { totalCents: 40000, confirmedCents: 0 } }).components.map((c) => c.key)).not.toContain("deliveries");
  });

  it("tells the bank to weigh verified data more", () => {
    const p = buildHealthProfile(input);
    expect(p.disclaimer).toMatch(/does not approve or decline/);
    expect(p.disclaimer).toMatch(/bank should give verified data more weight/);
  });
});
