/**
 * Demo data: one tuckshop with 4 weeks of sales history and 12 weeks of EcoCash
 * receipts, generated from a fixed random seed so every reset looks the same.
 * The history always ends "today", so the forecast is meaningful whenever the
 * demo is opened. ALL OF THIS IS SAMPLE DATA.
 */
import { sql } from "drizzle-orm";
import { CATALOG } from "../../shared/catalog";
import { addDays, shopDate } from "../clock";
import type { Db } from "./client";
import { ecocashReceipts, financingRequests, orders, products, saleBatches, sales } from "./schema";

/** mulberry32: tiny deterministic PRNG, good enough for sample data. */
function prng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SALES_HISTORY_DAYS = 28;
const RECEIPT_HISTORY_DAYS = 84;
const ECOCASH_SHARE = 0.65; // share of takings paid by EcoCash in the sample shop

export async function isEmpty(db: Db): Promise<boolean> {
  const rows = await db.select({ n: sql<number>`count(*)::int` }).from(products);
  return (rows[0]?.n ?? 0) === 0;
}

export async function resetAndSeed(db: Db, now: Date): Promise<void> {
  const today = shopDate(now);
  const rand = prng(42);

  await db.transaction(async (tx) => {
    await tx.delete(sales);
    await tx.delete(saleBatches);
    await tx.delete(orders);
    await tx.delete(financingRequests);
    await tx.delete(ecocashReceipts);
    await tx.delete(products);

    await tx.insert(products).values(
      CATALOG.map((p) => ({
        id: p.id,
        name: p.name,
        unit: p.unit,
        priceCents: p.priceCents,
        stockQty: p.openingStock,
        packSize: p.packSize,
        leadTimeDays: p.leadTimeDays,
      })),
    );

    const saleRows: (typeof sales.$inferInsert)[] = [];
    const receiptRows: (typeof ecocashReceipts.$inferInsert)[] = [];

    // Oldest day first. Days 1..84 ago; today starts empty so live demo sales stand out.
    for (let daysAgo = RECEIPT_HISTORY_DAYS; daysAgo >= 1; daysAgo--) {
      const day = addDays(today, -daysAgo);
      const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
      const busy = weekday === 5 || weekday === 6 ? 1.3 : 1; // Friday and Saturday are busier
      const growth = 0.9 + 0.2 * ((RECEIPT_HISTORY_DAYS - daysAgo) / RECEIPT_HISTORY_DAYS); // gentle upward trend
      let dayRevenue = 0;
      for (const p of CATALOG) {
        const qty = Math.max(0, Math.round(p.typicalDailySales * busy * growth * (0.6 + 0.8 * rand())));
        dayRevenue += qty * p.priceCents;
        if (daysAgo <= SALES_HISTORY_DAYS && qty > 0) {
          saleRows.push({
            productId: p.id,
            quantity: qty,
            unitPriceCents: p.priceCents,
            totalCents: qty * p.priceCents,
            soldOn: day,
            source: "seed",
          });
        }
      }
      receiptRows.push({ receivedOn: day, amountCents: Math.round(dayRevenue * ECOCASH_SHARE) });
    }

    await tx.insert(sales).values(saleRows);
    await tx.insert(ecocashReceipts).values(receiptRows);
  });
}
