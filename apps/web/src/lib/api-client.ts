/**
 * Browser-side API client. Calls go to this site's /api/v1, which Next.js
 * forwards to the API (next.config.ts rewrites), so the session cookie stays
 * first-party and the CSRF origin check passes.
 */

export interface ApiErrorDetail {
  field?: string;
  issue: string;
  /** Extra facts, e.g. the job a new schedule clashes with. */
  meta?: Record<string, unknown>;
}

/** The spec §13 error shape, as a throwable error. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: ApiErrorDetail[] = [],
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Field -> issue code, for showing errors next to form fields. */
  fieldErrors(): Record<string, string> {
    return Object.fromEntries(
      this.details
        .filter((d) => d.field)
        .flatMap((d) => {
          const top = d.field!.split('.')[0]!;
          // Nested fields (customFields.meter_reading) are also kept under their full path.
          return top === d.field
            ? [[top, d.issue]]
            : [
                [top, d.issue],
                [d.field!, d.issue],
              ];
        }),
    );
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface RequestOptions {
  /** Sent as Idempotency-Key: a replay of the same request acts only once (offline queue). */
  idempotencyKey?: string;
}

async function request<T>(
  method: Method,
  path: string,
  body?: unknown,
  options: RequestOptions = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server. Check your connection.');
  }

  const json = (await res.json().catch(() => null)) as {
    data?: T;
    error?: { code: string; message: string; details?: ApiErrorDetail[]; requestId?: string };
  } | null;

  if (!res.ok || !json || json.error) {
    const e = json?.error;
    throw new ApiError(
      res.status,
      e?.code ?? 'INTERNAL_ERROR',
      e?.message ?? 'Something went wrong. Please try again.',
      e?.details ?? [],
      e?.requestId,
    );
  }
  return json.data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  /** Any method, with options such as an idempotency key. */
  send: <T>(method: Method, path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(method, path, body, options),
};
