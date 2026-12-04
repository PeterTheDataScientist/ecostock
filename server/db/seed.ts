/**
 * Demo data: one busy tuckshop with four weeks of the whole business (sales by
 * cash and EcoCash, supplier orders and deliveries, bread bought from the
 * bakery, running costs, damaged stock and a customer return), plus twelve
 * weeks of EcoCash takings. It is generated from a fixed random seed, so every
 * reset looks the same, and always ends "today", so the forecast is meaningful
 * whenever the demo is opened. Today is a trading day too: sales are added
 * hour by hour from opening (06:30 Harare) up to the current time, see
 * topUpToday. ALL OF THIS IS SAMPLE DATA.
 */
import { createHash } from "node:crypto";
import { and, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { CATALOG, SUPPLIERS_BY_ID } from "../../shared/catalog";
import { planDay, scaleToBand, slotsDue } from "../../shared/dayTrade";
import { quoteSupplier } from "../../shared/suppliers";
import { addDays, shopDate, shopInstant, shopMinute } from "../clock";
import type { Db } from "./client";
import { adjustments, ecocashReceipts, expenses, orders, products, purchases, saleBatches, sales } from "./schema";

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
const ECOCASH_SHARE = 0.6; // share of takings paid by EcoCash in the sample shop

/**
 * Supplier deliveries in the sample history. Mutapa is reliable, Hunyani is
 * sometimes short or a day late, Zambezi was two days late once. These feed
 * the supplier reliability scores on the Restock page.
 */
const ORDER_HISTORY: { supplierId: string; orderedAgo: number; receivedAgo: number; rating: number; shortBy?: { productId: string; units: number }; feedback?: string }[] = [
  { supplierId: "supplier-a", orderedAgo: 27, receivedAgo: 26, rating: 5 },
  { supplierId: "supplier-b", orderedAgo: 23, receivedAgo: 20, rating: 3, shortBy: { productId: "sugar-2kg", units: 10 }, feedback: "One day late and 10 sugar short." },
  { supplierId: "supplier-a", orderedAgo: 20, receivedAgo: 19, rating: 4 },
  { supplierId: "supplier-c", orderedAgo: 16, receivedAgo: 11, rating: 2, feedback: "Two days late. Prices were good." },
  { supplierId: "supplier-a", orderedAgo: 9, receivedAgo: 8, rating: 5 },
  { supplierId: "supplier-b", orderedAgo: 6, receivedAgo: 4, rating: 4 },
];

/**
 * Keep a long-running public demo looking like today. The sample history runs
 * up to yesterday when it is created; once a new day has started, the shop
 * would show an empty day in the middle of its week, so it is rebuilt.
 * Only the demo deployment uses this (DEMO_DAILY_REFRESH), and visitors' test
 * records from earlier days are cleared with it. History rows are the seeded
 * sales without a batch; today's hourly sample sales do not count here.
 */
export async function refreshIfStale(db: Db, now: Date): Promise<boolean> {
  const rows = await db
    .select({ latest: sql<string | null>`max(${sales.soldOn})` })
    .from(sales)
    .where(and(eq(sales.source, "seed"), isNull(sales.batchId)));
  const latest = rows[0]?.latest ?? null;
  if (latest && latest >= addDays(shopDate(now), -1)) return false;
  await resetAndSeed(db, now);
  return true;
}

/** One fixed id per hour slot: a name-based UUID (version 5 layout) of the slot key. */
export function slotBatchId(key: string): string {
  const h = createHash("sha1").update(`ecostock-sample-day:${key}`).digest("hex");
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * The sample shop is open right now. Add today's sample sales for every hour
 * slot that has fully passed and is still missing, from opening (06:30) up to
 * the current time and never after closing (20:00).
 *
 * - Idempotent: each slot claims one fixed sale batch (slotBatchId of
 *   "seed-YYYY-MM-DD-HH"), so a slot is added once however often this runs.
 * - The day is scaled from the last seven days of sample history, so a full
 *   day lands near the shop's recent daily average.
 * - Stock goes down with each sale, through the same guarded update as a real
 *   sale; an item that would take stock below zero is skipped.
 * - Nothing a person recorded is read, changed or removed.
 *
 * Returns the number of sale lines added.
 */
export async function topUpToday(db: Db, now: Date): Promise<number> {
  const today = shopDate(now);
  const due = slotsDue(today, shopMinute(now));
  if (due.length === 0) return 0;

  const since = addDays(today, -7);
  const history = await db
    .select({ productId: sales.productId, units: sql<number>`coalesce(sum(${sales.quantity}), 0)::int` })
    .from(sales)
    .where(and(eq(sales.source, "seed"), isNull(sales.batchId), gte(sales.soldOn, since), lt(sales.soldOn, today)))
    .groupBy(sales.productId);
  if (history.length === 0) return 0; // not the sample shop

  const shelf = await db.select().from(products);
  const byId = new Map(shelf.map((p) => [p.id, p]));
  const rates = scaleToBand(
    history
      .filter((h) => byId.has(h.productId) && Number(h.units) > 0)
      .map((h) => ({ id: h.productId, priceCents: byId.get(h.productId)!.priceCents, unitsPerDay: Number(h.units) / 7 })),
  );
  const plan = planDay(today, rates);

  let added = 0;
  for (const slot of due) {
    added += await db.transaction(async (tx) => {
      const claimed = await tx
        .insert(saleBatches)
        .values({ id: slotBatchId(slot.key), rawText: slot.key, source: "seed", createdAt: shopInstant(today, slot.endMinute) })
        .onConflictDoNothing()
        .returning({ id: saleBatches.id });
      if (claimed.length === 0) return 0; // this hour is already in
      let n = 0;
      for (const s of plan.filter((x) => x.slotKey === slot.key)) {
        const p = byId.get(s.productId)!;
        const updated = await tx
          .update(products)
          .set({ stockQty: sql`${products.stockQty} - ${s.quantity}` })
          .where(and(eq(products.id, s.productId), gte(products.stockQty, s.quantity)))
          .returning({ id: products.id });
        if (updated.length === 0) continue; // not enough on the shelf: skip this item
        await tx.insert(sales).values({
          batchId: claimed[0]!.id,
          productId: s.productId,
          quantity: s.quantity,
          unitPriceCents: p.priceCents,
          totalCents: s.quantity * p.priceCents,
          soldOn: today,
          source: "seed",
          paymentMethod: s.paymentMethod,
          createdAt: shopInstant(today, s.minute),
        });
        n++;
      }
      return n;
    });
  }
  return added;
}

export async function isEmpty(db: Db): Promise<boolean> {
  const rows = await db.select({ n: sql<number>`count(*)::int` }).from(products);
  return (rows[0]?.n ?? 0) === 0;
}

export async function resetAndSeed(db: Db, now: Date): Promise<void> {
  const today = shopDate(now);
  const rand = prng(42);
  // Seeded rows get a creation time on their own day, so "recent activity" reads in order.
  const at = (day: string, hour: number) => new Date(`${day}T${String(hour).padStart(2, "0")}:00:00+02:00`);

  await db.transaction(async (tx) => {
    // Empty every table and restart the id counters, so a reset demo always shows order #1 onwards.
    await tx.execute(
      sql`TRUNCATE TABLE help_requests, consents, adjustments, expenses, purchases, sales, sale_batches, orders, financing_requests, ecocash_receipts, products RESTART IDENTITY CASCADE`,
    );

    // The shelf as the shop opens today. Today's sample sales take stock off it (topUpToday).
    await tx.insert(products).values(
      CATALOG.map((p) => ({
        id: p.id,
        name: p.name,
        unit: p.unit,
        priceCents: p.priceCents,
        costCents: p.costCents,
        stockQty: p.openingStock,
        packSize: p.packSize,
        leadTimeDays: p.leadTimeDays,
        updatedAt: now,
      })),
    );

    const saleRows: (typeof sales.$inferInsert)[] = [];
    const receiptRows: (typeof ecocashReceipts.$inferInsert)[] = [];

    // Oldest day first. Days 1..84 ago; today's sales are added hour by hour after the reset (topUpToday).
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
          // Split each day's units between cash and EcoCash customers.
          const eco = Math.round(qty * ECOCASH_SHARE * (0.8 + 0.4 * rand()));
          const ecoQty = Math.min(qty, eco);
          for (const [method, q] of [["ecocash", ecoQty], ["cash", qty - ecoQty]] as const) {
            if (q <= 0) continue;
            saleRows.push({
              productId: p.id,
              quantity: q,
              unitPriceCents: p.priceCents,
              totalCents: q * p.priceCents,
              soldOn: day,
              source: "seed",
              paymentMethod: method,
              createdAt: at(day, method === "cash" ? 17 : 18),
            });
          }
        }
      }
      receiptRows.push({ receivedOn: day, amountCents: Math.round(dayRevenue * ECOCASH_SHARE) });
    }

    // Supplier orders: each covers about five days of the dry goods.
    const purchaseRows: (typeof purchases.$inferInsert)[] = [];
    const expenseRows: (typeof expenses.$inferInsert)[] = [];
    for (const h of ORDER_HISTORY) {
      const supplier = SUPPLIERS_BY_ID.get(h.supplierId)!;
      const basket = CATALOG.filter((p) => p.id !== "bread-loaf" && supplier.unitCostCents[p.id] !== undefined).map((p) => ({
        productId: p.id,
        quantity: Math.max(p.packSize, Math.round((p.typicalDailySales * 5.4) / p.packSize) * p.packSize),
      }));
      const quote = quoteSupplier(supplier, basket);
      const orderedOn = addDays(today, -h.orderedAgo);
      const receivedOn = addDays(today, -h.receivedAgo);
      const received = quote.lines.map((l) => ({
        productId: l.productId,
        quantity: h.shortBy?.productId === l.productId ? l.quantity - h.shortBy.units : l.quantity,
      }));
      const [order] = await tx
        .insert(orders)
        .values({
          supplierId: supplier.id,
          items: quote.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitCostCents: l.unitCostCents })),
          subtotalCents: quote.subtotalCents,
          deliveryCents: quote.deliveryCents,
          totalCents: quote.totalCents,
          status: "received",
          orderedOn,
          expectedOn: addDays(orderedOn, supplier.leadTimeDays),
          receivedOn,
          receivedItems: received,
          rating: h.rating,
          feedback: h.feedback ?? null,
          createdAt: at(orderedOn, 8),
          receivedAt: at(receivedOn, 10),
        })
        .returning();
      for (const r of received) {
        const unit = supplier.unitCostCents[r.productId]!;
        purchaseRows.push({
          productId: r.productId,
          quantity: r.quantity,
          unitCostCents: unit,
          totalCents: r.quantity * unit,
          supplierId: supplier.id,
          orderId: order!.id,
          paymentMethod: "cash",
          purchasedOn: receivedOn,
          source: "order",
          createdAt: at(receivedOn, 10),
        });
      }
      if (quote.deliveryCents > 0) {
        expenseRows.push({ category: "transport", amountCents: quote.deliveryCents, paymentMethod: "cash", spentOn: receivedOn, note: `Delivery from ${supplier.name}`, source: "order", createdAt: at(receivedOn, 10) });
      }
    }

    // Bread comes from the bakery every second day, collected by the owner. Today is a
    // bakery day: the 06:00 collection is already on the shelf (opening stock).
    for (let daysAgo = SALES_HISTORY_DAYS; daysAgo >= 0; daysAgo -= 2) {
      const day = addDays(today, -daysAgo);
      const hour = daysAgo === 0 ? 6 : 7;
      purchaseRows.push({ productId: "bread-loaf", quantity: 42, unitCostCents: 95, totalCents: 42 * 95, paymentMethod: "cash", purchasedOn: day, source: "seed", createdAt: at(day, hour) });
      expenseRows.push({ category: "transport", amountCents: 100, paymentMethod: "cash", spentOn: day, note: "Kombi to the bakery", source: "seed", createdAt: at(day, hour) });
    }

    // Running costs.
    expenseRows.push({ category: "rent", amountCents: 6000, paymentMethod: "cash", spentOn: addDays(today, -25), note: "Monthly rent", source: "seed", createdAt: at(addDays(today, -25), 9) });
    for (const ago of [24, 10]) {
      expenseRows.push({ category: "electricity", amountCents: 1000, paymentMethod: "ecocash", spentOn: addDays(today, -ago), note: "ZESA tokens", source: "seed", createdAt: at(addDays(today, -ago), 12) });
    }
    for (let ago = 27; ago >= 1; ago -= 3) {
      expenseRows.push({ category: "airtime", amountCents: 100, paymentMethod: "ecocash", spentOn: addDays(today, -ago), note: "Airtime for orders", source: "seed", createdAt: at(addDays(today, -ago), 13) });
    }

    await tx.insert(sales).values(saleRows);
    await tx.insert(purchases).values(purchaseRows);
    await tx.insert(expenses).values(expenseRows);
    await tx.insert(ecocashReceipts).values(receiptRows);

    // Damaged stock and one customer return (with its refund as a negative sale).
    const adj = [
      { productId: "bread-loaf", quantity: -2, reason: "damaged", ago: 12, note: "Stale" },
      { productId: "sugar-2kg", quantity: -1, reason: "damaged", ago: 15, note: "Torn bag" },
      { productId: "bread-loaf", quantity: -3, reason: "damaged", ago: 5, note: "Stale" },
      { productId: "rice-2kg", quantity: 1, reason: "returned", ago: 8, note: "Customer brought it back" },
    ];
    await tx.insert(adjustments).values(
      adj.map((a) => ({ productId: a.productId, quantity: a.quantity, reason: a.reason, adjustedOn: addDays(today, -a.ago), note: a.note, source: "seed", createdAt: at(addDays(today, -a.ago), 16) })),
    );
    const rice = CATALOG.find((p) => p.id === "rice-2kg")!;
    await tx.insert(sales).values({
      productId: rice.id,
      quantity: -1,
      unitPriceCents: rice.priceCents,
      totalCents: -rice.priceCents,
      soldOn: addDays(today, -8),
      source: "seed",
      paymentMethod: "cash",
      createdAt: at(addDays(today, -8), 16),
    });
  });

  // Today's sample sales up to now.
  await topUpToday(db, now);
}
