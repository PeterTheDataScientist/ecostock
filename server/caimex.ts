/**
 * CAIMEx client. CAIMEx (Econet's AI gateway) exposes an OpenAI-compatible
 * API, so this is a thin, dependency-free wrapper around fetch with the
 * reliability features a live demo needs:
 *
 *  - a hard timeout per request (AbortController)
 *  - retries with exponential backoff and jitter on 429, 5xx and network errors
 *  - JSON output requested via response_format, with a retry without it if the
 *    routed model rejects that parameter
 *  - tolerant JSON extraction (models sometimes wrap JSON in code fences)
 *  - a moderation check that degrades gracefully if the endpoint is absent, and
 *    pauses for an hour when the plan does not include it (401, 402 or 403)
 *  - speech to text that remembers for an hour when the plan does not include it
 *  - a per-call timeout, so slow explanations can wait longer than record reading
 *
 * The key is read from the environment and never logged or sent to the browser.
 */

export interface LlmClient {
  readonly configured: boolean;
  readonly model: string;
  /**
   * Whether speech to text works on this plan: null until the first call, false after
   * CAIMEx refuses it (402 or 403) for an hour, true once a transcription succeeded.
   */
  readonly voiceAvailable: boolean | null;
  /** Chat completion that must return JSON. Optionally with one image (data URL or https URL). */
  chatJson(system: string, user: string, imageUrl?: string, options?: ChatOptions): Promise<unknown>;
  moderate(text: string): Promise<{ available: boolean; flagged: boolean; categories: string[] }>;
  /** Speech to text. `prompt` can carry product words to help recognition. */
  transcribe(audio: Uint8Array, mimeType: string, prompt?: string): Promise<string>;
}

export interface ChatOptions {
  /** Timeout for each attempt of this call, instead of the client default. */
  timeoutMs?: number;
}

/** How long to stop calling a feature that the CAIMEx plan does not include. */
export const PLAN_PAUSE_MS = 60 * 60 * 1000;

export interface CaimexOptions {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  sttModel?: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
  log?: (event: string, data: Record<string, unknown>) => void;
  /** Milliseconds since the epoch; injectable so tests can move time forward. */
  now?: () => number;
}

export class CaimexError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = "CaimexError";
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Pull the first JSON object out of a model reply, ignoring code fences or chatter. */
export function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new CaimexError("CAIMEx reply was not valid JSON");
  }
}

export class CaimexClient implements LlmClient {
  readonly configured: boolean;
  readonly model: string;
  private readonly sttModel: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly log: NonNullable<CaimexOptions["log"]>;
  private readonly now: () => number;
  private moderationPausedUntil = 0;
  private voicePausedUntil = 0;
  private voiceWorked = false;

  constructor(opts: CaimexOptions = {}) {
    this.apiKey = opts.apiKey ?? "";
    this.configured = this.apiKey.length > 0;
    this.baseUrl = (opts.baseUrl ?? "https://api.caimex.ai/v1").replace(/\/+$/, "");
    this.model = opts.model ?? "caimex/auto";
    this.sttModel = opts.sttModel ?? "auto-stt";
    this.timeoutMs = opts.timeoutMs ?? 15000;
    this.maxRetries = opts.maxRetries ?? 2;
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.log = opts.log ?? ((event, data) => console.log(JSON.stringify({ event, ...data })));
    this.now = opts.now ?? Date.now;
  }

  get voiceAvailable(): boolean | null {
    if (!this.configured || this.now() < this.voicePausedUntil) return false;
    return this.voiceWorked ? true : null;
  }

  private async post(path: string, body: unknown, timeoutMs = this.timeoutMs): Promise<Response> {
    let lastError: unknown;
    // One idempotency key for all retries of this logical request: CAIMEx replays the original
    // response instead of running (and billing) the same request twice.
    const idempotencyKey = crypto.randomUUID();
    const isForm = body instanceof FormData;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const started = Date.now();
      try {
        const headers: Record<string, string> = { Authorization: `Bearer ${this.apiKey}`, "Idempotency-Key": idempotencyKey };
        if (!isForm) headers["Content-Type"] = "application/json";
        const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method: "POST",
          headers,
          body: isForm ? body : JSON.stringify(body),
          signal: controller.signal,
        });
        this.log("caimex.request", { path, status: res.status, attempt, ms: Date.now() - started });
        if (res.status === 429 || res.status >= 500) {
          lastError = new CaimexError(`CAIMEx returned ${res.status}`, res.status);
        } else {
          return res;
        }
      } catch (err) {
        lastError = err;
        this.log("caimex.error", { path, attempt, ms: Date.now() - started, error: (err as Error).name });
      } finally {
        clearTimeout(timer);
      }
      if (attempt < this.maxRetries) await sleep(300 * 2 ** attempt + Math.random() * 200);
    }
    throw lastError instanceof CaimexError ? lastError : new CaimexError("CAIMEx did not respond");
  }

  async chatJson(system: string, user: string, imageUrl?: string, options: ChatOptions = {}): Promise<unknown> {
    if (!this.configured) throw new CaimexError("CAIMEx is not configured");
    // With an image, caimex/auto routes only to vision-capable models.
    const userContent = imageUrl
      ? [
          { type: "text", text: user },
          { type: "image_url", image_url: { url: imageUrl } },
        ]
      : user;
    const base = {
      model: this.model,
      temperature: 0,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userContent },
      ],
    };
    let res = await this.post("/chat/completions", { ...base, response_format: { type: "json_object" } }, options.timeoutMs);
    if (res.status === 400) {
      // Some routed models do not accept response_format; the prompt still demands JSON.
      res = await this.post("/chat/completions", base, options.timeoutMs);
    }
    if (!res.ok) throw new CaimexError(`CAIMEx returned ${res.status}`, res.status);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content.length === 0) throw new CaimexError("CAIMEx returned an empty reply");
    return extractJson(content);
  }

  async transcribe(audio: Uint8Array, mimeType: string, prompt?: string): Promise<string> {
    if (!this.configured) throw new CaimexError("CAIMEx is not configured");
    if (this.now() < this.voicePausedUntil) throw new CaimexError("Speech to text is not on this CAIMEx plan", 403);
    const ext = mimeType.includes("webm") ? "webm" : mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") || mimeType.includes("m4a") ? "m4a" : mimeType.includes("wav") ? "wav" : "mp3";
    const form = new FormData();
    form.append("model", this.sttModel);
    form.append("file", new Blob([new Uint8Array(audio)], { type: mimeType }), `voice-note.${ext}`);
    if (prompt) form.append("prompt", prompt);
    const res = await this.post("/audio/transcriptions", form);
    if (res.status === 402 || res.status === 403) {
      this.voicePausedUntil = this.now() + PLAN_PAUSE_MS;
      this.voiceWorked = false;
      this.log("caimex.voice_not_on_plan", { status: res.status, pausedMinutes: PLAN_PAUSE_MS / 60000 });
      throw new CaimexError("Speech to text is not on this CAIMEx plan", res.status);
    }
    if (!res.ok) throw new CaimexError(`CAIMEx transcription returned ${res.status}`, res.status);
    const data = (await res.json()) as { text?: unknown };
    if (typeof data.text !== "string") throw new CaimexError("CAIMEx returned no transcript");
    this.voiceWorked = true;
    return data.text.trim();
  }

  async moderate(text: string): Promise<{ available: boolean; flagged: boolean; categories: string[] }> {
    if (!this.configured) return { available: false, flagged: false, categories: [] };
    // Circuit breaker: the free tier refuses moderation on every call, so stop asking for an hour.
    if (this.now() < this.moderationPausedUntil) return { available: false, flagged: false, categories: [] };
    try {
      const res = await this.post("/moderations", { input: text });
      if (res.status === 401 || res.status === 402 || res.status === 403) {
        this.moderationPausedUntil = this.now() + PLAN_PAUSE_MS;
        this.log("caimex.moderation_not_on_plan", { status: res.status, pausedMinutes: PLAN_PAUSE_MS / 60000 });
        return { available: false, flagged: false, categories: [] };
      }
      if (!res.ok) return { available: false, flagged: false, categories: [] };
      const data = (await res.json()) as { results?: { flagged?: boolean; categories?: Record<string, boolean> }[] };
      const result = data.results?.[0];
      const categories = Object.entries(result?.categories ?? {})
        .filter(([, v]) => v)
        .map(([k]) => k);
      return { available: true, flagged: Boolean(result?.flagged), categories };
    } catch {
      // Moderation being down must not stop a trader recording a sale; the
      // confirm step and strict output validation still apply.
      return { available: false, flagged: false, categories: [] };
    }
  }
}

export function caimexFromEnv(env: NodeJS.ProcessEnv = process.env): CaimexClient {
  return new CaimexClient({
    apiKey: env.CAIMEX_API_KEY?.trim(),
    baseUrl: env.CAIMEX_BASE_URL?.trim() || undefined,
    model: env.CAIMEX_MODEL?.trim() || undefined,
    sttModel: env.CAIMEX_STT_MODEL?.trim() || undefined,
    timeoutMs: env.CAIMEX_TIMEOUT_MS ? Number(env.CAIMEX_TIMEOUT_MS) : undefined,
  });
}
