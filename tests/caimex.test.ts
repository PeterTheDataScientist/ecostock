import { describe, expect, it } from "vitest";
import { CaimexClient, CaimexError, extractJson } from "../server/caimex";

type Call = { url: string; body: Record<string, unknown>; headers: Record<string, string> };

function fakeFetch(responses: (Response | Error | "hang")[]) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    const body = init.body instanceof FormData ? Object.fromEntries(init.body.entries()) : JSON.parse(String(init.body));
    calls.push({ url, body: body as Record<string, unknown>, headers: init.headers as Record<string, string> });
    const next = responses.shift();
    if (next === "hang") {
      return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))));
    }
    if (next instanceof Error) throw next;
    return next ?? new Response("{}", { status: 500 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const ok = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200, headers: { "content-type": "application/json" } });

const logs: string[] = [];
const make = (fetchImpl: typeof fetch, extra: Partial<ConstructorParameters<typeof CaimexClient>[0]> = {}) =>
  new CaimexClient({ apiKey: "sk-test-secret", fetchImpl, maxRetries: 2, timeoutMs: 200, log: (e, d) => logs.push(JSON.stringify({ e, ...d })), ...extra });

describe("CaimexClient", () => {
  it("sends an OpenAI-compatible request with JSON mode and the bearer key", async () => {
    const { impl, calls } = fakeFetch([ok('{"items":[]}')]);
    const out = await make(impl).chatJson("sys", "user");
    expect(out).toEqual({ items: [] });
    expect(calls[0]!.url).toBe("https://api.caimex.ai/v1/chat/completions");
    expect(calls[0]!.body).toMatchObject({ model: "caimex/auto", temperature: 0, response_format: { type: "json_object" } });
    expect(calls[0]!.headers.Authorization).toBe("Bearer sk-test-secret");
  });

  it("retries on 5xx and 429, then succeeds", async () => {
    const { impl, calls } = fakeFetch([new Response("", { status: 503 }), new Response("", { status: 429 }), ok('{"a":1}')]);
    expect(await make(impl).chatJson("s", "u")).toEqual({ a: 1 });
    expect(calls).toHaveLength(3);
  });

  it("gives up after the retry budget", async () => {
    const { impl } = fakeFetch([new Response("", { status: 500 }), new Response("", { status: 500 }), new Response("", { status: 500 })]);
    await expect(make(impl).chatJson("s", "u")).rejects.toBeInstanceOf(CaimexError);
  });

  it("times out a hanging request and retries", async () => {
    const { impl, calls } = fakeFetch(["hang", ok('{"ok":true}')]);
    expect(await make(impl).chatJson("s", "u")).toEqual({ ok: true });
    expect(calls).toHaveLength(2);
  });

  it("retries without response_format if the model rejects it", async () => {
    const { impl, calls } = fakeFetch([new Response("bad param", { status: 400 }), ok('{"x":2}')]);
    expect(await make(impl).chatJson("s", "u")).toEqual({ x: 2 });
    expect(calls[1]!.body.response_format).toBeUndefined();
  });

  it("refuses to call out when no key is configured", async () => {
    const { impl, calls } = fakeFetch([]);
    const client = new CaimexClient({ fetchImpl: impl });
    expect(client.configured).toBe(false);
    await expect(client.chatJson("s", "u")).rejects.toThrow(/not configured/);
    expect(calls).toHaveLength(0);
  });

  it("treats a missing moderation endpoint as unavailable rather than failing", async () => {
    const { impl } = fakeFetch([new Response("", { status: 404 })]);
    expect(await make(impl).moderate("hi")).toEqual({ available: false, flagged: false, categories: [] });
  });

  it("reports flagged moderation categories", async () => {
    const body = { results: [{ flagged: true, categories: { harassment: true, violence: false } }] };
    const { impl } = fakeFetch([new Response(JSON.stringify(body), { status: 200 })]);
    expect(await make(impl).moderate("x")).toEqual({ available: true, flagged: true, categories: ["harassment"] });
  });

  it("never writes the API key to the logs", () => {
    expect(logs.join("\n")).not.toContain("sk-test-secret");
  });
});

describe("extractJson", () => {
  it("handles code fences and surrounding chatter", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"b":2} thanks')).toEqual({ b: 2 });
    expect(() => extractJson("no json here")).toThrow();
  });

  it("uses one Idempotency-Key for all retries of a request, and a new one per request", async () => {
    const { impl, calls } = fakeFetch([new Response("", { status: 503 }), ok('{"a":1}'), ok('{"b":2}')]);
    const client = make(impl);
    await client.chatJson("s", "u");
    await client.chatJson("s", "u");
    expect(calls[0]!.headers["Idempotency-Key"]).toBeTruthy();
    expect(calls[1]!.headers["Idempotency-Key"]).toBe(calls[0]!.headers["Idempotency-Key"]);
    expect(calls[2]!.headers["Idempotency-Key"]).not.toBe(calls[0]!.headers["Idempotency-Key"]);
  });

  it("sends a receipt photo as an image_url content part", async () => {
    const { impl, calls } = fakeFetch([ok('{"entries":[]}')]);
    await make(impl).chatJson("sys", "read this", "data:image/png;base64,AAAA");
    const messages = calls[0]!.body.messages as { role: string; content: unknown }[];
    expect(messages[1]!.content).toEqual([
      { type: "text", text: "read this" },
      { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } },
    ]);
  });

  it("transcribes audio as multipart with the speech model and a prompt hint", async () => {
    const { impl, calls } = fakeFetch([new Response(JSON.stringify({ model: "auto-stt", text: " Ndatengesa mafuta " }), { status: 200 })]);
    const text = await make(impl).transcribe(new Uint8Array([1, 2, 3]), "audio/webm", "mafuta, chingwa");
    expect(text).toBe("Ndatengesa mafuta");
    expect(calls[0]!.url).toBe("https://api.caimex.ai/v1/audio/transcriptions");
    expect(calls[0]!.body.model).toBe("auto-stt");
    expect(calls[0]!.body.prompt).toBe("mafuta, chingwa");
    expect(calls[0]!.body.file).toBeInstanceOf(Blob);
    expect(calls[0]!.headers["Content-Type"]).toBeUndefined();
  });

  it("refuses to transcribe without a key", async () => {
    const client = new CaimexClient({ apiKey: "" });
    await expect(client.transcribe(new Uint8Array([1]), "audio/webm")).rejects.toBeInstanceOf(CaimexError);
  });
});
