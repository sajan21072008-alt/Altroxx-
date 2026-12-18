import type { Content } from '@google/genai';
import { getAppUrl } from './securityHelpers.js';

const OPENROUTER_API_URL = 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_OPENROUTER_MODEL = 'openrouter/auto';
const FREE_OPENROUTER_MODEL = 'openrouter/free';
const DEFAULT_MAX_TOKENS = 4096;
const REQUEST_TIMEOUT_MS = 60_000;

export type OpenRouterMessageContent =
  | string
  | Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    >;

export interface OpenRouterMessage {
  role: 'system' | 'user' | 'assistant';
  content: OpenRouterMessageContent;
}

export function isOpenRouterConfigured(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY?.trim());
}

export function getOpenRouterDefaultModel(): string {
  return process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL;
}

function redactKey(message: string): string {
  return message.replace(/sk-or-[A-Za-z0-9_-]+/g, '[redacted]').slice(0, 320);
}

function combineSignals(parentSignal?: AbortSignal, timeoutMs = REQUEST_TIMEOUT_MS): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(5_000, timeoutMs));
  const onParentAbort = () => controller.abort();
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onParentAbort);
    },
  };
}

export function contentsToOpenRouterMessages(
  contents: Content[],
  systemInstruction?: string
): OpenRouterMessage[] {
  const messages: OpenRouterMessage[] = [];
  if (systemInstruction?.trim()) {
    messages.push({
      role: 'system',
      content: systemInstruction.trim(),
    });
  }

  for (const item of contents) {
    const role: 'user' | 'assistant' = item.role === 'model' ? 'assistant' : 'user';
    const parts = Array.isArray(item.parts) ? item.parts : [];
    const hasImages = parts.some((p) => Boolean(p.inlineData?.data && p.inlineData?.mimeType));

    if (!hasImages) {
      const text = parts
        .map((p) => (typeof p.text === 'string' ? p.text : ''))
        .filter(Boolean)
        .join('\n')
        .trim();
      if (text) {
        messages.push({ role, content: text });
      }
      continue;
    }

    const richParts: Array<
      | { type: 'text'; text: string }
      | { type: 'image_url'; image_url: { url: string } }
    > = [];
    for (const part of parts) {
      if (typeof part.text === 'string' && part.text.trim()) {
        richParts.push({ type: 'text', text: part.text });
      } else if (
        part.inlineData?.data &&
        part.inlineData?.mimeType &&
        part.inlineData.mimeType.startsWith('image/')
      ) {
        richParts.push({
          type: 'image_url',
          image_url: {
            url: `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`,
          },
        });
      }
    }
    if (richParts.length > 0) {
      messages.push({ role, content: richParts });
    }
  }

  return messages;
}

function parseAffordableMaxTokens(errMsg: string): number | null {
  const match = errMsg.match(/can only afford\s+(\d+)/i);
  if (!match?.[1]) return null;
  const n = Number(match[1]);
  if (!Number.isFinite(n) || n < 256) return null;
  return Math.max(256, Math.min(n - 64, DEFAULT_MAX_TOKENS));
}

export async function generateOpenRouterCompletion(params: {
  messages: OpenRouterMessage[];
  model?: string;
  jsonMode?: boolean;
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; text?: string; model?: string; error?: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, error: 'OPENROUTER_API_KEY is not configured on the server.' };
  }

  const baseModel = params.model?.trim() || getOpenRouterDefaultModel();
  const initialMaxTokens = Math.min(Math.max(params.maxTokens ?? DEFAULT_MAX_TOKENS, 256), 8192);
  const attempts: Array<{ model: string; maxTokens: number; jsonMode: boolean }> = [
    { model: baseModel, maxTokens: initialMaxTokens, jsonMode: Boolean(params.jsonMode) },
  ];

  let lastError = 'OpenRouter request failed.';
  for (let idx = 0; idx < attempts.length; idx++) {
    const attempt = attempts[idx];
    const { signal, didTimeout, cleanup } = combineSignals(params.signal, params.timeoutMs);
    try {
      const res = await fetch(OPENROUTER_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': getAppUrl(),
          'X-Title': 'altroxx',
        },
        body: JSON.stringify({
          model: attempt.model,
          messages: params.messages,
          max_tokens: attempt.maxTokens,
          ...(attempt.jsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal,
      });

      const data = (await res.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message?: string };
      };

      if (res.ok) {
        const text = data.choices?.[0]?.message?.content;
        if (typeof text !== 'string' || !text.trim()) {
          lastError = 'OpenRouter returned an empty response.';
          if (attempt.jsonMode && attempts.length < 4) {
            attempts.push({
              model: attempt.model,
              maxTokens: attempt.maxTokens,
              jsonMode: false,
            });
            continue;
          }
          if (attempt.model !== FREE_OPENROUTER_MODEL && attempts.length < 4) {
            attempts.push({
              model: FREE_OPENROUTER_MODEL,
              maxTokens: Math.min(attempt.maxTokens, 2048),
              jsonMode: false,
            });
          }
          continue;
        }
        return {
          ok: true,
          text,
          model: data.model || attempt.model,
        };
      }

      lastError = redactKey(data.error?.message || `OpenRouter HTTP ${res.status}`);
      const isCreditOrTokenError =
        res.status === 402 || /more credits|fewer max_tokens|can only afford/i.test(lastError);

      if (isCreditOrTokenError && attempts.length < 4) {
        const affordable = parseAffordableMaxTokens(lastError);
        if (affordable && affordable < attempt.maxTokens) {
          attempts.push({
            model: attempt.model,
            maxTokens: affordable,
            jsonMode: attempt.jsonMode,
          });
          continue;
        }
        if (attempt.model !== FREE_OPENROUTER_MODEL) {
          attempts.push({
            model: FREE_OPENROUTER_MODEL,
            maxTokens: 2048,
            jsonMode: attempt.jsonMode,
          });
          continue;
        }
      }

      if (
        attempt.jsonMode &&
        attempts.length < 4 &&
        (res.status === 400 || /response_format|json_object|structured/i.test(lastError))
      ) {
        attempts.push({
          model: attempt.model,
          maxTokens: attempt.maxTokens,
          jsonMode: false,
        });
        continue;
      }

      break;
    } catch (err) {
      lastError = didTimeout()
        ? 'OpenRouter request timed out.'
        : redactKey(err instanceof Error ? err.message : 'OpenRouter request failed.');
      if (params.signal?.aborted || didTimeout()) break;
    } finally {
      cleanup();
    }
  }

  return { ok: false, error: lastError };
}

export async function streamOpenRouterCompletion(params: {
  messages: OpenRouterMessage[];
  model?: string;
  maxTokens?: number;
  timeoutMs?: number;
  firstTokenTimeoutMs?: number;
  signal?: AbortSignal;
  onDelta: (text: string) => void;
}): Promise<{ ok: boolean; text?: string; model?: string; error?: string }> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, error: 'OPENROUTER_API_KEY is not configured on the server.' };
  }

  const baseModel = params.model?.trim() || getOpenRouterDefaultModel();
  const initialMaxTokens = Math.min(Math.max(params.maxTokens ?? DEFAULT_MAX_TOKENS, 256), 8192);
  const attempts: Array<{ model: string; maxTokens: number }> = [
    { model: baseModel, maxTokens: initialMaxTokens },
  ];

  const { signal, didTimeout, cleanup } = combineSignals(params.signal, params.timeoutMs);
  const firstTokenController = new AbortController();
  let firstTokenTimedOut = false;
  let firstTokenTimer: ReturnType<typeof setTimeout> | null = null;

  const combinedController = new AbortController();
  const forwardAbort = () => combinedController.abort();
  signal.addEventListener('abort', forwardAbort, { once: true });
  firstTokenController.signal.addEventListener('abort', forwardAbort, { once: true });
  if (signal.aborted) combinedController.abort();

  const armFirstTokenTimer = () => {
    if (firstTokenTimer) clearTimeout(firstTokenTimer);
    if (params.firstTokenTimeoutMs && params.firstTokenTimeoutMs > 0) {
      firstTokenTimedOut = false;
      firstTokenTimer = setTimeout(() => {
        firstTokenTimedOut = true;
        firstTokenController.abort();
      }, params.firstTokenTimeoutMs);
    }
  };

  try {
    let lastError = 'OpenRouter stream failed.';

    for (let idx = 0; idx < attempts.length; idx++) {
      const attempt = attempts[idx];
      armFirstTokenTimer();

      const res = await fetch(OPENROUTER_API_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': getAppUrl(),
          'X-Title': 'altroxx',
        },
        body: JSON.stringify({
          model: attempt.model,
          messages: params.messages,
          max_tokens: attempt.maxTokens,
          stream: true,
        }),
        signal: combinedController.signal,
      });

      if (!res.ok || !res.body) {
        if (firstTokenTimer) clearTimeout(firstTokenTimer);
        let msg = `OpenRouter HTTP ${res.status}`;
        try {
          const errJson = (await res.json()) as { error?: { message?: string } };
          if (errJson.error?.message) msg = errJson.error.message;
        } catch {
          // ignore parse failure
        }
        lastError = redactKey(msg);
        const isCreditOrTokenError =
          res.status === 402 || /more credits|fewer max_tokens|can only afford/i.test(lastError);
        if (isCreditOrTokenError && attempts.length < 3) {
          const affordable = parseAffordableMaxTokens(lastError);
          if (affordable && affordable < attempt.maxTokens) {
            attempts.push({ model: attempt.model, maxTokens: affordable });
            continue;
          }
          if (attempt.model !== FREE_OPENROUTER_MODEL) {
            attempts.push({ model: FREE_OPENROUTER_MODEL, maxTokens: 2048 });
            continue;
          }
        }
        return { ok: false, error: lastError };
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let resolvedModel = attempt.model;
      let emittedAny = false;
      let fullText = '';
      let streamErrorMsg = '';

      while (true) {
        if (combinedController.signal.aborted) break;
        const { value, done } = await reader.read();
        if (done || combinedController.signal.aborted) break;

        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';

        for (const frame of frames) {
          for (const line of frame.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const payloadStr = line.slice(5).trim();
            if (!payloadStr || payloadStr === '[DONE]') continue;
            try {
              const parsed = JSON.parse(payloadStr) as {
                model?: string;
                error?: { message?: string };
                choices?: Array<{ delta?: { content?: string } }>;
              };
              if (parsed.error?.message) {
                streamErrorMsg = redactKey(parsed.error.message);
                continue;
              }
              if (parsed.model) resolvedModel = parsed.model;
              const delta = parsed.choices?.[0]?.delta?.content;
              if (typeof delta === 'string' && delta.length > 0) {
                if (!emittedAny && firstTokenTimer) {
                  clearTimeout(firstTokenTimer);
                  firstTokenTimer = null;
                }
                emittedAny = true;
                fullText += delta;
                params.onDelta(delta);
              }
            } catch {
              // Skip malformed SSE chunks
            }
          }
        }
      }

      if (firstTokenTimer) {
        clearTimeout(firstTokenTimer);
        firstTokenTimer = null;
      }

      if (emittedAny && fullText.trim().length > 0) {
        return { ok: true, text: fullText, model: resolvedModel };
      }
      if (params.signal?.aborted) {
        return { ok: false, error: 'Request aborted.' };
      }
      lastError =
        streamErrorMsg ||
        (firstTokenTimedOut
          ? 'OpenRouter first-token timeout.'
          : didTimeout()
            ? 'OpenRouter stream timed out.'
            : 'OpenRouter stream returned no content.');
      if (firstTokenTimedOut || didTimeout()) break;
    }

    return { ok: false, error: lastError };
  } catch (err) {
    return {
      ok: false,
      error: firstTokenTimedOut
        ? 'OpenRouter first-token timeout.'
        : didTimeout()
          ? 'OpenRouter stream timed out.'
          : redactKey(err instanceof Error ? err.message : 'OpenRouter stream failed.'),
    };
  } finally {
    if (firstTokenTimer) clearTimeout(firstTokenTimer);
    signal.removeEventListener('abort', forwardAbort);
    firstTokenController.signal.removeEventListener('abort', forwardAbort);
    cleanup();
  }
}
