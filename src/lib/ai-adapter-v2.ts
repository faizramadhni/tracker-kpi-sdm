/**
 * Versioned AI Adapter (v2) for FGD Two-Layer Analysis.
 * Preserves src/lib/ai-draft.ts untouched while adding timeout, retry/backoff,
 * configurable max_tokens, and token usage tracking.
 */

import type { AiProviderName } from "./ai-draft";
import type { TokenUsageSummary } from "./fgd-ai-v2-types";

export interface AiAdapterV2Params {
  provider: AiProviderName;
  model: string;
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface AiAdapterV2Response {
  text: string;
  usage: TokenUsageSummary;
}

export type AiAdapterV2Caller = (params: AiAdapterV2Params) => Promise<AiAdapterV2Response>;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

async function executeSingleCall(params: AiAdapterV2Params): Promise<AiAdapterV2Response> {
  const timeoutMs = Math.max(1000, params.timeoutMs ?? 45000);
  const maxTokens = Math.max(256, params.maxTokens ?? 4096);
  const signal = AbortSignal.timeout(timeoutMs);

  if (params.provider === "anthropic") {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal,
      headers: {
        "Content-Type": "application/json",
        "x-api-key": params.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: params.model || "claude-3-5-sonnet-latest",
        max_tokens: maxTokens,
        system: params.systemPrompt,
        messages: [{ role: "user", content: params.userPrompt }],
      }),
    });

    if (!res.ok) {
      const err = new Error(`Anthropic API gagal (${res.status}).`) as Error & {
        status?: number;
      };
      err.status = res.status;
      throw err;
    }

    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const inputTokens = Number(data.usage?.input_tokens || 0);
    const outputTokens = Number(data.usage?.output_tokens || 0);

    return {
      text: data.content?.find((c) => c.type === "text")?.text || "[]",
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: inputTokens + outputTokens,
        callsCount: 1,
      },
    };
  }

  const baseUrl =
    process.env.AI_OPENAI_BASE_URL || "https://api.openai.com/v1/chat/completions";
  const res = await fetch(baseUrl, {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({
      model: params.model || "gpt-4o-mini",
      temperature: 0.1,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
    }),
  });

  if (!res.ok) {
    const err = new Error(`OpenAI-compatible API gagal (${res.status}).`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };
  const inputTokens = Number(data.usage?.prompt_tokens || 0);
  const outputTokens = Number(data.usage?.completion_tokens || 0);

  return {
    text: data.choices?.[0]?.message?.content || "[]",
    usage: {
      inputTokens,
      outputTokens,
      totalTokens: Number(data.usage?.total_tokens || inputTokens + outputTokens),
      callsCount: 1,
    },
  };
}

function isRetryableError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (typeof status === "number" && isRetryableStatus(status)) return true;
  const name = (err as { name?: string })?.name;
  if (name === "TimeoutError" || name === "AbortError" || name === "TypeError") {
    return true;
  }
  const code = (err as { code?: string })?.code;
  return (
    code === "ECONNRESET" ||
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "ENOTFOUND"
  );
}

/**
 * Sanitizes provider errors so API keys, prompts, or transcript snippets are never leaked.
 */
export function sanitizeProviderError(err: unknown): Error {
  const status = (err as { status?: number })?.status;
  if (typeof status === "number") {
    return new Error(`Pemanggilan provider AI gagal (HTTP ${status}).`);
  }
  const name = (err as { name?: string })?.name;
  if (name === "TimeoutError" || name === "AbortError") {
    return new Error("Pemanggilan provider AI melebihi batas waktu (timeout).");
  }
  return new Error("Koneksi ke provider AI gagal karena gangguan jaringan.");
}

/**
 * Calls the configured LLM provider with timeout and exponential backoff retry on transient errors.
 */
export async function callModelV2(
  params: AiAdapterV2Params,
  caller: AiAdapterV2Caller = executeSingleCall
): Promise<AiAdapterV2Response> {
  const maxRetries = Math.max(0, params.maxRetries ?? 2);
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await caller(params);
    } catch (err) {
      lastError = err;
      if (!isRetryableError(err) || attempt === maxRetries) {
        throw sanitizeProviderError(err);
      }
      const backoffMs = Math.min(8000, 500 * Math.pow(2, attempt));
      await sleep(backoffMs);
    }
  }

  throw sanitizeProviderError(lastError);
}
