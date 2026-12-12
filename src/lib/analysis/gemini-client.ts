import { getSecOpsConfig } from "@/lib/security/config";
import { getRateLimiterStore } from "@/lib/security/rate-limiter";

function isolateJson(text: string): string {
  const trimmed = text.trim().replace(/^\uFEFF/, "");
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fencedMatch ? fencedMatch[1] : trimmed).trim();
  const start = body.search(/[[{]/);
  return start > 0 ? body.slice(start) : body;
}

/** Drop comments and trailing commas, and quote bare object keys. */
function relaxJson(input: string): string {
  let out = "";
  let i = 0;
  let inString = false;
  let escaped = false;

  while (i < input.length) {
    const ch = input[i];

    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      i++;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i++;
      continue;
    }

    if (ch === "/" && input[i + 1] === "/") {
      i += 2;
      while (i < input.length && input[i] !== "\n") i++;
      continue;
    }

    if (ch === "/" && input[i + 1] === "*") {
      i += 2;
      while (i < input.length && !(input[i] === "*" && input[i + 1] === "/")) i++;
      i += 2;
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      const keyMatch = /^[A-Za-z_][A-Za-z0-9_]*/.exec(input.slice(i));
      const word = keyMatch?.[0] ?? ch;
      let k = i + word.length;
      while (k < input.length && /\s/.test(input[k])) k++;
      if (input[k] === ":") {
        out += `"${word}"`;
        i += word.length;
        continue;
      }
    }

    out += ch;
    i++;
  }

  let cleaned = "";
  inString = false;
  escaped = false;
  for (let n = 0; n < out.length; n++) {
    const ch = out[n];
    if (inString) {
      cleaned += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let k = n + 1;
      while (k < out.length && /\s/.test(out[k])) k++;
      if (out[k] === "}" || out[k] === "]") continue;
    }
    cleaned += ch;
  }

  return cleaned;
}

/** Close a response that was cut off at the token limit. */
function closeTruncatedJson(input: string): string {
  let out = "";
  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    out += ch;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{" || ch === "[") stack.push(ch === "{" ? "}" : "]");
    else if ((ch === "}" || ch === "]") && stack[stack.length - 1] === ch) stack.pop();
  }

  if (inString) out += '"';
  out = out.replace(/,\s*$/, "");
  while (stack.length > 0) out += stack.pop();
  return out;
}

export function extractJsonFromText(text: string): unknown {
  const candidate = isolateJson(text);
  const attempts = [
    candidate,
    relaxJson(candidate),
    closeTruncatedJson(relaxJson(candidate)),
  ];

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt);
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Invalid JSON");
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_LIVE_MODEL = "gemini-3.8-live";

/** Why an AI call produced no usable result. Each one maps to a specific, user-facing reason. */
export type AiFailureCode =
  | "disabled"
  | "no_key"
  | "budget_exhausted"
  | "invalid_key"
  | "model_unavailable"
  | "rate_limited"
  | "overloaded"
  | "timeout"
  | "network"
  | "bad_response";

/** Token counts as reported by the provider, when it reports them. */
export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

function readUsage(input: unknown, output: unknown): AiUsage | undefined {
  const i = Number(input);
  const o = Number(output);
  return Number.isFinite(i) && Number.isFinite(o) ? { inputTokens: i, outputTokens: o } : undefined;
}

export type AiResult<T> =
  | { ok: true; data: T; model: string; provider: "gemini" | "openai"; usage?: AiUsage }
  | { ok: false; code: AiFailureCode; reason: string; status?: number };

const FAILURE_REASONS: Record<AiFailureCode, string> = {
  disabled: "AI is switched off on this server (AI_ENABLED=false).",
  no_key: "No AI API key is configured on this server.",
  budget_exhausted: "Today's AI request budget is used up.",
  invalid_key: "The AI provider rejected the server's API key.",
  model_unavailable: "The configured AI model is not available to this API key.",
  rate_limited: "The AI provider is rate-limiting this server.",
  overloaded: "The AI provider is overloaded right now (high demand).",
  timeout: "The AI provider took too long to answer.",
  network: "The AI provider could not be reached.",
  bad_response: "The AI provider returned a response that could not be used.",
};

export function describeAiFailure(code: AiFailureCode): string {
  return FAILURE_REASONS[code];
}

export function aiFailure(code: AiFailureCode, status?: number): { ok: false; code: AiFailureCode; reason: string; status?: number } {
  return { ok: false, code, reason: FAILURE_REASONS[code], status };
}

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function getGeminiFallbackModel(): string | undefined {
  const fallback = process.env.GEMINI_FALLBACK_MODEL?.trim();
  return fallback && fallback !== getGeminiModel() ? fallback : undefined;
}

export function getGeminiLiveModel(): string {
  return process.env.GEMINI_LIVE_MODEL?.trim() || DEFAULT_GEMINI_LIVE_MODEL;
}

function parsePositive(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Maps an HTTP status from the provider to a failure code, and says whether retrying can help. */
export function classifyProviderStatus(status: number, message = ""): { code: AiFailureCode; retryable: boolean } {
  if (status === 429) return { code: "rate_limited", retryable: true };
  if (status === 503 || status === 502 || status === 500 || status === 504) return { code: "overloaded", retryable: true };
  if (status === 404) return { code: "model_unavailable", retryable: false };
  if (status === 401 || status === 403) return { code: "invalid_key", retryable: false };
  if (status === 400 && /api key/i.test(message)) return { code: "invalid_key", retryable: false };
  if (status === 400 && /model/i.test(message)) return { code: "model_unavailable", retryable: false };
  return { code: "bad_response", retryable: false };
}

/** Exponential backoff with full jitter, capped, honouring Retry-After when the provider sends one. */
export function backoffDelayMs(attempt: number, retryAfterHeader?: string | null, baseMs = 600): number {
  const retryAfter = Number.parseFloat(retryAfterHeader ?? "");
  if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter * 1000, 8000);
  const cap = Math.min(baseMs * 2 ** attempt, 6000);
  return Math.round(cap / 2 + Math.random() * (cap / 2));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface GenerateJsonOptions {
  systemPrompt: string;
  userPrompt: string;
  maxOutputTokens?: number;
  temperature?: number;
  /** Per-attempt timeout. */
  timeoutMs?: number;
  /** Optional Gemini responseSchema (OpenAPI subset) for structured output. */
  responseSchema?: Record<string, unknown>;
  /** Skip the daily AI budget (only for callers that have already charged it). */
  skipBudget?: boolean;
}

type AttemptOutcome =
  | { ok: true; text: string; usage?: AiUsage }
  | { ok: false; code: AiFailureCode; status?: number; retryable: boolean; retryAfter?: string | null };

async function attemptGemini(model: string, apiKey: string, opts: GenerateJsonOptions, timeoutMs: number): Promise<AttemptOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const res = await fetch(url, {
      method: "POST",
      // The key travels in a header, never in the URL, so it can't end up in proxy or access logs.
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: opts.systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: opts.userPrompt }] }],
        generationConfig: {
          temperature: opts.temperature ?? 0.2,
          maxOutputTokens: opts.maxOutputTokens ?? getSecOpsConfig().aiMaxOutputTokens,
          responseMimeType: "application/json",
          ...(opts.responseSchema ? { responseSchema: opts.responseSchema } : {}),
        },
      }),
    });
    if (!res.ok) {
      let message = "";
      try {
        const body = await res.json();
        message = String(body?.error?.message ?? "");
      } catch {
        // ignore unreadable error bodies
      }
      const { code, retryable } = classifyProviderStatus(res.status, message);
      // Log the provider's own message (never the key) so operators can see why AI is off.
      console.warn(
        JSON.stringify({ service: "briefready", event: "ai_provider_error", provider: "gemini", model, status: res.status, code, message: message.slice(0, 300) })
      );
      return { ok: false, code, status: res.status, retryable, retryAfter: res.headers.get("retry-after") };
    }
    const data = await res.json();
    const parts: Array<{ text?: string; thought?: boolean }> = data?.candidates?.[0]?.content?.parts ?? [];
    const text = parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("");
    if (!text.trim()) return { ok: false, code: "bad_response", retryable: true };
    return { ok: true, text, usage: readUsage(data?.usageMetadata?.promptTokenCount, data?.usageMetadata?.candidatesTokenCount) };
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    return { ok: false, code: aborted ? "timeout" : "network", retryable: true };
  } finally {
    clearTimeout(timer);
  }
}

async function attemptOpenAI(apiKey: string, opts: GenerateJsonOptions, timeoutMs: number): Promise<AttemptOutcome & { model?: string }> {
  const baseUrl = (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, "");
  const model = process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: opts.temperature ?? 0.2,
        max_tokens: opts.maxOutputTokens ?? getSecOpsConfig().aiMaxOutputTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: opts.systemPrompt },
          { role: "user", content: opts.userPrompt },
        ],
      }),
    });
    if (!res.ok) {
      const { code, retryable } = classifyProviderStatus(res.status);
      console.warn(JSON.stringify({ service: "briefready", event: "ai_provider_error", provider: "openai", model, status: res.status, code }));
      return { ok: false, code, status: res.status, retryable, retryAfter: res.headers.get("retry-after") };
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) return { ok: false, code: "bad_response", retryable: true };
    return { ok: true, text, model, usage: readUsage(data?.usage?.prompt_tokens, data?.usage?.completion_tokens) };
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    return { ok: false, code: aborted ? "timeout" : "network", retryable: true };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls the configured provider (Gemini, else OpenAI) and parses a JSON reply.
 * - Retries 429 / 5xx / timeouts / network errors with jittered exponential backoff.
 * - Tries GEMINI_FALLBACK_MODEL once the primary model is exhausted or unavailable.
 * - Charges the shared daily AI budget once per call, and refunds it when nothing usable came back.
 * - Never throws; failures come back with a specific code and reason.
 */
export async function generateJson(opts: GenerateJsonOptions): Promise<AiResult<unknown>> {
  const secOps = getSecOpsConfig();
  if (!secOps.aiEnabled) return aiFailure("disabled");
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!geminiKey && !openaiKey) return aiFailure("no_key");

  const store = getRateLimiterStore();
  if (!opts.skipBudget) {
    const budget = await store.tryConsumeAiBudget();
    if (!budget.allowed) return aiFailure("budget_exhausted");
  }

  const retries = parsePositive(process.env.AI_MAX_RETRIES, 2);
  const timeoutMs = opts.timeoutMs ?? parsePositive(process.env.AI_TIMEOUT_MS, 30_000);
  let last: { code: AiFailureCode; status?: number } = { code: "network" };

  const finish = async (outcome: AiResult<unknown>): Promise<AiResult<unknown>> => {
    if (!outcome.ok && !opts.skipBudget) await store.refundAiBudget();
    return outcome;
  };

  if (geminiKey) {
    const models = [getGeminiModel(), getGeminiFallbackModel()].filter((m): m is string => Boolean(m));
    for (const model of models) {
      for (let attempt = 0; attempt <= retries; attempt++) {
        const outcome = await attemptGemini(model, geminiKey, opts, timeoutMs);
        if (outcome.ok) {
          try {
            return { ok: true, data: extractJsonFromText(outcome.text), model, provider: "gemini", usage: outcome.usage };
          } catch {
            last = { code: "bad_response" };
            if (attempt < retries) continue;
            break;
          }
        }
        last = { code: outcome.code, status: outcome.status };
        if (outcome.code === "invalid_key") return finish(aiFailure("invalid_key", outcome.status));
        if (!outcome.retryable || attempt === retries) break;
        await sleep(backoffDelayMs(attempt, outcome.retryAfter));
      }
    }
    return finish(aiFailure(last.code, last.status));
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    const outcome = await attemptOpenAI(openaiKey as string, opts, timeoutMs);
    if (outcome.ok) {
      try {
        return { ok: true, data: extractJsonFromText(outcome.text), model: outcome.model ?? "openai", provider: "openai", usage: outcome.usage };
      } catch {
        last = { code: "bad_response" };
        continue;
      }
    }
    last = { code: outcome.code, status: outcome.status };
    if (!outcome.retryable || attempt === retries) break;
    await sleep(backoffDelayMs(attempt, outcome.retryAfter));
  }
  return finish(aiFailure(last.code, last.status));
}

/**
 * Backwards-compatible helper: the parsed JSON, or null when AI is unavailable.
 * Prefer `generateJson` when the caller needs to know why.
 */
export async function callGeminiJson(systemPrompt: string, userPrompt: string, maxOutputTokens?: number): Promise<unknown | null> {
  const result = await generateJson({ systemPrompt, userPrompt, maxOutputTokens });
  return result.ok ? result.data : null;
}
