import { describe, expect, it } from 'vitest';
import {
  buildErrorEvent,
  createErrorReporter,
  maskForReport,
  parseDsn,
  parseStack,
} from '../error-reporting';

describe('error reporting (spec §11, §20)', () => {
  it('reads a DSN into the envelope address', () => {
    expect(parseDsn('https://abc123@o42.ingest.sentry.io/456')).toEqual({
      publicKey: 'abc123',
      projectId: '456',
      url: 'https://o42.ingest.sentry.io/api/456/envelope/?sentry_key=abc123&sentry_version=7',
    });
    // Self-hosted with a path prefix.
    expect(parseDsn('https://k@errors.example.com/glitch/7')?.url).toBe(
      'https://errors.example.com/glitch/api/7/envelope/?sentry_key=k&sentry_version=7',
    );
    expect(parseDsn('not a dsn')).toBeNull();
    expect(parseDsn('https://o42.ingest.sentry.io/456')).toBeNull();
    expect(parseDsn('https://k@host/not-a-number')).toBeNull();
  });

  it('masks e-mail addresses, phone numbers and tokens but keeps record ids', () => {
    const id = '123e4567-e89b-12d3-a456-426614174000';
    const text = maskForReport(
      `user ana@example.com phone +94 77 123 4567 key ${'x'.repeat(40)} job ${id}`,
    );
    expect(text).toBe(`user [email] phone [number] key [token] job ${id}`);
    expect(maskForReport('ab '.repeat(5000))).toHaveLength(1000);
  });

  it('turns V8 and Firefox stacks into frames, oldest first', () => {
    const frames = parseStack(
      [
        'Error: boom',
        '    at inner (/app/dist/server.js:10:5)',
        '    at /app/node_modules/express/lib/router.js:20:7',
        'outer@https://site/_next/static/chunk.js:3:9',
      ].join('\n'),
    );
    expect(frames).toEqual([
      {
        filename: 'https://site/_next/static/chunk.js',
        function: 'outer',
        lineno: 3,
        colno: 9,
        in_app: true,
      },
      { filename: '/app/node_modules/express/lib/router.js', lineno: 20, colno: 7, in_app: false },
      { filename: '/app/dist/server.js', function: 'inner', lineno: 10, colno: 5, in_app: true },
    ]);
  });

  it('builds an event with masked message, path only and tags', () => {
    const event = buildErrorEvent(
      new TypeError('bad value for bob@example.com'),
      {
        tags: { requestId: 'req-1', tenantId: undefined },
        request: { method: 'GET', url: '/api/v1/jobs?search=secret' },
      },
      { environment: 'staging', release: 'abc' },
    );
    expect(event.exception.values[0]).toMatchObject({
      type: 'TypeError',
      value: 'bad value for [email]',
    });
    expect(event.request).toEqual({ method: 'GET', url: '/api/v1/jobs' });
    expect(event.tags).toEqual({ requestId: 'req-1' });
    expect(event).toMatchObject({ environment: 'staging', release: 'abc', level: 'error' });
    expect(event.event_id).toMatch(/^[0-9a-f]{32}$/);
  });

  it('sends an envelope, drops reports over the per-minute limit and never throws', async () => {
    const sent: { url: string; body: string }[] = [];
    const reporter = createErrorReporter({
      dsn: 'https://k@host.example/1',
      maxPerMinute: 2,
      send: async (url, init) => {
        sent.push({ url, body: init.body });
      },
    })!;
    expect(await reporter.capture(new Error('one'))).toBe(true);
    expect(await reporter.capture('two')).toBe(true);
    expect(await reporter.capture(new Error('three'))).toBe(false);
    expect(sent).toHaveLength(2);
    const [header, item, payload] = sent[0]!.body.split('\n');
    expect(JSON.parse(header!)).toHaveProperty('event_id');
    expect(JSON.parse(item!)).toEqual({ type: 'event' });
    expect(JSON.parse(payload!).exception.values[0].value).toBe('one');

    const failing = createErrorReporter({
      dsn: 'https://k@host.example/1',
      send: async () => {
        throw new Error('network down');
      },
    })!;
    expect(await failing.capture(new Error('x'))).toBe(false);
    expect(createErrorReporter({ dsn: '' })).toBeNull();
  });
});
