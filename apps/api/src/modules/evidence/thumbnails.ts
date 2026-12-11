import { withTenant } from '@workproof/db';
import sharp from 'sharp';
import { storage } from '../../adapters/storage/s3';
import { logger } from '../../common/logger';

/**
 * Thumbnails and safe previews (spec §6.7: "generate thumbnails and safe previews
 * asynchronously"). A small WebP is made from each image after it is accepted;
 * the original file is never touched. Made in the background right after upload,
 * and retried by the regular sweep for any that were missed.
 */
export const THUMBNAIL_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const SIZE = 480;
/** Refuse decompression bombs: no more pixels than a 40-megapixel photo. */
const MAX_PIXELS = 40_000_000;

export const thumbnailKeyFor = (objectKey: string) => `${objectKey}-thumb`;

/** Makes the thumbnail if the file needs one. Safe to call more than once. */
export async function makeThumbnail(tenantId: string, evidenceId: string) {
  const e = await withTenant(tenantId, (tx) =>
    tx.evidenceFile.findUnique({ where: { id: evidenceId } }),
  );
  if (
    !e ||
    e.status !== 'AVAILABLE' ||
    e.deletedAt ||
    e.thumbnailKey ||
    e.scanStatus === 'INFECTED' ||
    !THUMBNAIL_TYPES.has(e.mediaType)
  ) {
    return false;
  }
  const stream = await storage.read(e.objectKey);
  if (!stream) return false;
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c as Uint8Array));

  const out = await sharp(Buffer.concat(chunks), { limitInputPixels: MAX_PIXELS, animated: false })
    .rotate() // follow the camera's orientation tag
    .resize(SIZE, SIZE, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 75 })
    .toBuffer();

  const key = thumbnailKeyFor(e.objectKey);
  try {
    await storage.write(key, out, 'image/webp');
  } catch (err) {
    // Already written by an earlier attempt that stopped before saving the key.
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
  await withTenant(tenantId, (tx) =>
    tx.evidenceFile.updateMany({
      where: { id: e.id, thumbnailKey: null },
      data: { thumbnailKey: key },
    }),
  );
  return true;
}

/** Starts thumbnail work without holding up the upload response. */
export function queueThumbnail(tenantId: string, evidenceId: string) {
  setImmediate(() => {
    makeThumbnail(tenantId, evidenceId).catch((err: Error) =>
      logger.warn({ err: err.message, evidenceId }, 'thumbnail failed; the sweep will retry'),
    );
  });
}

/** Sweep: images accepted over a minute ago that still have no thumbnail. */
export async function retryThumbnails(tenantId: string, now = new Date()) {
  const missing = await withTenant(tenantId, (tx) =>
    tx.evidenceFile.findMany({
      where: {
        status: 'AVAILABLE',
        deletedAt: null,
        thumbnailKey: null,
        scanStatus: { not: 'INFECTED' },
        mediaType: { in: [...THUMBNAIL_TYPES] },
        receivedAt: { lt: new Date(now.getTime() - 60_000) },
      },
      select: { id: true },
      take: 50,
    }),
  );
  for (const { id } of missing) {
    await makeThumbnail(tenantId, id).catch((err: Error) =>
      logger.warn({ err: err.message, evidenceId: id }, 'thumbnail retry failed'),
    );
  }
}
