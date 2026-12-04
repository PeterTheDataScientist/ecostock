/**
 * SIMULATED stock financing. No real money moves and the lender is fictional.
 *
 * The real-world shape this models: under the RBZ 2026 Monetary Policy
 * Statement (paragraph 255(iii)), nano loans offered through mobile money must
 * be underwritten by a registered bank. So EcoStock never lends. It prepares an
 * explainable assessment from the trader's EcoCash receipts, a partner bank
 * makes the decision, the bank pays the supplier directly, and repayment is a
 * capped share of daily EcoCash takings.
 *
 * Every rule is a named constant so the policy is easy to read and change.
 */

export const POLICY = {
  lenderName: "Demo Partner Bank (fictional, simulated)",
  minOwnContributionShare: 0.25,
  minActiveWeeks: 8,
  historyWeeks: 12,
  limitShareOfMonthlyReceipts: 0.4,
  maxLoanCents: 50000,
  feeRate: 0.05,
  termDays: 42,
  sweepShareOfDailyReceipts: 0.15,
  minScore: 60,
} as const;

export interface FinancingInput {
  /** Daily EcoCash receipts in cents, oldest first. Ideally 84 days. */
  dailyReceiptsCents: number[];
  orderTotalCents: number;
  ownContributionCents: number;
  consent: boolean;
}

export interface Reason {
  ok: boolean;
  text: string;
}

export type Decision = "approved" | "approved_reduced" | "referred" | "needs_consent" | "invalid";

export interface FinancingResult {
  simulated: true;
  lenderName: string;
  decision: Decision;
  requestedCents: number;
  approvedCents: number;
  score: number | null;
  reasons: Reason[];
  terms: {
    feeCents: number;
    totalRepayCents: number;
    sweepPercent: number;
    estimatedDaysToRepay: number | null;
    termDays: number;
  } | null;
  metrics: {
    activeWeeks: number;
    averageWeeklyReceiptsCents: number;
    creditLimitCents: number;
    trendRatio: number;
  } | null;
}

const floorTo = (cents: number, step: number) => Math.floor(cents / step) * step;

export function weeklyTotals(dailyCents: number[], weeks: number): number[] {
  const days = dailyCents.slice(-weeks * 7);
  const padded = Array(Math.max(0, weeks * 7 - days.length)).fill(0).concat(days) as number[];
  const totals: number[] = [];
  for (let w = 0; w < weeks; w++) {
    totals.push(padded.slice(w * 7, w * 7 + 7).reduce((a, b) => a + b, 0));
  }
  return totals;
}

export function assessFinancing(input: FinancingInput): FinancingResult {
  const requestedCents = input.orderTotalCents - input.ownContributionCents;
  const base = {
    simulated: true as const,
    lenderName: POLICY.lenderName,
    requestedCents,
  };

  if (!input.consent) {
    return {
      ...base,
      decision: "needs_consent",
      approvedCents: 0,
      score: null,
      reasons: [{ ok: false, text: "The trader has not agreed to share EcoCash receipt history, so nothing was checked." }],
      terms: null,
      metrics: null,
    };
  }
  if (input.orderTotalCents <= 0 || input.ownContributionCents < 0 || requestedCents <= 0) {
    return {
      ...base,
      decision: "invalid",
      approvedCents: 0,
      score: null,
      reasons: [{ ok: false, text: "The order total must be more than the trader's own contribution." }],
      terms: null,
      metrics: null,
    };
  }

  const weeks = weeklyTotals(input.dailyReceiptsCents, POLICY.historyWeeks);
  const activeWeeks = weeks.filter((w) => w > 0).length;
  const avgWeekly = weeks.reduce((a, b) => a + b, 0) / POLICY.historyWeeks;
  const meanActive = activeWeeks ? weeks.filter((w) => w > 0).reduce((a, b) => a + b, 0) / activeWeeks : 0;
  const sd = activeWeeks > 1
    ? Math.sqrt(weeks.filter((w) => w > 0).reduce((a, w) => a + (w - meanActive) ** 2, 0) / (activeWeeks - 1))
    : 0;
  const cv = meanActive > 0 ? sd / meanActive : 1;
  const recent = weeks.slice(-4).reduce((a, b) => a + b, 0) / 4;
  const earlier = weeks.slice(0, -4).reduce((a, b) => a + b, 0) / Math.max(1, weeks.length - 4);
  const trendRatio = earlier > 0 ? recent / earlier : recent > 0 ? 1.5 : 0;
  const ownShare = input.ownContributionCents / input.orderTotalCents;

  // Score out of 100: activity 40, consistency 30, trend 20, own stake 10.
  const activityPts = (activeWeeks / POLICY.historyWeeks) * 40;
  const consistencyPts = (1 - Math.min(cv, 1)) * 30;
  const trendPts = ((Math.min(Math.max(trendRatio, 0.5), 1.5) - 0.5) / 1.0) * 20;
  const stakePts = ownShare >= 1 / 3 ? 10 : ownShare >= POLICY.minOwnContributionShare ? 5 : 0;
  const score = Math.round(activityPts + consistencyPts + trendPts + stakePts);

  // Two caps, and the lower one wins: a share of monthly takings, and what the
  // capped daily sweep can repay (principal plus fee) within the term.
  const dailySweepCents = (avgWeekly / 7) * POLICY.sweepShareOfDailyReceipts;
  const affordablePrincipal = (dailySweepCents * POLICY.termDays) / (1 + POLICY.feeRate);
  const creditLimitCents = Math.min(
    POLICY.maxLoanCents,
    floorTo(avgWeekly * 4 * POLICY.limitShareOfMonthlyReceipts, 1000),
    floorTo(affordablePrincipal, 1000),
  );

  const reasons: Reason[] = [];
  const usd = (c: number) => `$${(c / 100).toFixed(2)}`;
  const activeOk = activeWeeks >= POLICY.minActiveWeeks;
  reasons.push({
    ok: activeOk,
    text: `EcoCash payments received in ${activeWeeks} of the last ${POLICY.historyWeeks} weeks (needs ${POLICY.minActiveWeeks}).`,
  });
  reasons.push({
    ok: cv <= 0.6,
    text: cv <= 0.6 ? "Weekly takings are steady." : "Weekly takings swing a lot from week to week.",
  });
  reasons.push({
    ok: trendRatio >= 0.9,
    text: trendRatio >= 0.9
      ? "Recent weeks are as strong as or stronger than earlier weeks."
      : "Recent weeks are weaker than earlier weeks.",
  });
  const stakeOk = ownShare >= POLICY.minOwnContributionShare;
  reasons.push({
    ok: stakeOk,
    text: `Trader pays ${usd(input.ownContributionCents)} of the ${usd(input.orderTotalCents)} order (${Math.round(ownShare * 100)}%, needs at least ${POLICY.minOwnContributionShare * 100}%).`,
  });
  const withinLimit = requestedCents <= creditLimitCents;
  reasons.push({
    ok: withinLimit,
    text: `Credit limit from EcoCash history is ${usd(creditLimitCents)} (the most the daily repayment can clear in ${POLICY.termDays} days); ${usd(requestedCents)} was requested.`,
  });

  const eligible = activeOk && stakeOk && score >= POLICY.minScore && creditLimitCents > 0;
  const approvedCents = !eligible ? 0 : withinLimit ? requestedCents : creditLimitCents;
  const decision: Decision = !eligible ? "referred" : withinLimit ? "approved" : "approved_reduced";

  let terms: FinancingResult["terms"] = null;
  if (approvedCents > 0) {
    const feeCents = Math.round(approvedCents * POLICY.feeRate);
    const totalRepayCents = approvedCents + feeCents;
    const estimatedDaysToRepay = dailySweepCents > 0 ? Math.ceil(totalRepayCents / dailySweepCents) : null;
    terms = {
      feeCents,
      totalRepayCents,
      sweepPercent: POLICY.sweepShareOfDailyReceipts * 100,
      estimatedDaysToRepay,
      termDays: POLICY.termDays,
    };
    reasons.push({
      ok: estimatedDaysToRepay !== null && estimatedDaysToRepay <= POLICY.termDays,
      text: `Repaying ${usd(totalRepayCents)} (including a ${usd(feeCents)} fee) at ${POLICY.sweepShareOfDailyReceipts * 100}% of daily EcoCash takings takes about ${estimatedDaysToRepay ?? "unknown"} days, within the ${POLICY.termDays}-day term.`,
    });
  }
  if (!eligible) {
    reasons.push({ ok: false, text: `Score ${score}/100 with the checks above, so the request goes to the bank for a manual review.` });
  }

  return {
    ...base,
    decision,
    approvedCents,
    score,
    reasons,
    terms,
    metrics: {
      activeWeeks,
      averageWeeklyReceiptsCents: Math.round(avgWeekly),
      creditLimitCents,
      trendRatio: Math.round(trendRatio * 100) / 100,
    },
  };
}
