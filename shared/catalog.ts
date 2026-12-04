/**
 * Sample catalogue for the demo tuckshop, plus the words traders actually use
 * for each product in Shona and English. Prices are illustrative US dollar
 * figures in cents (integer money avoids floating point rounding errors).
 *
 * Everything here is SAMPLE DATA for the hackathon demo, not real prices.
 */

export interface CatalogProduct {
  id: string;
  name: string;
  unit: string;
  /** Retail price in US cents. */
  priceCents: number;
  /** Typical wholesale cost in US cents (used for margins until real purchases are recorded). */
  costCents: number;
  /** Words a trader might say for this product (lower case). */
  synonyms: string[];
  /** Suppliers sell in packs of this size. */
  packSize: number;
  /** Days from order to delivery, used by the reorder calculation. */
  leadTimeDays: number;
  /** Days of sales an order should cover once it arrives (short for perishables). */
  coverDays: number;
  /** Opening stock when the demo data is seeded. */
  openingStock: number;
  /** Typical units sold per day, used only to generate sample history. */
  typicalDailySales: number;
}

export const CATALOG: CatalogProduct[] = [
  {
    id: "cooking-oil-2l",
    name: "Cooking oil 2L",
    unit: "bottle",
    priceCents: 450,
    costCents: 350,
    synonyms: ["mafuta", "mafuta ekubikisa", "cooking oil", "oil"],
    packSize: 6,
    leadTimeDays: 2,
    coverDays: 7,
    openingStock: 16,
    typicalDailySales: 5.5,
  },
  {
    id: "sugar-2kg",
    name: "Sugar 2kg",
    unit: "packet",
    priceCents: 280,
    costCents: 225,
    synonyms: ["shuga", "sugar"],
    packSize: 10,
    leadTimeDays: 2,
    coverDays: 7,
    openingStock: 46,
    typicalDailySales: 4.5,
  },
  {
    id: "bread-loaf",
    name: "Bread loaf",
    unit: "loaf",
    priceCents: 120,
    costCents: 95,
    synonyms: ["chingwa", "zvingwa", "bread", "loaf", "loaves"],
    packSize: 10,
    leadTimeDays: 1,
    coverDays: 2,
    openingStock: 42,
    typicalDailySales: 18,
  },
  {
    id: "mealie-meal-10kg",
    name: "Mealie meal 10kg",
    unit: "bag",
    priceCents: 750,
    costCents: 590,
    synonyms: ["upfu", "hupfu", "mealie meal", "mealiemeal", "maize meal"],
    packSize: 2,
    leadTimeDays: 3,
    coverDays: 7,
    openingStock: 7,
    typicalDailySales: 2.7,
  },
  {
    id: "rice-2kg",
    name: "Rice 2kg",
    unit: "packet",
    priceCents: 320,
    costCents: 250,
    synonyms: ["mupunga", "rice"],
    packSize: 10,
    leadTimeDays: 2,
    coverDays: 7,
    openingStock: 27,
    typicalDailySales: 2.2,
  },
  {
    id: "bath-soap",
    name: "Bath soap",
    unit: "bar",
    priceCents: 100,
    costCents: 72,
    synonyms: ["sipo", "soap"],
    packSize: 12,
    leadTimeDays: 2,
    coverDays: 7,
    openingStock: 54,
    typicalDailySales: 3.6,
  },
  {
    id: "salt-1kg",
    name: "Salt 1kg",
    unit: "packet",
    priceCents: 80,
    costCents: 58,
    synonyms: ["munyu", "salt"],
    packSize: 10,
    leadTimeDays: 2,
    coverDays: 7,
    openingStock: 36,
    typicalDailySales: 1.8,
  },
];

export const CATALOG_BY_ID = new Map(CATALOG.map((p) => [p.id, p]));

export interface Supplier {
  id: string;
  name: string;
  area: string;
  /** Sample "verified business" flag: registration and address checked by EcoStock (simulated). */
  verified: boolean;
  /** Short, factual profile line shown on the supplier card. */
  profile: string;
  /** Flat delivery fee in cents. */
  deliveryFeeCents: number;
  /** Orders at or above this subtotal are delivered free (null = never). */
  freeDeliveryOverCents: number | null;
  leadTimeDays: number;
  /** Unit cost in cents per product id. Missing ids are not stocked. */
  unitCostCents: Record<string, number>;
}

/** Three fictional wholesalers. Names are invented for the demo. */
export const SUPPLIERS: Supplier[] = [
  {
    id: "supplier-a",
    name: "Mutapa Wholesale (sample)",
    area: "Chinhoyi town centre",
    verified: true,
    profile: "Registered wholesaler, trading since 2015 (sample profile).",
    deliveryFeeCents: 500,
    freeDeliveryOverCents: 20000,
    leadTimeDays: 1,
    unitCostCents: {
      "cooking-oil-2l": 360,
      "sugar-2kg": 225,
      "bread-loaf": 95,
      "mealie-meal-10kg": 600,
      "rice-2kg": 255,
      "bath-soap": 75,
      "salt-1kg": 60,
    },
  },
  {
    id: "supplier-b",
    name: "Hunyani Cash and Carry (sample)",
    area: "Industrial site, 6 km away",
    verified: true,
    profile: "Registered cash and carry, delivers twice a week (sample profile).",
    deliveryFeeCents: 300,
    freeDeliveryOverCents: null,
    leadTimeDays: 2,
    unitCostCents: {
      "cooking-oil-2l": 345,
      "sugar-2kg": 230,
      "bread-loaf": 98,
      "mealie-meal-10kg": 585,
      "rice-2kg": 250,
      "bath-soap": 72,
    },
  },
  {
    id: "supplier-c",
    name: "Zambezi Bulk Traders (sample)",
    area: "Harare, delivered by truck",
    verified: false,
    profile: "Not yet verified. Lowest prices, but trucks are shared and often late (sample profile).",
    deliveryFeeCents: 1200,
    freeDeliveryOverCents: 50000,
    leadTimeDays: 3,
    unitCostCents: {
      "cooking-oil-2l": 330,
      "sugar-2kg": 215,
      "mealie-meal-10kg": 570,
      "rice-2kg": 240,
      "bath-soap": 70,
      "salt-1kg": 55,
    },
  },
];

export const SUPPLIERS_BY_ID = new Map(SUPPLIERS.map((s) => [s.id, s]));

export const EXPENSE_CATEGORIES = ["transport", "rent", "electricity", "airtime", "wages", "licence", "other"] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const PAYMENT_METHODS = ["cash", "ecocash", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const ADJUSTMENT_REASONS = ["damaged", "expired", "returned", "count"] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export function formatUsd(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;
}
