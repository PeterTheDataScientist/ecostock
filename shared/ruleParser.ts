/**
 * Rule-based sales parser. This is the FALLBACK used when CAIMEx is not
 * configured or does not answer in time, so recording a sale never depends on
 * the network. It understands digits, English number words and common Shona
 * number words (with their noun-class prefixes), and the product words in the
 * catalogue. CAIMEx is the primary parser because it copes with far more
 * phrasing; this one is deliberately simple and predictable.
 */
import { CATALOG } from "./catalog";

export interface ParsedItem {
  productId: string;
  quantity: number;
}

export interface ParseResult {
  items: ParsedItem[];
  unmatched: string[];
}

const ENGLISH: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, fifteen: 15, twenty: 20,
};

// Shona number stems. Adjectival forms take a noun-class prefix
// (ma-shanu, zvi-tatu, mi-viri, ...), so prefixes are stripped before lookup.
const SHONA_STEMS: Record<string, number> = {
  mwe: 1, imwe: 1, rimwe: 1, chimwe: 1, mumwe: 1,
  viri: 2, mbiri: 2,
  tatu: 3, nhatu: 3,
  ina: 4, mana: 4, zvina: 4,
  shanu: 5,
  tanhatu: 6, nhanhatu: 6,
  nomwe: 7,
  sere: 8,
  pfumbamwe: 9,
  gumi: 10,
};
const SHONA_PREFIXES = ["zvi", "dzi", "chi", "ma", "mi", "ri", "tu", "ka", "va", "i"];

function shonaNumber(word: string): number | null {
  if (SHONA_STEMS[word] !== undefined) return SHONA_STEMS[word]!;
  for (const p of SHONA_PREFIXES) {
    if (word.startsWith(p) && word.length > p.length + 1) {
      const stem = word.slice(p.length);
      // "na" alone means "and/with" in Shona, so only accept the full stem "ina"/"mana".
      if (SHONA_STEMS[stem] !== undefined) return SHONA_STEMS[stem]!;
    }
  }
  return null;
}

export function wordToNumber(word: string): number | null {
  const w = word.toLowerCase();
  if (/^\d+$/.test(w)) return parseInt(w, 10);
  if (ENGLISH[w] !== undefined) return ENGLISH[w]!;
  return shonaNumber(w);
}

interface Token {
  text: string;
  start: number;
}

const PRODUCT_WORDS = new Set(CATALOG.flatMap((p) => p.synonyms.flatMap((s) => s.split(/\s+/))));

/**
 * Shona joins "and/with" (na/ne) onto the next noun: "nesipo" = "and soap",
 * "nemafuta" = "and oil". Split that prefix off when the rest is a product word.
 */
function splitConjunction(word: string): string {
  for (const prefix of ["ne", "na"]) {
    const rest = word.slice(prefix.length);
    if (word.startsWith(prefix) && rest.length > 2 && PRODUCT_WORDS.has(rest)) return rest;
  }
  return word;
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const re = /[a-z0-9]+/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text.toLowerCase())) !== null) tokens.push({ text: splitConjunction(m[0]), start: m.index });
  return tokens;
}

/** Find product mentions, longest synonym first, so "cooking oil" beats "oil". */
function findProducts(tokens: Token[]): { productId: string; index: number; length: number }[] {
  const synonyms = CATALOG.flatMap((p) =>
    p.synonyms.map((s) => ({ productId: p.id, words: s.split(/\s+/) })),
  ).sort((a, b) => b.words.length - a.words.length);
  const used = new Set<number>();
  const hits: { productId: string; index: number; length: number }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i)) continue;
    for (const syn of synonyms) {
      const slice = tokens.slice(i, i + syn.words.length).map((t) => t.text);
      if (slice.length === syn.words.length && slice.every((w, k) => w === syn.words[k])) {
        hits.push({ productId: syn.productId, index: i, length: syn.words.length });
        for (let k = i; k < i + syn.words.length; k++) used.add(k);
        break;
      }
    }
  }
  return hits;
}

export function parseSalesText(text: string): ParseResult {
  const tokens = tokenize(text);
  const products = findProducts(tokens);
  const numbers = tokens
    .map((t, index) => ({ index, value: wordToNumber(t.text) }))
    .filter((n): n is { index: number; value: number } => n.value !== null);

  const productIndexes = new Set(products.flatMap((p) => Array.from({ length: p.length }, (_, k) => p.index + k)));
  const usedNumbers = new Set<number>();
  const totals = new Map<string, number>();

  for (const p of products) {
    // Prefer a number right after the product ("mafuta mashanu"), then right before ("5 oil").
    const after = numbers.find((n) => !usedNumbers.has(n.index) && n.index === p.index + p.length);
    const before = numbers.find((n) => !usedNumbers.has(n.index) && n.index === p.index - 1);
    const near =
      after ??
      before ??
      numbers.find((n) => !usedNumbers.has(n.index) && Math.abs(n.index - p.index) <= 2 && !productIndexes.has(n.index));
    const qty = near ? near.value : 1;
    if (near) usedNumbers.add(near.index);
    totals.set(p.productId, (totals.get(p.productId) ?? 0) + qty);
  }

  const items = [...totals.entries()]
    .filter(([, q]) => q > 0 && q <= 1000)
    .map(([productId, quantity]) => ({ productId, quantity }));

  // Report leftover words that look like goods (not numbers, not filler), to show the trader.
  const filler = new Set([
    "ndatengesa", "tatengesa", "akatenga", "vatenga", "ndatenga", "sold", "sell", "and", "na", "ne", "ne", "today",
    "nhasi", "i", "we", "of", "the", "x", "pcs", "units", "nemari", "ne", "nekuda", "kwe", "mu", "pa",
  ]);
  const unmatched = tokens
    .filter((t, i) => !productIndexes.has(i) && wordToNumber(t.text) === null && !filler.has(t.text) && t.text.length > 2)
    .map((t) => t.text);

  return { items, unmatched: [...new Set(unmatched)] };
}
