/**
 * Short, practical business lessons and a glossary for traders who never had
 * formal business training. The glossary is also the fallback when CAIMEx is
 * not available to explain a word.
 */

export interface Lesson {
  id: string;
  title: string;
  minutes: number;
  points: string[];
  example: string;
  shona: string;
}

export const LESSONS: Lesson[] = [
  {
    id: "margin",
    title: "Know your profit on each item",
    minutes: 2,
    points: [
      "Profit on an item is the selling price minus what you paid for it.",
      "Margin is that profit as a share of the selling price.",
      "A busy item with a small margin can still earn more each week than a slow item with a big margin.",
    ],
    example: "Cooking oil costs you $3.50 and sells for $4.50. Profit is $1.00, a margin of about 22%.",
    shona: "Purofiti = mutengo waunotengesa uchibvisa mutengo wawakatenga.",
  },
  {
    id: "turnover",
    title: "Stock that sits is money that sleeps",
    minutes: 2,
    points: [
      "Stock turnover is how many times your shelf sells out and is refilled in a month.",
      "Fast sellers turn your money over quickly. Slow sellers tie it up.",
      "Buy slow sellers in smaller amounts, and fast sellers before they run out.",
    ],
    example: "If you keep 10 bags of salt and sell 40 a month, salt turns over 4 times a month.",
    shona: "Zvinhu zvinotengeswa nekukurumidza zvinodzosa mari yako nekukurumidza.",
  },
  {
    id: "reorder",
    title: "Order before you run out",
    minutes: 2,
    points: [
      "Count how many you sell in a day and how many days the supplier takes to deliver.",
      "Order when the stock left would only last for the delivery time plus a small safety buffer.",
      "EcoStock does this sum for you and shows the reasons.",
    ],
    example: "You sell 3 bottles a day and delivery takes 2 days. Order when you are down to about 8 bottles.",
    shona: "Odha zvinhu zvisati zvapera, uchiverenga mazuva ekuunzwa kwazvo.",
  },
  {
    id: "separate",
    title: "Keep business money separate",
    minutes: 2,
    points: [
      "Pay yourself a fixed amount instead of taking from the till whenever you need money.",
      "Record every business cost, including transport and airtime, so you see your true profit.",
      "Separate money makes it easier to save for stock and to show a lender how the business is doing.",
    ],
    example: "Instead of taking $2 here and there, take $15 every Friday as your wage.",
    shona: "Usasanganise mari yebhizimusi neyemumba.",
  },
  {
    id: "pricing",
    title: "Set prices that cover all your costs",
    minutes: 2,
    points: [
      "Your price must cover the item's cost, a share of your running costs, and some profit.",
      "Check what nearby shops charge, but do not sell below your cost.",
      "When suppliers raise prices, review your prices the same week.",
    ],
    example: "If transport and rent add about $0.20 per item, a $3.50 item needs to sell above $3.70 just to break even.",
    shona: "Mutengo wako unofanira kuvhara mari yese yaunoshandisa.",
  },
  {
    id: "borrow",
    title: "Borrow carefully",
    minutes: 3,
    points: [
      "Only borrow for stock that sells quickly, so the stock repays the loan.",
      "Add up the fees and the total you will repay, not just the amount you receive.",
      "Weekly repayments should fit comfortably in what is left after costs and other debts. If not, buy less or save first.",
    ],
    example: "Borrowing $200 for 6 weeks with an $11 fee means repaying $211, about $35 a week.",
    shona: "Kwereta chete kana uchikwanisa kudzorera usingatambudziki.",
  },
];

export const GLOSSARY: Record<string, string> = {
  margin: "The share of the selling price that is profit. Selling at $4.50 something that cost $3.50 gives a margin of about 22%.",
  markup: "How much you add on top of the cost. Buying at $3.50 and selling at $4.50 is a markup of about 29% on cost.",
  "gross profit": "Sales minus the cost of the items you sold, before running costs like rent and transport.",
  "net profit": "What is left after the cost of items sold and all running costs. This is what the business really earned.",
  "cash flow": "Money coming in minus money going out in a period. A profitable shop can still run short of cash if it buys too much stock at once.",
  turnover: "How many times your stock sells through and is replaced in a period. Higher is usually better for a tuckshop.",
  "reorder point": "The stock level at which you should order more, so new stock arrives before you run out.",
  "safety stock": "A small extra amount kept for busy days or late deliveries.",
  "lead time": "The number of days between ordering from a supplier and the stock arriving.",
  collateral: "Something valuable a lender can take if a loan is not repaid. EcoStock aims to help traders without collateral by showing good records instead.",
  interest: "The price of borrowing money, usually a percentage of the amount borrowed.",
  instalment: "One of the regular payments that together repay a loan.",
  "credit score": "A number lenders use to judge how likely someone is to repay. EcoStock's Business Health Profile explains the business instead of giving a bare number.",
  "stock loss": "Stock that is damaged, expired or stolen. It is a real cost even though no money changes hands.",
};

export function glossaryLookup(term: string): string | null {
  const key = term.trim().toLowerCase();
  if (GLOSSARY[key]) return GLOSSARY[key]!;
  const partial = Object.keys(GLOSSARY).find((k) => key.includes(k) || k.includes(key));
  return partial ? GLOSSARY[partial]! : null;
}
