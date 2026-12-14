import { env } from '../../config/env';
import { ProviderError, providerFetch, readJson } from '../http';

/**
 * Server-side model adapter (spec §16): the company's own OpenAI or Anthropic key,
 * never sent to a browser. `AI_PROVIDER=mock` answers with the caller's `mock`
 * reply, for development and tests (refused in staging and production).
 */
export type AiService = 'openai' | 'anthropic';

export const DEFAULT_MODEL: Record<AiService, string> = {
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-5-5',
};

export interface ModelCall {
  service: AiService;
  apiKey: string;
  model: string;
  system: string;
  user: string;
  /** One picture to look at (JPEG, already made small). */
  image?: { base64: string };
  /** Ask for a single JSON object back. */
  json?: boolean;
  maxTokens?: number;
  /** What the development model answers. */
  mock: () => string;
}
export interface ModelReply {
  text: string;
  inputTokens: number;
  outputTokens: number;
  provider: string;
  model: string;
}

const TIMEOUT_MS = 30_000;

export async function callModel(c: ModelCall): Promise<ModelReply> {
  const maxTokens = c.maxTokens ?? 500;
  if (env.AI_PROVIDER === 'mock') {
    return {
      text: c.mock(),
      inputTokens: Math.ceil((c.system.length + c.user.length) / 4),
      outputTokens: 50,
      provider: 'mock',
      model: 'mock',
    };
  }
  return c.service === 'anthropic' ? anthropic(c, maxTokens) : openai(c, maxTokens);
}

async function openai(c: ModelCall, maxTokens: number): Promise<ModelReply> {
  const content = c.image
    ? [
        { type: 'text', text: c.user },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${c.image.base64}` } },
      ]
    : c.user;
  const res = await providerFetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${c.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: c.model,
      temperature: 0.2,
      max_tokens: maxTokens,
      ...(c.json ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'system', content: c.system },
        { role: 'user', content },
      ],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = await readJson<{
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  }>(res, (b) => (b as { error?: { message?: string } } | null)?.error?.message);
  return {
    text: json.choices?.[0]?.message?.content?.trim() ?? '',
    inputTokens: json.usage?.prompt_tokens ?? 0,
    outputTokens: json.usage?.completion_tokens ?? 0,
    provider: 'openai',
    model: c.model,
  };
}

async function anthropic(c: ModelCall, maxTokens: number): Promise<ModelReply> {
  const content = [
    ...(c.image
      ? [
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/jpeg', data: c.image.base64 },
          },
        ]
      : []),
    {
      type: 'text',
      text: c.json ? `${c.user}\n\nAnswer with one JSON object only.` : c.user,
    },
  ];
  const res = await providerFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': c.apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: c.model,
      max_tokens: maxTokens,
      temperature: 0.2,
      system: c.system,
      messages: [{ role: 'user', content }],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const json = await readJson<{
    content?: { type: string; text?: string }[];
    usage?: { input_tokens?: number; output_tokens?: number };
  }>(res, (b) => (b as { error?: { message?: string } } | null)?.error?.message);
  const text = (json.content ?? [])
    .filter((p) => p.type === 'text')
    .map((p) => p.text ?? '')
    .join('')
    .trim();
  return {
    text,
    inputTokens: json.usage?.input_tokens ?? 0,
    outputTokens: json.usage?.output_tokens ?? 0,
    provider: 'anthropic',
    model: c.model,
  };
}

/** The JSON object in a model's answer, or null. Models sometimes wrap it in text or fences. */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const v: unknown = JSON.parse(text.slice(start, end + 1));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export { ProviderError };
