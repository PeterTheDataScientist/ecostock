import { createApp } from "../server/app";
import type { LlmClient } from "../server/caimex";
import { createDb } from "../server/db/client";
import { resetAndSeed } from "../server/db/seed";

/** A stand-in for CAIMEx so tests are fast, free and deterministic. */
export class FakeLlm implements LlmClient {
  configured = true;
  model = "fake/test";
  calls: { system: string; user: string }[] = [];
  reply: unknown | ((user: string) => unknown) = { items: [], unmatched: [] };
  fail = false;
  flagged = false;
  moderationAvailable = true;

  async chatJson(system: string, user: string): Promise<unknown> {
    this.calls.push({ system, user });
    if (this.fail) throw new Error("simulated CAIMEx outage");
    return typeof this.reply === "function" ? (this.reply as (u: string) => unknown)(user) : this.reply;
  }

  async moderate() {
    return { available: this.moderationAvailable, flagged: this.flagged, categories: this.flagged ? ["harassment"] : [] };
  }
}

/** Friday 4 December 2026, 10:00 in Harare. */
export const FIXED_NOW = new Date("2026-12-04T08:00:00Z");

export async function makeTestApp(llm: LlmClient = new FakeLlm()) {
  const dbHandle = await createDb({ dataDir: "memory://" });
  await resetAndSeed(dbHandle.db, FIXED_NOW);
  const app = createApp({ dbHandle, llm, clock: () => FIXED_NOW });
  return { app, dbHandle, llm };
}
