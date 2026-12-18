import { describe, expect, it } from 'vitest';
import { s3Storage } from './s3';

/** Signed links for S3-compatible buckets (AWS S3, Cloudflare R2, MinIO). No network needed. */
describe('S3 signed links', () => {
  const bucket = s3Storage({
    region: 'auto',
    endpoint: 'https://account.r2.cloudflarestorage.com',
    bucket: 'evidence',
    accessKey: 'test-access-key',
    secretKey: 'test-secret-key',
  });

  it('upload links carry no checksum, so the real file is accepted', async () => {
    const up = await bucket.uploadUrl('tenants/t1/evidence/e1.jpg', {
      contentType: 'image/jpeg',
      ttlSeconds: 600,
      maxBytes: 10_000_000,
    });
    const url = new URL(up.url);
    expect(url.origin + url.pathname).toBe(
      'https://account.r2.cloudflarestorage.com/evidence/tenants/t1/evidence/e1.jpg',
    );
    const params = [...url.searchParams.keys()].map((k) => k.toLowerCase());
    expect(params.filter((k) => k.includes('checksum'))).toEqual([]);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(up).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'image/jpeg' } });
  });

  it('download links are signed and short-lived', async () => {
    const url = new URL(
      await bucket.downloadUrl('tenants/t1/evidence/e1.jpg', {
        contentType: 'image/jpeg',
        ttlSeconds: 300,
        fileName: 'photo.jpg',
      }),
    );
    expect(url.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
  });
});
