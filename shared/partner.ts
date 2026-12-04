/**
 * What the partner bank sees, and the value to Econet, computed from one shop's
 * own records. Pure functions: no I/O, no clock.
 *
 * Everything here describes ONE sample shop. EcoStock never invents other
 * traders or market-wide figures.
 */

export interface Instalment {
  number: number;
  dueOn: string;
  amountCents: number;
}

export interface Payment {
  number: number;
  paidOn: string;
  amountCents: number;
}

export interface RepaymentRecord {
  made: number;
  onTime: number;
  late: number;
  overdue: number;
  upcoming: number;
}

/** On time means paid on or before the due date of that instalment. */
export function repaymentRecord(schedule: Instalment[], payments: Payment[], today: string): RepaymentRecord {
  const byNumber = new Map(payments.map((p) => [p.number, p]));
  const record: RepaymentRecord = { made: 0, onTime: 0, late: 0, overdue: 0, upcoming: 0 };
  for (const i of schedule) {
    const paid = byNumber.get(i.number);
    if (paid) {
      record.made++;
      if (paid.paidOn <= i.dueOn) record.onTime++;
      else record.late++;
    } else if (i.dueOn < today) record.overdue++;
    else record.upcoming++;
  }
  return record;
}

export interface EconetValueInput {
  /** Sales in the window, by payment method. */
  sales: { paymentMethod: string; totalCents: number }[];
  /** Length of the window in days. */
  days: number;
  /** What the bank paid to suppliers for each order bought with a stock loan. */
  financedOrders: { bankPaysCents: number }[];
  repayments: RepaymentRecord[];
}

export interface EconetValue {
  ecocashSharePct: number;
  ecocashPerWeekCents: number;
  takingsPerWeekCents: number;
  stockFinancedCents: number;
  financedOrders: number;
  repaymentsMade: number;
  repaymentsOnTime: number;
}

export function econetValue(input: EconetValueInput): EconetValue {
  const total = input.sales.reduce((a, s) => a + s.totalCents, 0);
  const ecocash = input.sales.filter((s) => s.paymentMethod === "ecocash").reduce((a, s) => a + s.totalCents, 0);
  const weeks = input.days / 7;
  return {
    ecocashSharePct: total > 0 ? Math.round((ecocash / total) * 100) : 0,
    ecocashPerWeekCents: weeks > 0 ? Math.round(ecocash / weeks) : 0,
    takingsPerWeekCents: weeks > 0 ? Math.round(total / weeks) : 0,
    stockFinancedCents: input.financedOrders.reduce((a, o) => a + o.bankPaysCents, 0),
    financedOrders: input.financedOrders.length,
    repaymentsMade: input.repayments.reduce((a, r) => a + r.made, 0),
    repaymentsOnTime: input.repayments.reduce((a, r) => a + r.onTime, 0),
  };
}
