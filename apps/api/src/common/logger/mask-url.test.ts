import { describe, expect, it } from 'vitest';
import { maskUrlTokens } from './index';

describe('secret links never reach the logs', () => {
  it('masks token path segments and token query values, keeps ids', () => {
    const id = '0b6f1c2e-6f7a-4d9e-9c1a-2b3c4d5e6f70';
    const token = 'Zt3kQ9w_-'.repeat(6);
    expect(maskUrlTokens(`/api/v1/approvals/link/${token}`)).toBe('/api/v1/approvals/link/[token]');
    expect(maskUrlTokens(`/api/v1/calendar-feeds/${token}.ics`)).toBe(
      '/api/v1/calendar-feeds/[token].ics',
    );
    expect(maskUrlTokens(`/api/v1/jobs/${id}`)).toBe(`/api/v1/jobs/${id}`);
    expect(maskUrlTokens('/api/v1/auth/verify?token=abc&x=1')).toBe(
      '/api/v1/auth/verify?token=[redacted]&x=1',
    );
    expect(maskUrlTokens(undefined)).toBeUndefined();
  });
});
