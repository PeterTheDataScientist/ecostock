/**
 * Smart purchasing budget: when the trader cannot afford every restock, spend
 * the money where it matters most. Pure function, unit tested.
 *
 * Priority order (most important first):
 *   1. urgency: out of stock, then "order now", then "order soon"
 *   2. fewest days of stock left after allowing for delivery time
 *   3. most gross profit earned per day (fast sellers with good margins)
 */
import type { StockStatus } from "./forecast";

export interface BudgetCandidate {
  productId: string;
  name: string;
  status: StockStatus;
  recommendedOrderQty: number;
  packSize: number;
  daysRemaining: number | null;
  leadTimeDays: number;
  averageDailySales: number;
  priceCents: number;
  /** Cost per unit at the chosen supplier. */
  unitCostCents: number;
}

export interface BudgetLine {
  productId: string;
  name: string;
  quantity: number;
  costCents: number;
  reason: string;
}

export interface BudgetPlan {
  budgetCents: number;
  lines: BudgetLine[];
  deferred: { productId: string; name: string; quantity: number; reason: string }[];
  totalCents: number;
  leftoverCents: number;
}

const URGENCY: Record<StockStatus, number> = { out: 0, reorder_now: 1, reorder_soon: 2, ok: 3, no_sales: 4 };

export function priorityOrder(candidates: BudgetCandidate[]): BudgetCandidate[] {
  return [...candidates]
    .filter((c) => c.recommendedOrderQty > 0)
    .sort((a, b) => {
      if (URGENCY[a.status] !== URGENCY[b.status]) return URGENCY[a.status] - URGENCY[b.status];
      const slackA = (a.daysRemaining ?? 0) - a.leadTimeDays;
      const slackB = (b.daysRemaining ?? 0) - b.leadTimeDays;
      if (slackA !== slackB) return slackA - slackB;
      const profitA = a.averageDailySales * (a.priceCents - a.unitCostCents);
      const profitB = b.averageDailySales * (b.priceCents - b.unitCostCents);
      return profitB - profitA;
    });
}

export function planWithinBudget(candidates: BudgetCandidate[], budgetCents: number): BudgetPlan {
  if (budgetCents < 0) throw new Error("budget cannot be negative");
  let left = budgetCents;
  const lines: BudgetLine[] = [];
  const deferred: BudgetPlan["deferred"] = [];

  for (const c of priorityOrder(candidates)) {
    const packCost = c.unitCostCents * c.packSize;
    const wantedPacks = Math.ceil(c.recommendedOrderQty / c.packSize);
    const affordablePacks = packCost > 0 ? Math.min(wantedPacks, Math.floor(left / packCost)) : wantedPacks;
    const urgencyText =
      c.status === "out" ? "out of stock" : c.daysRemaining !== null ? `${c.daysRemaining} days of stock left` : "running low";
    if (affordablePacks <= 0) {
      deferred.push({ productId: c.productId, name: c.name, quantity: c.recommendedOrderQty, reason: `Not enough budget left (${urgencyText}).` });
      continue;
    }
    const quantity = affordablePacks * c.packSize;
    const cost = affordablePacks * packCost;
    left -= cost;
    lines.push({
      productId: c.productId,
      name: c.name,
      quantity,
      costCents: cost,
      reason: affordablePacks < wantedPacks ? `${urgencyText}; part order to stay within budget.` : `${urgencyText}.`,
    });
    if (affordablePacks < wantedPacks) {
      deferred.push({
        productId: c.productId,
        name: c.name,
        quantity: (wantedPacks - affordablePacks) * c.packSize,
        reason: "Rest of the suggested quantity, when money allows.",
      });
    }
  }
  const totalCents = budgetCents - left;
  return { budgetCents, lines, deferred, totalCents, leftoverCents: left };
}
