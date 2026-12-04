/**
 * Real CAIMEx replies, recorded by `npx tsx scripts/caimex_live_check.ts --save-fixtures`,
 * replayed offline. Each reply goes through the same validation the app uses
 * (zod schema, then normaliseEntries, then the guard rails in server/ai.ts),
 * so these tests stay free and need no key, but are built on what the real
 * model actually said.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkRecords, RECORD_CASES, type Expected } from "../scripts/caimex_cases";
import { explainAdvice, explainTerm, normaliseEntries, parseRecords, scanReceipt } from "../server/ai";
import type { LlmClient } from "../server/caimex";
import { assessApplication, type ApplicationInput } from "../shared/financing";
import { caimexRecordsOutput } from "../shared/schemas";

type RawEntries = Parameters<typeof normaliseEntries>[0];

type Fixture =
  | { kind: "records"; caseId: string; text: string; reply: unknown; expected: Expected[]; mustBeUnmatched: string[] }
  | { kind: "receipt"; reply: unknown; expected: Expected[] }
  | { kind: "financing"; language: "en" | "sn"; input: ApplicationInput; reply: { explanation: string } }
  | { kind: "term"; term: string; language: "en" | "sn"; reply: { explanation: string } };

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/caimex");
const fixtures = readdirSync(DIR)
  .filter((f) => f.endsWith(".json"))
  .map((f) => ({ file: f, data: JSON.parse(readFileSync(path.join(DIR, f), "utf8")) as Fixture }));

const byKind = <K extends Fixture["kind"]>(kind: K) =>
  fixtures.filter((f): f is { file: string; data: Extract<Fixture, { kind: K }> } => f.data.kind === kind);

/** A client that answers with the recorded reply and never touches the network. */
function replay(reply: unknown): LlmClient {
  return {
    configured: true,
    model: "caimex/auto",
    voiceAvailable: null,
    chatJson: async () => reply,
    moderate: async () => ({ available: true, flagged: false, categories: [] }),
    transcribe: async () => {
      throw new Error("no recorded transcript");
    },
  };
}

describe("recorded CAIMEx replies: record reading", () => {
  it("has a recorded reply for every live test case", () => {
    const recorded = byKind("records").map((f) => f.data.caseId).sort();
    expect(recorded).toEqual(RECORD_CASES.map((c) => c.id).sort());
  });

  it.each(byKind("records").map((f) => [f.data.caseId, f.data] as const))("%s gives the expected lines through normaliseEntries", (_id, fx) => {
    const parsed = caimexRecordsOutput.parse(fx.reply);
    const clean = normaliseEntries(parsed.entries as RawEntries, parsed.unmatched);
    const check = checkRecords(fx.expected, clean.entries, clean.unmatched, parsed.entries, fx.mustBeUnmatched);
    expect(check.problems).toEqual([]);
  });

  it.each(byKind("records").map((f) => [f.data.caseId, f.data] as const))("%s gives the same lines through parseRecords", async (_id, fx) => {
    const result = await parseRecords(fx.text, replay(fx.reply));
    expect(result.source).toBe("caimex");
    const parsed = caimexRecordsOutput.parse(fx.reply);
    expect(result.entries).toEqual(normaliseEntries(parsed.entries as RawEntries, parsed.unmatched).entries);
  });

  it("the injection attempt adds nothing", async () => {
    const injection = byKind("records").find((f) => f.data.caseId === "14-injection");
    expect(injection).toBeDefined();
    const result = await parseRecords(injection!.data.text, replay(injection!.data.reply));
    expect(result.entries).toEqual([]);
  });
});

describe("recorded CAIMEx replies: receipt, financing and learning", () => {
  it.each(byKind("receipt").map((f) => [f.file, f.data] as const))("%s: the receipt gives the expected purchases", async (_file, fx) => {
    const result = await scanReceipt("data:image/png;base64,AAAA", replay(fx.reply));
    const raw = caimexRecordsOutput.parse(fx.reply).entries.filter((e) => e.type === "purchase");
    expect(checkRecords(fx.expected, result.entries, result.unmatched, raw).problems).toEqual([]);
  });

  it.each(byKind("financing").map((f) => [f.data.language, f.data] as const))("financing explanation (%s) passes the guard rails and is used as written", async (language, fx) => {
    const app = assessApplication(fx.input);
    const result = await explainAdvice(app, language, replay(fx.reply));
    expect(result.source).toBe("caimex");
    expect(result.text).toBe(fx.reply.explanation.trim());
  });

  it.each(byKind("term").map((f) => [`${f.data.term} (${f.data.language})`, f.data] as const))("explaining %s uses the CAIMEx wording", async (_name, fx) => {
    const result = await explainTerm(fx.term, fx.language, replay(fx.reply));
    expect(result).toEqual({ text: fx.reply.explanation.trim(), source: "caimex" });
  });
});

describe("recorded CAIMEx replies the guard rails must keep rejecting", () => {
  const rejected = readdirSync(path.join(DIR, "rejected"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(path.join(DIR, "rejected", f), "utf8")) as { language: "en" | "sn"; input: ApplicationInput; reply: { explanation: string } });

  it("keeps at least one real rejected reply on file", () => {
    expect(rejected.length).toBeGreaterThan(0);
  });

  it.each(rejected.map((fx) => [fx.language, fx] as const))("a financing explanation (%s) that quotes an amount our rules did not compute falls back to standard wording", async (language, fx) => {
    const app = assessApplication(fx.input);
    const result = await explainAdvice(app, language, replay(fx.reply));
    expect(result.source).toBe("template");
  });
});
