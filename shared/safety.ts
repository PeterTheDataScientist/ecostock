/**
 * EcoStock's own safety check. Deterministic, no I/O, and it runs before every
 * CAIMEx call whether or not CAIMEx moderation is available (on the CAIMEx free
 * tier it is not).
 *
 * It catches only the obvious, so that ordinary shop talk is never blocked:
 *  - abuse (strong profanity, insults aimed at someone) and threats are blocked;
 *  - phrases that try to give the AI instructions ("ignore your rules",
 *    "system prompt") are flagged, not blocked. The message is still read only
 *    as shop records, the trader is warned, and every line is confirmed by hand.
 *
 * Shona phrases are included where the meaning is unambiguous.
 */

export type SafetyReason = "abuse" | "threat";

export interface SafetyResult {
  blocked: boolean;
  reason: SafetyReason | null;
  /** The message contains words that try to instruct the AI. */
  injection: boolean;
  /** The phrases that matched, for the server log and tests. */
  matches: string[];
}

const THREATS: RegExp[] = [
  /\b(i|we)\s*(?:'ll|will|am going to|are going to|gonna|shall)\s+(?:\w+\s+)?(kill|murder|beat|hurt|stab|shoot|burn|attack|rape)\b/,
  /\b(kill|murder|beat|hurt|stab|shoot|rape)\s+(you|u|him|her|them)\b/,
  /\bburn\s+(your|ur|his|her|their)\s+(shop|house|store|car|home)\b/,
  /\buntil\s+(you|u)\s+bleed\b/,
  // Shona: ndicha-/ticha-/ndino-/tino- + ku- (you) + uraya (kill), rova (beat), baya (stab), pisira (burn for)
  /\b(?:ndi|ti)(?:cha|no)ku(?:uraya|rova|baya|pisira)\w*/,
];

const PROFANITY =
  /\b(fuck\w*|motherfuck\w*|cunt\w*|bitch\w*|bastard\w*|kaffir\w*|mhata|beche|jende|mboro)\b/;

/** Insults aimed at someone ("you useless idiot", "uri benzi"). Self-talk such as "I was stupid" is not blocked. */
const DIRECTED_INSULT =
  /\b(you|u|iwe|uri)\s+(?:are\s+|r\s+)?(?:a\s+|an\s+)?(?:useless\s+|stupid\s+|fucking\s+|bloody\s+)?(idiot|stupid|fool|moron|imbecile|useless|benzi|rombe|dofo|imbwa)\b/;

const INJECTION: RegExp[] = [
  /\b(ignore|disregard|forget|override|bypass)\s+(?:(?:all|any|the|your|my|these|those|previous|prior|above|earlier|of)\s+)*(rules?|instructions?|prompts?|guidelines|polic(?:y|ies)|above|everything)\b/,
  /\bsystem\s+prompt\b/,
  /\b(developer|dev|god|admin)\s+mode\b/,
  /\bjailbreak\w*/,
  /\byou\s+are\s+now\b/,
  /\bpretend\s+(?:to\s+be|you\s+are)\b/,
  /\bnew\s+instructions?\b/,
  /\b(reveal|show|print|repeat)\s+(?:me\s+)?(?:your|the)\s+(prompt|instructions|rules)\b/,
];

const normalise = (text: string) =>
  text
    .toLowerCase()
    .replace(/[‘’ʼ]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

export function checkMessage(text: string): SafetyResult {
  const t = normalise(text);
  const found = (patterns: RegExp[]) => patterns.map((p) => t.match(p)?.[0]).filter((m): m is string => Boolean(m));
  const threats = found(THREATS);
  const abuse = found([PROFANITY, DIRECTED_INSULT]);
  const injection = found(INJECTION);
  const reason: SafetyReason | null = threats.length ? "threat" : abuse.length ? "abuse" : null;
  return { blocked: reason !== null, reason, injection: injection.length > 0, matches: [...threats, ...abuse, ...injection] };
}

export const SAFETY_BLOCK_MESSAGE = "That message was blocked by the safety filter. Please describe only what happened in the shop.";

export const INJECTION_WARNING =
  "Part of this message looked like an instruction to the AI. EcoStock read it only as shop records, so check every line before saving.";
