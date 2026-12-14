import { afterEach, describe, expect, it } from 'vitest';
import { env } from '../../config/env';
import { durationFlags, median } from '../../modules/ai/anomalies';
import { km, score } from '../../modules/ai/dispatch';
import { setProviderFetch } from '../http';
import { callModel, parseJsonObject } from './model';

const mutableEnv = env as { AI_PROVIDER: string };

describe('AI model adapter', () => {
  afterEach(() => {
    setProviderFetch(null);
    mutableEnv.AI_PROVIDER = 'mock';
  });

  function capture(reply: object) {
    const sent: { url: string; init: RequestInit }[] = [];
    setProviderFetch(async (url, init) => {
      sent.push({ url, init });
      return new Response(JSON.stringify(reply), { status: 200 });
    });
    return sent;
  }

  it('calls Anthropic with the key header, system prompt and image', async () => {
    mutableEnv.AI_PROVIDER = 'openai';
    const sent = capture({
      content: [{ type: 'text', text: '{"ok":true}' }],
      usage: { input_tokens: 12, output_tokens: 3 },
    });
    const reply = await callModel({
      service: 'anthropic',
      apiKey: 'sk-ant',
      model: 'claude-haiku-5-5',
      system: 'sys',
      user: 'hello',
      image: { base64: 'AAAA' },
      json: true,
      mock: () => 'unused',
    });
    expect(sent[0]!.url).toBe('https://api.anthropic.com/v1/messages');
    const headers = sent[0]!.init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('sk-ant');
    expect(headers['anthropic-version']).toBe('2023-06-01');
    const body = JSON.parse(String(sent[0]!.init.body));
    expect(body).toMatchObject({ model: 'claude-haiku-5-5', system: 'sys' });
    expect(body.messages[0].content[0]).toMatchObject({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' },
    });
    expect(reply).toMatchObject({ text: '{"ok":true}', inputTokens: 12, provider: 'anthropic' });
  });

  it('calls OpenAI with JSON mode and a bearer key', async () => {
    mutableEnv.AI_PROVIDER = 'openai';
    const sent = capture({
      choices: [{ message: { content: 'hi' } }],
      usage: { prompt_tokens: 5, completion_tokens: 1 },
    });
    await callModel({
      service: 'openai',
      apiKey: 'sk-1',
      model: 'gpt-4o-mini',
      system: 's',
      user: 'u',
      json: true,
      mock: () => '',
    });
    expect(sent[0]!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect((sent[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer sk-1');
    expect(JSON.parse(String(sent[0]!.init.body)).response_format).toEqual({ type: 'json_object' });
  });

  it('turns a provider error into a failure', async () => {
    mutableEnv.AI_PROVIDER = 'openai';
    setProviderFetch(async () => new Response('{"error":{"message":"bad key"}}', { status: 401 }));
    await expect(
      callModel({
        service: 'openai',
        apiKey: 'x',
        model: 'm',
        system: 's',
        user: 'u',
        mock: () => '',
      }),
    ).rejects.toThrow(/bad key/);
  });

  it('finds the JSON object in a wrapped answer', () => {
    expect(parseJsonObject('Here you go:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJsonObject('no json')).toBeNull();
    expect(parseJsonObject('[1,2]')).toBeNull();
  });
});

describe('dispatch and anomaly rules', () => {
  it('measures distance and ranks unavailable people last', () => {
    expect(km({ lat: 6.9271, lng: 79.8612 }, { lat: 7.2906, lng: 80.6337 })).toBeCloseTo(94, -1);
    const base = {
      available: true,
      onLeave: false,
      clashes: [],
      jobsThatDay: 0,
      sameTypeDone: 0,
      skillMatch: false,
      nearestKm: null,
    };
    expect(score({ ...base, available: false })).toBe(0);
    expect(score({ ...base, jobsThatDay: 3 })).toBeLessThan(score(base));
    expect(score({ ...base, sameTypeDone: 5, skillMatch: true })).toBeGreaterThan(score(base));
  });

  it('flags durations far from the usual only with enough samples', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([])).toBeNull();
    const job = (id: string, minutes: number) => ({
      id,
      ref: `J-${id}`,
      title: 't',
      typeId: 'clean',
      minutes,
      inRange: true,
    });
    const usual = ['1', '2', '3', '4'].map((id) => job(id, 60));
    expect(durationFlags([...usual, job('5', 400)]).map((a) => a.kind)).toEqual([
      'took_much_longer',
    ]);
    expect(durationFlags([...usual, job('5', 5)]).map((a) => a.kind)).toEqual(['much_quicker']);
    expect(durationFlags([usual[0]!, job('5', 400)])).toEqual([]);
  });
});
