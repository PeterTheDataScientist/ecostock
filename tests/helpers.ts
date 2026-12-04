import type { IncomingMessage, ServerResponse } from "node:http";
import { createApp } from "../server/app";
import { DEMO_ACCOUNT, SESSION_COOKIE, signSession } from "../server/auth";
import { CaimexError, type ChatOptions, type LlmClient } from "../server/caimex";
import { createDb } from "../server/db/client";
import { resetAndSeed } from "../server/db/seed";

/** A stand-in for CAIMEx so tests are fast, free and deterministic. */
export class FakeLlm implements LlmClient {
  configured = true;
  model = "fake/test";
  calls: { system: string; user: string; imageUrl?: string; timeoutMs?: number }[] = [];
  transcript = "Ndatengesa mafuta mashanu";
  transcribeCalls: { bytes: number; mimeType: string; prompt?: string }[] = [];
  reply: unknown | ((user: string) => unknown) = { items: [], unmatched: [] };
  fail = false;
  flagged = false;
  moderationAvailable = true;
  moderationCalls = 0;
  voiceAvailable: boolean | null = null;
  /** Set to 402 or 403 to act like a CAIMEx plan without speech to text. */
  voicePlanStatus: number | null = null;

  async chatJson(system: string, user: string, imageUrl?: string, options: ChatOptions = {}): Promise<unknown> {
    this.calls.push({ system, user, imageUrl, timeoutMs: options.timeoutMs });
    if (this.fail) throw new Error("simulated CAIMEx outage");
    return typeof this.reply === "function" ? (this.reply as (u: string) => unknown)(user) : this.reply;
  }

  async transcribe(audio: Uint8Array, mimeType: string, prompt?: string): Promise<string> {
    this.transcribeCalls.push({ bytes: audio.byteLength, mimeType, prompt });
    if (this.voicePlanStatus) {
      this.voiceAvailable = false;
      throw new CaimexError("Speech to text is not on this CAIMEx plan", this.voicePlanStatus);
    }
    if (this.fail) throw new Error("simulated CAIMEx outage");
    this.voiceAvailable = true;
    return this.transcript;
  }

  async moderate() {
    this.moderationCalls++;
    return { available: this.moderationAvailable, flagged: this.flagged, categories: this.flagged ? ["harassment"] : [] };
  }
}

/** Friday 4 December 2026, 10:00 in Harare. */
export const FIXED_NOW = new Date("2026-12-04T08:00:00Z");

/** The session secret for tests (production reads SESSION_SECRET). */
export const TEST_AUTH = { secret: "test-session-secret" };

/** A valid session cookie for the demo account, as a successful sign in would set. */
export const sessionCookie = (secret = TEST_AUTH.secret) => `${SESSION_COOKIE}=${signSession(secret, DEMO_ACCOUNT.id, Date.now())}`;

/**
 * Most tests are about the shop, not sign in: this sends every request as the
 * signed-in demo trader. Sign in itself is tested against the bare app.
 */
export function signedIn(app: (req: IncomingMessage, res: ServerResponse) => void) {
  const cookie = sessionCookie();
  return (req: IncomingMessage, res: ServerResponse) => {
    req.headers.cookie = [req.headers.cookie, cookie].filter(Boolean).join("; ");
    app(req, res);
  };
}

export async function makeTestApp(llm: LlmClient = new FakeLlm()) {
  const dbHandle = await createDb({ dataDir: "memory://" });
  await resetAndSeed(dbHandle.db, FIXED_NOW);
  const bare = createApp({ dbHandle, llm, clock: () => FIXED_NOW, aiRateLimit: { capacity: 1000, refillPerMinute: 1000 }, auth: TEST_AUTH });
  return { app: signedIn(bare), bare, dbHandle, llm };
}
