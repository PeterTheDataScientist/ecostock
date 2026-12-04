/**
 * Responsible stock financing. SIMULATED: no real money moves and the lender
 * is fictional.
 *
 * Principles (from the team's design review):
 *  - EcoStock never lends. Under the RBZ 2026 Monetary Policy Statement
 *    (paragraph 255(iii)) nano loans offered through mobile money must be
 *    underwritten by a registered bank. EcoStock prepares an application and a
 *    Business Health Profile; a licensed lender assesses and decides.
 *  - Show everything before the trader commits: amount needed, own
 *    contribution, amount requested, fees, total repayment and dated instalments.
 *  - Affordability uses estimated cash flow after costs and existing debts,
 *    not just takings. Sometimes the right advice is a smaller order, saving
 *    first, or not borrowing now.
 *  - Repayment is fixed weekly instalments agreed with the lender and paid
 *    through an authorised channel. No automatic deductions from takings.
 *
 * Every rule is a named constant so the policy is easy to read and change.
 */
import { addDaysToDate } from "./dates";

export const POLICY = {
  lenderName: "Demo Partner Bank (fictional, simulated)",
  termWeeks: 6,
  /** Illustrative flat fee for the whole term. Real terms come from the lender. */
  feeRate: 0.05,
  adminFeeCents: 100,
  minOwnContributionShare: 0.25,
  /** Instalment must be at most this share of weekly cash flow left after existing debts. */
  maxInstalmentShare: 0.35,
  maxLoanCents: 50000,
  /** Profile score a (simulated) lender looks for. */
  minProfileScore: 55,
} as const;

export interface Instalment {
  number: number;
  dueOn: string;
  amountCents: number;
}

export type Recommendation =
  | "apply"
  | "apply_smaller"
  | "increase_contribution"
  | "save_first"
  | "do_not_borrow"
  | "needs_consent"
  | "invalid";

export interface Check {
  ok: boolean;
  text: string;
}

export interface ApplicationInput {
  orderTotalCents: number;
  ownContributionCents: number;
  /** Estimated weekly cash left after stock purchases and expenses (from Performance). */
  weeklyNetCashFlowCents: number;
  /** What the trader already pays each week on other loans or credit. */
  existingDebtWeeklyCents: number;
  /** Trader agreed to share the Business Health Profile with the lender. */
  consentShareProfile: boolean;
  profileScore: number;
  /** First instalment is due one week after this date (YYYY-MM-DD). */
  startDate: string;
  /** Suggested weekly saving from Performance, used for the "save first" option. */
  weeklySavingCents: number | null;
}

export interface Application {
  simulated: true;
  lenderName: string;
  orderTotalCents: number;
  ownContributionCents: number;
  requestedCents: number;
  feeCents: number;
  adminFeeCents: number;
  totalRepayCents: number;
  /** The flat fee expressed as a rough monthly rate, so it can be compared. */
  /** Effective cost of the loan per month, counting that the balance falls each week (true rate, not the flat fee). */
  monthlyRateEquivalentPct: number;
  /** The same effective cost over a year, for comparison with bank rates. */
  annualRatePct: number;
  schedule: Instalment[];
  weeklyInstalmentCents: number;
  availableWeeklyCents: number;
  /** Instalment as a share of weekly cash left after existing debts. */
  affordabilityPct: number | null;
  maxAffordablePrincipalCents: number;
  recommendation: Recommendation;
  advice: string;
  alternatives: string[];
  checks: Check[];
  repaymentMethod: string;
}

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
const floorTo = (c: number, step: number) => Math.floor(c / step) * step;

export function buildSchedule(totalCents: number, weeks: number, startDate: string): Instalment[] {
  const base = Math.floor(totalCents / weeks);
  const remainder = totalCents - base * weeks;
  return Array.from({ length: weeks }, (_, i) => ({
    number: i + 1,
    dueOn: addDaysToDate(startDate, 7 * (i + 1)),
    // Any odd cents go on the last instalment so the total is exact.
    amountCents: base + (i === weeks - 1 ? remainder : 0),
  }));
}

/**
 * Effective interest rate of a flat-fee loan repaid in weekly instalments.
 * A flat 5% over 6 weeks looks small, but the trader repays part of the
 * money every week, so the true cost per month is higher. We solve for the
 * weekly internal rate of return by bisection and convert it to monthly and
 * yearly figures, so the cost is shown honestly (truth-in-lending practice).
 */
export function effectiveRates(principalCents: number, schedule: Instalment[]): { monthlyRateEquivalentPct: number; annualRatePct: number } {
  if (principalCents <= 0 || schedule.length === 0) return { monthlyRateEquivalentPct: 0, annualRatePct: 0 };
  const pv = (r: number) => schedule.reduce((acc, inst, i) => acc + inst.amountCents / (1 + r) ** (i + 1), 0);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > principalCents) lo = mid;
    else hi = mid;
  }
  const weekly = (lo + hi) / 2;
  const round1 = (n: number) => Math.round(n * 1000) / 10;
  return { monthlyRateEquivalentPct: round1((1 + weekly) ** (52 / 12) - 1), annualRatePct: round1((1 + weekly) ** 52 - 1) };
}

export function costOf(principalCents: number) {
  const feeCents = Math.round(principalCents * POLICY.feeRate);
  return { feeCents, totalRepayCents: principalCents + feeCents + POLICY.adminFeeCents };
}

export function assessApplication(input: ApplicationInput): Application {
  const requestedCents = input.orderTotalCents - input.ownContributionCents;
  const { feeCents, totalRepayCents } = costOf(Math.max(0, requestedCents));
  const schedule = requestedCents > 0 ? buildSchedule(totalRepayCents, POLICY.termWeeks, input.startDate) : [];
  const weeklyInstalmentCents = schedule[0]?.amountCents ?? 0;
  const availableWeeklyCents = Math.max(0, input.weeklyNetCashFlowCents - input.existingDebtWeeklyCents);
  const affordabilityPct = availableWeeklyCents > 0 ? Math.round((weeklyInstalmentCents / availableWeeklyCents) * 100) : null;
  const maxTotal = availableWeeklyCents * POLICY.maxInstalmentShare * POLICY.termWeeks;
  const maxAffordablePrincipalCents = Math.min(
    POLICY.maxLoanCents,
    Math.max(0, floorTo((maxTotal - POLICY.adminFeeCents) / (1 + POLICY.feeRate), 1000)),
  );
  const ownShare = input.orderTotalCents > 0 ? input.ownContributionCents / input.orderTotalCents : 0;

  const checks: Check[] = [
    {
      ok: input.consentShareProfile,
      text: input.consentShareProfile
        ? "You agreed to share your Business Health Profile with the lender."
        : "You have not agreed to share your Business Health Profile, so nothing was sent.",
    },
    {
      ok: ownShare >= POLICY.minOwnContributionShare,
      text: `You pay ${usd(input.ownContributionCents)} of ${usd(input.orderTotalCents)} (${Math.round(ownShare * 100)}%; lenders usually want at least ${POLICY.minOwnContributionShare * 100}%).`,
    },
    {
      ok: affordabilityPct !== null && affordabilityPct <= POLICY.maxInstalmentShare * 100,
      text:
        affordabilityPct === null
          ? "No spare weekly cash after costs and existing debts, so any loan would be hard to repay."
          : `The ${usd(weeklyInstalmentCents)} weekly instalment is ${affordabilityPct}% of the ${usd(availableWeeklyCents)} you have left each week after costs and other debts (safe limit ${POLICY.maxInstalmentShare * 100}%).`,
    },
    {
      ok: input.existingDebtWeeklyCents === 0,
      text:
        input.existingDebtWeeklyCents === 0
          ? "No other debts declared."
          : `You already pay ${usd(input.existingDebtWeeklyCents)} a week on other debts; this is counted.`,
    },
    {
      ok: input.profileScore >= POLICY.minProfileScore,
      text: `Business Health Profile score ${input.profileScore}/100.`,
    },
  ];

  let recommendation: Recommendation;
  let advice: string;
  const alternatives: string[] = [];
  if (input.orderTotalCents <= 0 || requestedCents <= 0) {
    recommendation = "invalid";
    advice = "Your own money already covers this order, so there is no need to borrow.";
  } else if (!input.consentShareProfile) {
    recommendation = "needs_consent";
    advice = "Tick the consent box to prepare an application. Without it, nothing is shared.";
  } else if (ownShare < POLICY.minOwnContributionShare) {
    recommendation = "increase_contribution";
    advice = `Put in at least ${usd(Math.ceil(input.orderTotalCents * POLICY.minOwnContributionShare))} of your own money first.`;
  } else if (affordabilityPct !== null && affordabilityPct <= POLICY.maxInstalmentShare * 100) {
    recommendation = "apply";
    advice = "The repayments fit your cash flow. You can send this application to the partner bank, which makes the decision.";
  } else if (maxAffordablePrincipalCents >= requestedCents * 0.5 && maxAffordablePrincipalCents > 0) {
    recommendation = "apply_smaller";
    advice = `The full ${usd(requestedCents)} would stretch your cash flow. A smaller order with about ${usd(maxAffordablePrincipalCents)} of financing would be safer.`;
    alternatives.push(`Order about ${usd(input.ownContributionCents + maxAffordablePrincipalCents)} of stock instead, and borrow ${usd(maxAffordablePrincipalCents)}.`);
  } else if (input.weeklySavingCents && input.weeklySavingCents > 0) {
    recommendation = "save_first";
    const weeks = Math.ceil(requestedCents / input.weeklySavingCents);
    advice = `Borrowing now would be risky for your cash flow. Saving ${usd(input.weeklySavingCents)} a week covers the gap in about ${weeks} weeks.`;
  } else {
    recommendation = "do_not_borrow";
    advice = "Your records show no spare cash each week right now, so borrowing is not advised. Focus on cutting costs and fast-selling stock first.";
  }
  if (recommendation !== "invalid" && recommendation !== "needs_consent") {
    if (input.weeklySavingCents && input.weeklySavingCents > 0 && recommendation !== "save_first") {
      alternatives.push(
        `Or save ${usd(input.weeklySavingCents)} a week: the ${usd(requestedCents)} gap would take about ${Math.ceil(requestedCents / input.weeklySavingCents)} weeks, with no fees.`,
      );
    }
    alternatives.push("Or use the purchasing budget on the Restock page to buy only the most urgent stock with the money you have.");
  }

  return {
    simulated: true,
    lenderName: POLICY.lenderName,
    orderTotalCents: input.orderTotalCents,
    ownContributionCents: input.ownContributionCents,
    requestedCents: Math.max(0, requestedCents),
    feeCents,
    adminFeeCents: requestedCents > 0 ? POLICY.adminFeeCents : 0,
    totalRepayCents: requestedCents > 0 ? totalRepayCents : 0,
    ...effectiveRates(Math.max(0, requestedCents), schedule),
    schedule,
    weeklyInstalmentCents,
    availableWeeklyCents,
    affordabilityPct,
    maxAffordablePrincipalCents,
    recommendation,
    advice,
    alternatives,
    checks,
    repaymentMethod:
      "Fixed weekly instalments agreed with the lender and paid through an authorised channel (for example an EcoCash merchant payment or a bank transfer). No automatic deductions from your takings.",
  };
}

export type LenderDecision = "approved" | "approved_smaller" | "referred";

export interface LenderResponse {
  simulated: true;
  lenderName: string;
  decision: LenderDecision;
  approvedCents: number;
  schedule: Instalment[];
  totalRepayCents: number;
  note: string;
}

/** A stand-in for the partner bank's own assessment, clearly labelled as a simulation. */
export function simulateLenderResponse(app: Application, profileScore: number, startDate: string): LenderResponse {
  const base = { simulated: true as const, lenderName: POLICY.lenderName };
  if (app.recommendation === "apply" && profileScore >= POLICY.minProfileScore) {
    return {
      ...base,
      decision: "approved",
      approvedCents: app.requestedCents,
      schedule: app.schedule,
      totalRepayCents: app.totalRepayCents,
      note: "Approved in this simulation. The bank would pay the supplier directly.",
    };
  }
  if (
    (app.recommendation === "apply" || app.recommendation === "apply_smaller") &&
    profileScore >= POLICY.minProfileScore &&
    app.maxAffordablePrincipalCents > 0
  ) {
    const amount = Math.min(app.requestedCents, app.maxAffordablePrincipalCents);
    const { totalRepayCents } = costOf(amount);
    return {
      ...base,
      decision: "approved_smaller",
      approvedCents: amount,
      schedule: buildSchedule(totalRepayCents, POLICY.termWeeks, startDate),
      totalRepayCents,
      note: `Approved for a smaller amount (${usd(amount)}) in this simulation, so repayments stay affordable.`,
    };
  }
  return {
    ...base,
    decision: "referred",
    approvedCents: 0,
    schedule: [],
    totalRepayCents: 0,
    note: "Referred for a person at the bank to review, in this simulation. Keep recording to strengthen your profile.",
  };
}

/* ------------------------------------------------- stock loan pays the supplier */

/** Shown on every order paid with a stock loan, and on the loan tracker. */
export const PAID_BY_BANK = "Paid to supplier by Demo Partner Bank (simulated)";

/**
 * A stock loan buys stock, never cash: the bank pays the supplier directly.
 * The bank pays up to the approved amount and the trader adds the rest from
 * the own contribution they declared.
 */
export function financedOrderSplit(totalCents: number, approvedCents: number): { bankPaysCents: number; traderPaysCents: number } {
  const bankPaysCents = Math.max(0, Math.min(totalCents, approvedCents));
  return { bankPaysCents, traderPaysCents: totalCents - bankPaysCents };
}

/** Why a restock order cannot be paid with this loan, or null when it can. */
export function financedOrderProblem(input: {
  loanStatus: string;
  orderTotalCents: number;
  approvedCents: number;
  ownContributionCents: number;
  ordersAlreadyPlaced: number;
}): { status: 409 | 422; message: string } | null {
  if (input.loanStatus !== "accepted") return { status: 422, message: "That financing offer has not been accepted." };
  if (input.ordersAlreadyPlaced > 0) return { status: 409, message: "This stock loan has already paid for an order. Each loan pays for one order." };
  const limit = input.approvedCents + input.ownContributionCents;
  if (input.orderTotalCents > limit) {
    return {
      status: 422,
      message: `This order comes to ${usd(input.orderTotalCents)}, but the stock loan covers at most ${usd(limit)}: ${usd(input.approvedCents)} from the bank plus your own ${usd(input.ownContributionCents)}. Order a little less.`,
    };
  }
  return null;
}
