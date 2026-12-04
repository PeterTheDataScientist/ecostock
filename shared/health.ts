/**
 * EcoStock Business Health Profile.
 *
 * A broad, explainable picture of how the business is doing, built from the
 * trader's own records (cash and EcoCash sales, purchases, expenses, stock).
 * EcoCash statement history is an optional extra that the trader can choose to
 * share. The profile helps a licensed lender understand the business; it never
 * approves or declines anyone on its own.
 */

export interface HealthInput {
  /** Total sales per week (all payment methods), oldest first. Ideally 4 weeks. */
  weeklySalesCents: number[];
  /** Days with at least one record in the last 28 days. */
  recordDays: number;
  grossMarginPct: number;
  netProfitCents: number;
  /** Units sold in 28 days divided by units currently on hand. */
  monthlyTurnover: number;
  weeklyNetCashFlowCents: number;
  existingDebtWeeklyCents: number;
  /** Weekly EcoCash receipts, oldest first, only when the trader has agreed to share them. */
  ecocashWeeklyCents: number[] | null;
}

export interface HealthComponent {
  key: string;
  label: string;
  score: number;
  weight: number;
  detail: string;
}

export interface HealthProfile {
  score: number;
  band: "Strong" | "Developing" | "Building";
  components: HealthComponent[];
  ecocashIncluded: boolean;
  summary: string;
  disclaimer: string;
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

export function buildHealthProfile(input: HealthInput): HealthProfile {
  const weeks = input.weeklySalesCents;
  const mean = weeks.length ? weeks.reduce((a, b) => a + b, 0) / weeks.length : 0;
  const sd = weeks.length > 1 ? Math.sqrt(weeks.reduce((a, w) => a + (w - mean) ** 2, 0) / (weeks.length - 1)) : 0;
  const cv = mean > 0 ? sd / mean : 1;

  const components: HealthComponent[] = [
    {
      key: "consistency",
      label: "Steady sales",
      score: clamp((1 - Math.min(cv, 1)) * 100),
      weight: 20,
      detail: mean > 0 ? `About ${usd(mean)} of sales a week, ${cv <= 0.25 ? "steady" : "varying"} from week to week.` : "No sales recorded yet.",
    },
    {
      key: "records",
      label: "Record keeping",
      score: clamp((input.recordDays / 28) * 100),
      weight: 15,
      detail: `Records on ${input.recordDays} of the last 28 days.`,
    },
    {
      key: "profitability",
      label: "Profitability",
      score: clamp(input.netProfitCents <= 0 ? 15 : Math.min(100, (input.grossMarginPct / 25) * 100)),
      weight: 25,
      detail:
        input.netProfitCents > 0
          ? `Gross margin ${input.grossMarginPct}%, estimated profit ${usd(input.netProfitCents)} over 28 days.`
          : "Recorded costs are higher than gross profit, so the business is not yet making a profit on paper.",
    },
    {
      key: "turnover",
      label: "Stock turnover",
      score: clamp((input.monthlyTurnover / 4) * 100),
      weight: 15,
      detail: `Stock on the shelf sells through about ${input.monthlyTurnover} times a month (4 or more is healthy for a tuckshop).`,
    },
    {
      key: "cashflow",
      label: "Cash flow after existing debts",
      score: clamp(
        input.weeklyNetCashFlowCents <= 0
          ? 0
          : ((input.weeklyNetCashFlowCents - input.existingDebtWeeklyCents) / input.weeklyNetCashFlowCents) * 100,
      ),
      weight: 25,
      detail:
        input.existingDebtWeeklyCents > 0
          ? `About ${usd(input.weeklyNetCashFlowCents)} a week left after costs, with ${usd(input.existingDebtWeeklyCents)} already going to other debts.`
          : `About ${usd(input.weeklyNetCashFlowCents)} a week left after costs, and no other debts declared.`,
    },
  ];

  const ecocashIncluded = Array.isArray(input.ecocashWeeklyCents) && input.ecocashWeeklyCents.length > 0;
  if (ecocashIncluded) {
    const active = input.ecocashWeeklyCents!.filter((w) => w > 0).length;
    components.push({
      key: "ecocash",
      label: "EcoCash activity (shared with consent)",
      score: clamp((active / input.ecocashWeeklyCents!.length) * 100),
      weight: 10,
      detail: `EcoCash payments received in ${active} of the last ${input.ecocashWeeklyCents!.length} weeks. Used as supporting evidence only, since some receipts can be personal transfers.`,
    });
  }

  const totalWeight = components.reduce((a, c) => a + c.weight, 0);
  const score = Math.round(components.reduce((a, c) => a + c.score * c.weight, 0) / totalWeight);
  const band = score >= 75 ? "Strong" : score >= 55 ? "Developing" : "Building";
  const weakest = [...components].sort((a, b) => a.score - b.score)[0]!;

  return {
    score,
    band,
    components,
    ecocashIncluded,
    summary:
      band === "Strong"
        ? `A well-run, active business. The area to watch is ${weakest.label.toLowerCase()}.`
        : band === "Developing"
          ? `A working business with room to strengthen ${weakest.label.toLowerCase()}.`
          : `Keep recording daily for a few weeks. ${weakest.label} is the main gap right now.`,
    disclaimer:
      "This profile helps a licensed lender understand the business. It does not approve or decline anyone, and works without EcoCash history.",
  };
}
