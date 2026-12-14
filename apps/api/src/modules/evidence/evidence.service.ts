import { createHash, randomUUID } from 'node:crypto';
import { prisma, withTenant, type Prisma, type TenantTx } from '@workproof/db';
import {
  EVIDENCE_UPLOAD_POLICY,
  checkUpload,
  type EvidenceLibraryQuery,
  type EvidenceUploadUrlInput,
  type UpdateEvidenceInput,
} from '@workproof/shared';
import { scanner, type ScanResult } from '../../adapters/scanner/clamav';
import { storage } from '../../adapters/storage/s3';
import { dayStart, nextDay } from '../../common/dates';
import { assertCanStore } from '../../common/plan-limits';
import { AppError } from '../../common/errors/app-error';
import { decodeCursor, toCursorPage } from '../../common/http/pagination';
import { recordActivity } from '../../common/events/activity';
import type { AuthContext } from '../../types/express';
import { jobScope } from '../jobs/jobs.policy';
import { loadJob, type Ctx } from '../jobs/jobs.service';
import * as jobsRepo from '../jobs/jobs.repository';
import { assertCanUpload, bytesMatchType } from './evidence.policy';
import { queueThumbnail } from './thumbnails';

const UPLOAD_TTL = 15 * 60;
const VIEW_TTL = 5 * 60;

type EvidenceRow = Prisma.EvidenceFileGetPayload<object>;

function audit(
  tx: TenantTx,
  { auth, requestId }: Ctx,
  jobId: string,
  e: {
    action: string;
    before?: object;
    after?: object;
    metadata?: object;
    reason?: string | null;
  },
) {
  // Evidence events sit on the job's timeline, where people look for them.
  return recordActivity(tx, {
    tenantId: auth.tenantId,
    actorId: auth.userId,
    entityType: 'job',
    entityId: jobId,
    requestId,
    ...(e as Omit<
      Parameters<typeof recordActivity>[1],
      'tenantId' | 'actorId' | 'entityType' | 'entityId'
    >),
  });
}

async function toDto(e: EvidenceRow, names: Map<string, string>) {
  return {
    id: e.id,
    fileName: e.fileName,
    mediaType: e.mediaType,
    sizeBytes: e.sizeBytes,
    evidenceType: e.evidenceType,
    visibility: e.visibility,
    caption: e.caption,
    checklistItemId: e.checklistItemId,
    uploadedBy: { id: e.uploadedBy, name: names.get(e.uploadedBy) ?? null },
    /** Trusted: recorded by the server when it received and checked the file. */
    receivedAt: e.receivedAt?.toISOString() ?? null,
    sha256Hash: e.sha256Hash,
    /** Untrusted: reported by the device (spec §8, AC-06). Never shown as proof. */
    deviceReported: {
      capturedAt: e.clientCapturedAt?.toISOString() ?? null,
      source: e.captureSource,
      /** Device-reported; may be inaccurate or spoofed (spec §8). Removed after retention. */
      location:
        e.latitude !== null && e.longitude !== null
          ? {
              latitude: Number(e.latitude),
              longitude: Number(e.longitude),
              accuracyM: e.locationAccuracyM,
            }
          : null,
    },
    deletionRequest: e.deletionRequestedAt
      ? {
          at: e.deletionRequestedAt.toISOString(),
          by: e.deletionRequestedBy
            ? { id: e.deletionRequestedBy, name: names.get(e.deletionRequestedBy) ?? null }
            : null,
          reason: e.deletionReason,
        }
      : null,
    /** NOT_SCANNED when no virus scanner is set up (spec §19). */
    scanStatus: e.scanStatus,
    /** A small preview image, when one has been made. */
    thumbnailUrl:
      e.status === 'AVAILABLE' && e.thumbnailKey
        ? await storage.downloadUrl(e.thumbnailKey, {
            contentType: 'image/webp',
            fileName: 'preview.webp',
            ttlSeconds: VIEW_TTL,
          })
        : null,
    /** A short-lived link to view the file (spec §6.7 signed URLs). */
    url:
      e.status === 'AVAILABLE'
        ? await storage.downloadUrl(e.objectKey, {
            contentType: e.mediaType,
            fileName: e.fileName,
            ttlSeconds: VIEW_TTL,
          })
        : null,
  };
}

async function namesFor(rows: EvidenceRow[]) {
  return jobsRepo.userNames(
    rows.flatMap((r) => [r.uploadedBy, ...(r.deletionRequestedBy ? [r.deletionRequestedBy] : [])]),
  );
}

async function loadEvidence(tx: TenantTx, jobId: string, evidenceId: string) {
  const e = await tx.evidenceFile.findFirst({ where: { id: evidenceId, jobId, deletedAt: null } });
  if (!e) throw AppError.notFound('Evidence');
  return e;
}

/** A safe display name: no path, no control characters. */
const cleanName = (name: string) =>
  name
    .split(/[\\/]/)
    .pop()!
    .replace(/[^\p{L}\p{N}._ -]/gu, '_')
    .slice(0, 150) || 'file';

// ---------------------------------------------------------------------------
// Upload: step 1 (signed URL) and step 2 (confirm)
// ---------------------------------------------------------------------------

export async function uploadUrl(ctx: Ctx, jobId: string, input: EvidenceUploadUrlInput) {
  const { auth } = ctx;
  const problem = checkUpload(
    { fileName: input.fileName, mimeType: input.mediaType, sizeBytes: input.sizeBytes },
    EVIDENCE_UPLOAD_POLICY,
  );
  if (problem) {
    throw new AppError('VALIDATION_ERROR', 'This file cannot be uploaded.', [
      { field: 'file', issue: problem },
    ]);
  }
  await assertCanStore(auth.tenantId, input.sizeBytes);
  const mediaType = input.mediaType.toLowerCase().split(';')[0]!.trim();
  const maxBytes =
    EVIDENCE_UPLOAD_POLICY.maxBytesByType?.[mediaType] ?? EVIDENCE_UPLOAD_POLICY.maxBytes;

  const row = await withTenant(auth.tenantId, async (tx) => {
    const job = await loadJob(tx, auth, jobId);
    assertCanUpload(auth, job);
    // Location only where the job type asks for it (spec §8, §19 privacy: no tracking by default).
    const capture = job.jobType?.locationCapture ?? 'OFF';
    if (capture === 'REQUIRED' && !input.location) {
      throw new AppError(
        'VALIDATION_ERROR',
        'This kind of job records where photos are taken. Allow location and try again.',
        [{ field: 'location', issue: 'location_required' }],
      );
    }
    const location = capture === 'OFF' ? null : (input.location ?? null);
    if (
      input.checklistItemId &&
      !job.checklist?.items.some((i) => i.id === input.checklistItemId)
    ) {
      throw new AppError('VALIDATION_ERROR', 'That checklist item is not on this job.', [
        { field: 'checklistItemId', issue: 'not_on_job' },
      ]);
    }
    return tx.evidenceFile.create({
      data: {
        tenantId: auth.tenantId,
        jobId,
        uploadedBy: auth.userId,
        // Server-made key: nothing from the user ends up in the storage path.
        objectKey: `tenants/${auth.tenantId}/jobs/${jobId}/${randomUUID()}`,
        fileName: cleanName(input.fileName),
        mediaType,
        sizeBytes: input.sizeBytes,
        evidenceType: input.evidenceType,
        visibility: input.visibility,
        caption: input.caption ?? null,
        checklistItemId: input.checklistItemId ?? null,
        clientCapturedAt: input.clientCapturedAt ? new Date(input.clientCapturedAt) : null,
        captureSource: input.captureSource,
        latitude: location?.latitude ?? null,
        longitude: location?.longitude ?? null,
        locationAccuracyM:
          location?.accuracyM === null || location?.accuracyM === undefined
            ? null
            : Math.round(location.accuracyM),
      },
    });
  });
  const upload = await storage.uploadUrl(row.objectKey, {
    contentType: mediaType,
    maxBytes,
    ttlSeconds: UPLOAD_TTL,
  });
  return { evidenceId: row.id, upload };
}

/**
 * Step 2 (spec §6.7, AC-06): the server reads the stored file itself, checks its
 * real type and size, computes its SHA-256 and records when it received it.
 * Only then does the evidence count. Repeating the call returns the same record.
 */
export async function complete(ctx: Ctx, jobId: string, evidenceId: string) {
  const { auth } = ctx;
  const e = await withTenant(auth.tenantId, async (tx) => {
    const job = await loadJob(tx, auth, jobId);
    const ev = await loadEvidence(tx, jobId, evidenceId);
    if (ev.uploadedBy !== auth.userId && !auth.permissions.has('job.update')) {
      throw AppError.notFound('Evidence');
    }
    if (ev.status === 'PENDING') assertCanUpload(auth, job);
    return ev;
  });
  if (e.status === 'AVAILABLE') return toDto(e, await namesFor([e]));
  if (e.status === 'REJECTED') {
    throw new AppError('VALIDATION_ERROR', 'This file was refused. Please upload it again.');
  }

  const stream = await storage.read(e.objectKey);
  if (!stream) {
    throw new AppError(
      'CONFLICT',
      'The file has not arrived yet. Finish the upload, then try again.',
    );
  }
  const hash = createHash('sha256');
  const maxBytes =
    EVIDENCE_UPLOAD_POLICY.maxBytesByType?.[e.mediaType] ?? EVIDENCE_UPLOAD_POLICY.maxBytes;
  let size = 0;
  let head = Buffer.alloc(0);
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    if (head.length < 16) head = Buffer.concat([head, buf.subarray(0, 16 - head.length)]);
    size += buf.length;
    if (size > maxBytes) break;
    hash.update(buf);
  }
  let problem: string | null =
    size === 0
      ? 'empty'
      : size > maxBytes
        ? 'too_large'
        : !bytesMatchType(e.mediaType, head)
          ? 'content_mismatch'
          : null;

  // Virus scan (spec §19) when a scanner is set up; an infected file is refused.
  let scan: ScanResult = { status: 'NOT_SCANNED' };
  if (!problem && scanner.enabled) {
    const again = await storage.read(e.objectKey);
    scan = again ? await scanner.scan(again) : { status: 'FAILED' };
    if (scan.status === 'INFECTED') problem = 'infected';
  }
  const scanData = scanner.enabled
    ? { scanStatus: scan.status, scannedAt: new Date() }
    : { scanStatus: 'NOT_SCANNED' as const };

  const updated = await withTenant(auth.tenantId, async (tx) => {
    if (problem) {
      const r = await tx.evidenceFile.update({
        where: { id: e.id },
        data: { status: 'REJECTED', ...scanData },
      });
      await audit(tx, ctx, jobId, {
        action: 'evidence.rejected',
        metadata: {
          evidenceId: e.id,
          problem,
          ...(scan.status === 'INFECTED' ? { signature: scan.signature } : {}),
        },
      });
      return r;
    }
    const sha256Hash = hash.digest('hex');
    const r = await tx.evidenceFile.update({
      where: { id: e.id },
      data: {
        status: 'AVAILABLE',
        sha256Hash,
        sizeBytes: size,
        receivedAt: new Date(),
        ...scanData,
      },
    });
    await audit(tx, ctx, jobId, {
      action: 'evidence.uploaded',
      metadata: {
        evidenceId: e.id,
        sha256Hash,
        mediaType: e.mediaType,
        sizeBytes: size,
        evidenceType: e.evidenceType,
        visibility: e.visibility,
        captureSource: e.captureSource,
        scanStatus: scanData.scanStatus,
      },
    });
    return r;
  });
  if (problem) {
    throw new AppError(
      'VALIDATION_ERROR',
      problem === 'infected'
        ? 'This file was refused: the virus scan found a threat in it.'
        : 'This file was refused: it is not the type it says it is, or it is empty or too large.',
      [{ field: 'file', issue: problem }],
    );
  }
  queueThumbnail(auth.tenantId, updated.id);
  return toDto(updated, await namesFor([updated]));
}

// ---------------------------------------------------------------------------
// Read, visibility, deletion
// ---------------------------------------------------------------------------

export async function list(auth: AuthContext, jobId: string) {
  const rows = await withTenant(auth.tenantId, async (tx) => {
    await loadJob(tx, auth, jobId);
    return tx.evidenceFile.findMany({
      where: { jobId, status: 'AVAILABLE', deletedAt: null },
      orderBy: { receivedAt: 'asc' },
    });
  });
  const names = await namesFor(rows);
  return Promise.all(rows.map((r) => toDto(r, names)));
}

export async function update(
  ctx: Ctx,
  jobId: string,
  evidenceId: string,
  input: UpdateEvidenceInput,
) {
  const { auth } = ctx;
  const row = await withTenant(auth.tenantId, async (tx) => {
    await loadJob(tx, auth, jobId);
    const e = await loadEvidence(tx, jobId, evidenceId);
    if (e.status !== 'AVAILABLE') throw AppError.notFound('Evidence');
    // Who sees a file is a manager's decision (spec §20: evidence visibility is audited).
    if (input.visibility !== undefined && !auth.permissions.has('job.update')) {
      throw AppError.forbidden();
    }
    if (
      input.caption !== undefined &&
      e.uploadedBy !== auth.userId &&
      !auth.permissions.has('job.update')
    ) {
      throw AppError.forbidden();
    }
    const r = await tx.evidenceFile.update({ where: { id: e.id }, data: input });
    if (input.visibility !== undefined && input.visibility !== e.visibility) {
      await audit(tx, ctx, jobId, {
        action: 'evidence.visibility_changed',
        before: { visibility: e.visibility },
        after: { visibility: input.visibility },
        metadata: { evidenceId: e.id },
      });
    }
    if (input.caption !== undefined && input.caption !== e.caption) {
      await audit(tx, ctx, jobId, {
        action: 'evidence.caption_changed',
        metadata: { evidenceId: e.id },
      });
    }
    return r;
  });
  return toDto(row, await namesFor([row]));
}

/** Anyone allowed (evidence.delete_request) may ask; the file stays until a manager decides. */
export async function requestDeletion(ctx: Ctx, jobId: string, evidenceId: string, reason: string) {
  const { auth } = ctx;
  const row = await withTenant(auth.tenantId, async (tx) => {
    await loadJob(tx, auth, jobId);
    const e = await loadEvidence(tx, jobId, evidenceId);
    if (e.deletionRequestedAt) {
      throw new AppError('CONFLICT', 'Deletion of this file has already been requested.');
    }
    const r = await tx.evidenceFile.update({
      where: { id: e.id },
      data: {
        deletionRequestedAt: new Date(),
        deletionRequestedBy: auth.userId,
        deletionReason: reason,
      },
    });
    await audit(tx, ctx, jobId, {
      action: 'evidence.deletion_requested',
      reason,
      metadata: { evidenceId: e.id, sha256Hash: e.sha256Hash },
    });
    return r;
  });
  return toDto(row, await namesFor([row]));
}

/**
 * A manager (job.close) approves or declines a deletion request. Approved files
 * are hidden everywhere (soft delete); the record, its hash and the audit trail
 * stay, and the stored file is kept until the retention policy (an open decision,
 * spec §25) says it can go.
 */
export async function decideDeletion(
  ctx: Ctx,
  jobId: string,
  evidenceId: string,
  input: { approve: boolean; reason?: string },
) {
  const { auth } = ctx;
  await withTenant(auth.tenantId, async (tx) => {
    await loadJob(tx, auth, jobId);
    const e = await loadEvidence(tx, jobId, evidenceId);
    if (!e.deletionRequestedAt) {
      throw new AppError('CONFLICT', 'Nobody has asked for this file to be deleted.');
    }
    if (input.approve) {
      await tx.evidenceFile.update({
        where: { id: e.id },
        data: { deletedAt: new Date(), deletedBy: auth.userId },
      });
    } else {
      await tx.evidenceFile.update({
        where: { id: e.id },
        data: { deletionRequestedAt: null, deletionRequestedBy: null, deletionReason: null },
      });
    }
    await audit(tx, ctx, jobId, {
      action: input.approve ? 'evidence.deleted' : 'evidence.deletion_declined',
      reason: input.reason ?? e.deletionReason,
      metadata: { evidenceId: e.id, sha256Hash: e.sha256Hash, requestedBy: e.deletionRequestedBy },
    });
  });
  return list(auth, jobId);
}

// ---------------------------------------------------------------------------
// Evidence library: every job's evidence the person may see, newest first
// ---------------------------------------------------------------------------

export async function library(auth: AuthContext, q: EvidenceLibraryQuery) {
  // Looked up outside the transaction: the global client must not run inside one.
  const { timezone } = await prisma.tenant.findUniqueOrThrow({
    where: { id: auth.tenantId },
    select: { timezone: true },
  });
  const page = await withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.evidenceFile.findMany({
      where: {
        status: 'AVAILABLE',
        deletedAt: null,
        job: { AND: [jobScope(auth), ...(q.customerId ? [{ customerId: q.customerId }] : [])] },
        ...(q.jobId ? { jobId: q.jobId } : {}),
        ...(q.evidenceType ? { evidenceType: q.evidenceType } : {}),
        ...(q.visibility ? { visibility: q.visibility } : {}),
        ...(q.from || q.to
          ? {
              receivedAt: {
                ...(q.from ? { gte: dayStart(q.from, timezone) } : {}),
                ...(q.to ? { lt: dayStart(nextDay(q.to), timezone) } : {}),
              },
            }
          : {}),
      },
      include: {
        job: {
          select: {
            id: true,
            jobNumber: true,
            title: true,
            customer: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }],
      take: q.limit + 1,
      ...(q.cursor ? { cursor: { id: decodeCursor(q.cursor)! }, skip: 1 } : {}),
    });
    return toCursorPage(rows, q.limit);
  });
  const names = await namesFor(page.items);
  return {
    nextCursor: page.nextCursor,
    items: await Promise.all(
      page.items.map(async (r) => ({
        ...(await toDto(r, names)),
        job: {
          id: r.job.id,
          number: `J-${r.job.jobNumber}`,
          title: r.job.title,
          customer: r.job.customer,
        },
      })),
    ),
  };
}
