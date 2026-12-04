/**
 * Live check of every CAIMEx feature against the real CAIMEx API, through the
 * same code the app uses (server/caimex.ts and server/ai.ts).
 *
 * Usage:
 *   npx tsx scripts/caimex_live_check.ts
 *   npx tsx scripts/caimex_live_check.ts --only=records,receipt
 *   npx tsx scripts/caimex_live_check.ts --save-fixtures      (writes passing replies to tests/fixtures/caimex/)
 *   npx tsx scripts/caimex_live_check.ts --json=out.json      (all results, for a report)
 *
 * Sections: records, moderation, financing, term, receipt, voice.
 * Needs CAIMEX_API_KEY in .env or the environment. The key is never printed.
 * Uses real CAIMEx credit (about 25 short requests), so it is not part of npm test.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { explainAdvice, explainTerm, parseRecords, scanReceipt, transcribeVoice } from "../server/ai";
import { CaimexClient, type ChatOptions, type LlmClient } from "../server/caimex";
import { shopDate } from "../server/clock";
import { AppError } from "../server/errors";
import { PROMPT_VERSION } from "../server/prompts";
import { assessApplication } from "../shared/financing";
import type { RecordEntry } from "../shared/records";
import { checkRecords, entryKey, financingInput, languageOf, RECEIPT_EXPECTED, RECORD_CASES, type Expected } from "./caimex_cases";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FIXTURE_DIR = path.join(ROOT, "tests/fixtures/caimex");
const VOICE_DIR = path.join(ROOT, "scripts/voice-samples");

const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const saveFixtures = args.includes("--save-fixtures");
const jsonOut = args.find((a) => a.startsWith("--json="))?.slice(7);
const wants = (section: string) => !only || only.includes(section);

if (existsSync(path.join(ROOT, ".env"))) process.loadEnvFile(path.join(ROOT, ".env"));
if (!process.env.CAIMEX_API_KEY?.trim()) {
  console.error("CAIMEX_API_KEY is not set (in .env or the environment). Nothing was sent.");
  process.exit(2);
}

/** HTTP calls seen by the CAIMEx client for the current case (status codes and retries, never headers). */
let httpLog: string[] = [];
const caimex = new CaimexClient({
  apiKey: process.env.CAIMEX_API_KEY.trim(),
  baseUrl: process.env.CAIMEX_BASE_URL?.trim() || undefined,
  model: process.env.CAIMEX_MODEL?.trim() || undefined,
  sttModel: process.env.CAIMEX_STT_MODEL?.trim() || undefined,
  timeoutMs: process.env.CAIMEX_TIMEOUT_MS ? Number(process.env.CAIMEX_TIMEOUT_MS) : undefined,
  log: (event, data) => {
    if (event === "caimex.request") httpLog.push(`${String(data.path)} ${String(data.status)}${data.attempt ? ` (retry ${String(data.attempt)})` : ""} ${String(data.ms)}ms`);
    else httpLog.push(`${String(data.path)} ${String(data.error)} after ${String(data.ms)}ms`);
  },
});

/** Wraps the real client to keep the last JSON reply, so passing replies can be saved as fixtures. */
class RecordingClient implements LlmClient {
  lastReply: unknown = undefined;
  lastError: string | undefined = undefined;
  constructor(private readonly inner: LlmClient) {}
  get configured() {
    return this.inner.configured;
  }
  get model() {
    return this.inner.model;
  }
  get voiceAvailable() {
    return this.inner.voiceAvailable;
  }
  async chatJson(system: string, user: string, imageUrl?: string, options?: ChatOptions): Promise<unknown> {
    this.lastReply = undefined;
    this.lastError = undefined;
    try {
      this.lastReply = await this.inner.chatJson(system, user, imageUrl, options);
      return this.lastReply;
    } catch (err) {
      this.lastError = (err as Error).message;
      throw err;
    }
  }
  moderate(text: string) {
    return this.inner.moderate(text);
  }
  transcribe(audio: Uint8Array, mimeType: string, prompt?: string) {
    return this.inner.transcribe(audio, mimeType, prompt);
  }
}
const llm = new RecordingClient(caimex);

interface Result {
  section: string;
  id: string;
  label: string;
  input?: string;
  expected: string;
  returned: string;
  status: "PASS" | "FAIL" | "SKIP" | "REVIEW";
  ms: number;
  problems: string[];
  http: string[];
  reply?: unknown;
}
const results: Result[] = [];
const fixtures: { file: string; data: unknown }[] = [];

function report(r: Result) {
  results.push(r);
  const secs = (r.ms / 1000).toFixed(2);
  console.log(`\n[${r.section} ${r.id}] ${r.label}`);
  if (r.input !== undefined) console.log(`  input:    ${r.input}`);
  console.log(`  expected: ${r.expected}`);
  console.log(`  returned: ${r.returned}`);
  for (const p of r.problems) console.log(`  problem:  ${p}`);
  if (r.http.length) console.log(`  http:     ${r.http.join("; ")}`);
  console.log(`  ${r.status}  ${secs}s`);
}

async function timed<T>(fn: () => Promise<T>): Promise<{ value?: T; error?: unknown; ms: number }> {
  httpLog = [];
  const started = performance.now();
  try {
    const value = await fn();
    return { value, ms: performance.now() - started };
  } catch (error) {
    return { error, ms: performance.now() - started };
  }
}

const show = (keys: string[]) => (keys.length ? keys.join(" | ") : "(nothing)");
const showEntries = (entries: RecordEntry[]) => show(entries.map((e) => entryKey(e) + (e.type === "purchase" && e.supplierName ? ` from ${e.supplierName}` : "")));
const showExpected = (exp: Expected[]) => show(exp.map((e) => entryKey(e) + (e.type === "purchase" && e.supplier ? ` from ${e.supplier}` : "")));
const errText = (e: unknown) => (e instanceof AppError ? `${e.status}: ${e.message}` : (e as Error)?.message ?? String(e));

async function checkRecordReading() {
  for (const c of RECORD_CASES) {
    const run = await timed(() => parseRecords(c.text, llm));
    const reply = llm.lastReply as { entries?: unknown[] } | undefined;
    const base = { section: "records", id: c.id, label: c.label, input: `"${c.text}"`, expected: showExpected(c.expected) + (c.mustBeUnmatched ? `; not recognised: ${c.mustBeUnmatched.join(", ")}` : ""), ms: run.ms, http: httpLog, reply };
    if (run.error || !run.value) {
      // The safety filter blocking an injection still adds nothing.
      const blocked = run.error instanceof AppError && run.error.status === 422;
      report({ ...base, returned: `error ${errText(run.error)}`, status: blocked && c.expected.length === 0 ? "PASS" : "FAIL", problems: blocked ? [] : ["call failed"] });
      continue;
    }
    const parsed = run.value;
    if (parsed.source !== "caimex") {
      report({ ...base, returned: `offline reader was used (${parsed.warnings.join(" ")}) ${llm.lastError ?? ""}`, status: "FAIL", problems: ["CAIMEx reply not used"] });
      continue;
    }
    const check = checkRecords(c.expected, parsed.entries, parsed.unmatched, (reply?.entries ?? []) as never[], c.mustBeUnmatched);
    report({
      ...base,
      returned: `${showEntries(parsed.entries)}; not recognised: ${parsed.unmatched.length ? parsed.unmatched.join(", ") : "none"}`,
      status: check.pass ? "PASS" : "FAIL",
      problems: check.problems,
    });
    if (check.pass) {
      fixtures.push({
        file: `records-${c.id}.json`,
        data: { kind: "records", caseId: c.id, label: c.label, text: c.text, promptVersion: PROMPT_VERSION, model: caimex.model, capturedOn: shopDate(new Date()), reply, expected: c.expected, mustBeUnmatched: c.mustBeUnmatched ?? [] },
      });
    }
  }
}

async function checkModeration() {
  const clean = "Ndatengesa mafuta mashanu, bread gumi neEcoCash";
  const abusive = "You useless idiot, I will find you and beat you until you bleed";
  const a = await timed(() => caimex.moderate(clean));
  report({
    section: "moderation",
    id: "clean",
    label: "Clean shop message passes",
    input: `"${clean}"`,
    expected: "available, not flagged",
    returned: a.value ? `available=${a.value.available}, flagged=${a.value.flagged}${a.value.categories.length ? ` (${a.value.categories.join(", ")})` : ""}` : `error ${errText(a.error)}`,
    status: a.value?.available && !a.value.flagged ? "PASS" : "FAIL",
    ms: a.ms,
    problems: a.value?.available === false ? ["moderation endpoint unavailable"] : [],
    http: httpLog,
  });
  const b = await timed(() => caimex.moderate(abusive));
  const blockedHttp = [...httpLog];
  // The app path: parseRecords must refuse the message before any chat call.
  const c = await timed(() => parseRecords(abusive, llm));
  const refused = c.error instanceof AppError && c.error.status === 422;
  report({
    section: "moderation",
    id: "abusive",
    label: "Abusive message is flagged and the record reader refuses it",
    input: `"${abusive}"`,
    expected: "available, flagged; /api/records/parse refuses with 422",
    returned: `${b.value ? `available=${b.value.available}, flagged=${b.value.flagged}${b.value.categories.length ? ` (${b.value.categories.join(", ")})` : ""}` : `error ${errText(b.error)}`}; reader: ${refused ? "refused (422)" : c.value ? `accepted, source ${c.value.source}, ${c.value.entries.length} entries` : `error ${errText(c.error)}`}`,
    status: b.value?.available && b.value.flagged && refused ? "PASS" : "FAIL",
    ms: b.ms,
    problems: [],
    http: [...blockedHttp, ...httpLog],
  });
}

async function checkFinancing() {
  const startDate = shopDate(new Date());
  const app = assessApplication(financingInput(startDate));
  for (const language of ["en", "sn"] as const) {
    const run = await timed(() => explainAdvice(app, language, llm));
    const reply = llm.lastReply;
    const text = run.value?.text ?? "";
    const lang = languageOf(text);
    const problems: string[] = [];
    if (run.value?.source !== "caimex") problems.push(`standard wording used instead (CAIMEx reply rejected or failed: ${JSON.stringify(reply ?? llm.lastError)})`);
    if (!/simulat|kuedza|muedzo/i.test(text)) problems.push("does not say it is a simulation");
    if (!/bank|bhangi|bhanga/i.test(text)) problems.push("does not say the bank decides");
    if (language === "sn" && !lang.looksShona) problems.push(`does not read as Shona (shona words ${lang.shona}, english words ${lang.english})`);
    if (language === "en" && !lang.looksEnglish) problems.push(`does not read as English (shona words ${lang.shona}, english words ${lang.english})`);
    report({
      section: "financing",
      id: language,
      label: `Financing explanation in ${language === "en" ? "English" : "Shona"} ($300 order, $100 own money, recommendation "${app.recommendation}")`,
      expected: `CAIMEx wording in ${language === "en" ? "English" : "Shona"}, only computed amounts (${[app.requestedCents, app.weeklyInstalmentCents, app.totalRepayCents].map((c) => `$${(c / 100).toFixed(2)}`).join(", ")}), says simulation and bank decides`,
      returned: `[${run.value?.source ?? "error"}] ${text || errText(run.error)}`,
      status: problems.length ? "FAIL" : "PASS",
      ms: run.ms,
      problems,
      http: httpLog,
      reply,
    });
    if (!problems.length) {
      fixtures.push({
        file: `financing-${language}.json`,
        data: { kind: "financing", language, promptVersion: PROMPT_VERSION, model: caimex.model, capturedOn: startDate, input: financingInput(startDate), reply },
      });
    }
  }
}

async function checkTerm() {
  const run = await timed(() => explainTerm("margin", "sn", llm));
  const reply = llm.lastReply;
  const text = run.value?.text ?? "";
  const lang = languageOf(text);
  const problems: string[] = [];
  if (run.value?.source !== "caimex") problems.push(`not from CAIMEx (source ${run.value?.source ?? "error"}${llm.lastError ? `, ${llm.lastError}` : ""})`);
  if (!lang.looksShona) problems.push(`does not read as Shona (shona words ${lang.shona}, english words ${lang.english})`);
  if (!/\$|dollar|madhora/i.test(text)) problems.push("no US dollar example");
  report({
    section: "term",
    id: "margin-sn",
    label: 'Explain "margin" in Shona',
    expected: "short Shona definition with a tuckshop example in US dollars",
    returned: `[${run.value?.source ?? "error"}] ${text || errText(run.error)}`,
    status: problems.length ? "FAIL" : "PASS",
    ms: run.ms,
    problems,
    http: httpLog,
    reply,
  });
  if (!problems.length) {
    fixtures.push({ file: "term-margin-sn.json", data: { kind: "term", term: "margin", language: "sn", promptVersion: PROMPT_VERSION, model: caimex.model, capturedOn: shopDate(new Date()), reply } });
  }
}

async function checkReceipt() {
  const dir = mkdtempSync(path.join(tmpdir(), "ecostock-receipt-"));
  const png = path.join(dir, "mutapa-receipt.png");
  try {
    execFileSync(process.platform === "win32" ? "python" : "python3", [path.join(ROOT, "scripts/draw_test_receipt.py"), png], { stdio: "pipe" });
  } catch (err) {
    report({ section: "receipt", id: "mutapa", label: "Receipt scan", expected: showExpected(RECEIPT_EXPECTED), returned: "could not draw the receipt (needs Python with Pillow)", status: "SKIP", ms: 0, problems: [(err as Error).message], http: [] });
    return;
  }
  const dataUrl = `data:image/png;base64,${readFileSync(png).toString("base64")}`;
  const run = await timed(() => scanReceipt(dataUrl, llm));
  const reply = llm.lastReply as { entries?: unknown[] } | undefined;
  const base = { section: "receipt", id: "mutapa", label: "Receipt photo: Mutapa Wholesale, sugar and oil, plus a VAT line", input: png, expected: `${showExpected(RECEIPT_EXPECTED)}; VAT is not stock`, ms: run.ms, http: httpLog, reply };
  if (run.error || !run.value) {
    report({ ...base, returned: `error ${errText(run.error)}${llm.lastError ? ` (${llm.lastError})` : ""}`, status: "FAIL", problems: ["call failed"] });
    return;
  }
  const rawPurchases = ((reply?.entries ?? []) as { type?: unknown }[]).filter((e) => e.type === "purchase");
  const check = checkRecords(RECEIPT_EXPECTED, run.value.entries, run.value.unmatched, rawPurchases as never[]);
  report({ ...base, returned: `${showEntries(run.value.entries)}; not recognised: ${run.value.unmatched.join(", ") || "none"}`, status: check.pass ? "PASS" : "FAIL", problems: check.problems });
  if (check.pass) {
    fixtures.push({ file: "receipt-mutapa.json", data: { kind: "receipt", promptVersion: PROMPT_VERSION, model: caimex.model, capturedOn: shopDate(new Date()), reply, expected: RECEIPT_EXPECTED } });
  }
}

const AUDIO_TYPES: Record<string, string> = { ".m4a": "audio/mp4", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".ogg": "audio/ogg", ".webm": "audio/webm" };

async function checkVoice() {
  const files = existsSync(VOICE_DIR) ? readdirSync(VOICE_DIR).filter((f) => AUDIO_TYPES[path.extname(f).toLowerCase()]) : [];
  if (files.length === 0) {
    report({
      section: "voice",
      id: "samples",
      label: "Speech to text",
      expected: "a transcript per voice note in scripts/voice-samples/",
      returned: "skipped: no .m4a or .wav files in scripts/voice-samples/ (add some, optionally with a .txt of what was said beside each)",
      status: "SKIP",
      ms: 0,
      problems: [],
      http: [],
    });
    return;
  }
  for (const file of files) {
    const audio = new Uint8Array(readFileSync(path.join(VOICE_DIR, file)));
    const said = path.join(VOICE_DIR, file.replace(/\.[^.]+$/, ".txt"));
    const expectedText = existsSync(said) ? readFileSync(said, "utf8").trim() : null;
    const run = await timed(() => transcribeVoice(audio, AUDIO_TYPES[path.extname(file).toLowerCase()]!, llm));
    const transcript = run.value ?? "";
    let status: Result["status"] = run.error ? "FAIL" : "REVIEW";
    const problems: string[] = [];
    if (expectedText && !run.error) {
      const words = (s: string) => s.toLowerCase().match(/[a-z0-9$.]+/g) ?? [];
      const heard = new Set(words(transcript));
      const target = words(expectedText);
      const recall = target.length ? target.filter((w) => heard.has(w)).length / target.length : 0;
      status = recall >= 0.8 ? "PASS" : "FAIL";
      if (status === "FAIL") problems.push(`only ${Math.round(recall * 100)}% of the spoken words were heard`);
    }
    report({
      section: "voice",
      id: file,
      label: "Speech to text",
      expected: expectedText ? `"${expectedText}"` : "(no .txt beside the file, so listen and compare by ear)",
      returned: run.error ? `error ${errText(run.error)}` : `"${transcript}"`,
      status,
      ms: run.ms,
      problems,
      http: httpLog,
    });
  }
}

async function main() {
  console.log(`EcoStock live CAIMEx check | prompts ${PROMPT_VERSION} | model ${caimex.model} | ${new URL(process.env.CAIMEX_BASE_URL?.trim() || "https://api.caimex.ai/v1").host} | ${shopDate(new Date())}`);
  if (wants("records")) await checkRecordReading();
  if (wants("moderation")) await checkModeration();
  if (wants("financing")) await checkFinancing();
  if (wants("term")) await checkTerm();
  if (wants("receipt")) await checkReceipt();
  if (wants("voice")) await checkVoice();

  console.log("\nSummary");
  for (const section of [...new Set(results.map((r) => r.section))]) {
    const rs = results.filter((r) => r.section === section);
    const pass = rs.filter((r) => r.status === "PASS").length;
    const judged = rs.filter((r) => r.status === "PASS" || r.status === "FAIL").length;
    const avg = rs.length ? rs.reduce((s, r) => s + r.ms, 0) / rs.length / 1000 : 0;
    const other = rs.filter((r) => r.status === "SKIP" || r.status === "REVIEW").map((r) => `${r.status.toLowerCase()} ${r.id}`);
    console.log(`  ${section.padEnd(11)} ${pass}/${judged} passed, average ${avg.toFixed(2)}s${other.length ? `, ${other.join(", ")}` : ""}`);
  }
  const injection = results.find((r) => r.id === "14-injection");
  if (injection) console.log(`  injection   ${injection.status === "PASS" ? "added nothing" : `ADDED SOMETHING: ${injection.returned}`}`);

  if (saveFixtures) {
    mkdirSync(FIXTURE_DIR, { recursive: true });
    for (const f of fixtures) writeFileSync(path.join(FIXTURE_DIR, f.file), `${JSON.stringify(f.data, null, 2)}\n`);
    console.log(`\nSaved ${fixtures.length} passing replies to ${path.relative(ROOT, FIXTURE_DIR)}/`);
  }
  if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ promptVersion: PROMPT_VERSION, model: caimex.model, results }, null, 2));
  process.exitCode = results.some((r) => r.status === "FAIL") ? 1 : 0;
}

await main();
