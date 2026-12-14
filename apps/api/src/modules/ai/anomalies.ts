import { prisma, withTenant } from '@workproof/db';
import { formatJobNumber } from '@workproof/shared';
import { dayStart, nextDay } from '../../common/dates';
import { AppError } from '../../common/errors/app-error';
import type { AuthContext } from '../../types/express';
import { jobScope } from '../jobs/jobs.policy';
import { logAiRequest, requireFeature } from './ai.settings';
import { km } from './dispatch';

/**
 * Anomaly alerts (spec §16: "Human investigates; no automatic accusation").
 * Simple, explainable rules that run inside WorkProof; nothing is sent out.
 * Each item points at a record and gives the numbers behind it. The wording is
 * neutral ("worth a look"): a slow job, a far-away photo or a late upload often
 * has an ordinary reason (traffic, a weak signal, a device clock).
 */

const VERSION = 'anomaly-rules-v1';
const MIN_SAMPLES = 5;
const LIMIT = 50;

export type AnomalyKind =
  | 'took_much_longer'
  | 'much_quicker'
  | 'photo_far_from_site'
  | 'photo_uploaded_late'
  | 'repeated_rework';

export interface Anomaly {
  kind: AnomalyKind;
  ref: string;
  href: string;
  title: string;
  facts: Record<string, number | string>;
}

export function median(values: number[]) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Durations far from the usual for the job type. */
export function durationFlags(
  jobs: {
    id: string;
    ref: string;
    title: string;
    typeId: string;
    minutes: number;
    inRange: boolean;
  }[],
): Anomaly[] {
  const byType = new Map<string, number[]>();
  for (const j of jobs) byType.set(j.typeId, [...(byType.get(j.typeId) ?? []), j.minutes]);
  const out: Anomaly[] = [];
  for (const j of jobs) {
    if (!j.inRange) continue;
    const samples = byType.get(j.typeId)!;
    const usual = median(samples);
    if (usual === null || samples.length < MIN_SAMPLES || usual <= 0) continue;
    const facts = {
      minutes: Math.round(j.minutes),
      usualMinutes: Math.round(usual),
      samples: samples.length,
    };
    if (j.minutes > usual * 3 && j.minutes - usual >= 60) {
      out.push({
        kind: 'took_much_longer',
        ref: j.ref,
        href: `/app/jobs/${j.id}`,
        title: j.title,
        facts,
      });
    } else if (j.minutes < usual * 0.2) {
      out.push({
        kind: 'much_quicker',
        ref: j.ref,
        href: `/app/jobs/${j.id}`,
        title: j.title,
        facts,
      });
    }
  }
  return out;
}

export async function anomalies(auth: AuthContext, range: { from: string; to: string }) {
  if (!auth.permissions.has('report.read')) throw AppError.forbidden();
  await requireFeature(auth, 'anomalies');
  const t = await prisma.tenant.findUniqueOrThrow({
    where: { id: auth.tenantId },
    select: { timezone: true },
  });
  const from = dayStart(range.from, t.timezone);
  const to = dayStart(nextDay(range.to), t.timezone);
  const baselineFrom = new Date(to.getTime() - 180 * 86_400_000);
  const scope = jobScope(auth);

  const data = await withTenant(auth.tenantId, async (tx) => {
    const [done, photos, rejections] = await Promise.all([
      tx.job.findMany({
        where: {
          AND: [
            scope,
            {
              jobTypeId: { not: null },
              startedAt: { not: null },
              completedAt: { gte: baselineFrom < from ? baselineFrom : from, lt: to },
            },
          ],
        },
        select: {
          id: true,
          jobNumber: true,
          title: true,
          jobTypeId: true,
          startedAt: true,
          completedAt: true,
        },
        take: 5000,
      }),
      tx.evidenceFile.findMany({
        where: {
          status: 'AVAILABLE',
          deletedAt: null,
          receivedAt: { gte: from, lt: to },
          job: scope,
        },
        select: {
          id: true,
          latitude: true,
          longitude: true,
          clientCapturedAt: true,
          receivedAt: true,
          job: {
            select: {
              id: true,
              jobNumber: true,
              title: true,
              site: { select: { latitude: true, longitude: true } },
            },
          },
        },
        take: 5000,
      }),
      tx.approval.groupBy({
        by: ['jobId'],
        where: { status: 'REJECTED', decidedAt: { gte: from, lt: to }, job: scope },
        _count: { _all: true },
        having: { jobId: { _count: { gte: 2 } } },
      }),
    ]);
    const reworkJobs = rejections.length
      ? await tx.job.findMany({
          where: { id: { in: rejections.map((r) => r.jobId) } },
          select: { id: true, jobNumber: true, title: true },
        })
      : [];
    return { done, photos, rejections, reworkJobs };
  });

  const items: Anomaly[] = durationFlags(
    data.done.map((j) => ({
      id: j.id,
      ref: formatJobNumber(j.jobNumber),
      title: j.title,
      typeId: j.jobTypeId!,
      minutes: (j.completedAt!.getTime() - j.startedAt!.getTime()) / 60_000,
      inRange: j.completedAt! >= from,
    })),
  ).slice(0, LIMIT);

  // One item per job for each photo rule, with the largest gap.
  const far = new Map<string, Anomaly>();
  const late = new Map<string, Anomaly>();
  for (const p of data.photos) {
    const ref = formatJobNumber(p.job.jobNumber);
    const site = p.job.site;
    if (
      p.latitude != null &&
      p.longitude != null &&
      site?.latitude != null &&
      site?.longitude != null
    ) {
      const d = km(
        { lat: Number(p.latitude), lng: Number(p.longitude) },
        { lat: Number(site.latitude), lng: Number(site.longitude) },
      );
      if (d > 1 && d > Number(far.get(p.job.id)?.facts.km ?? 0)) {
        far.set(p.job.id, {
          kind: 'photo_far_from_site',
          ref,
          href: `/app/jobs/${p.job.id}`,
          title: p.job.title,
          facts: { km: d },
        });
      }
    }
    if (p.clientCapturedAt && p.receivedAt) {
      const hours =
        Math.round(((p.receivedAt.getTime() - p.clientCapturedAt.getTime()) / 3_600_000) * 10) / 10;
      if (hours > 24 && hours > Number(late.get(p.job.id)?.facts.hours ?? 0)) {
        late.set(p.job.id, {
          kind: 'photo_uploaded_late',
          ref,
          href: `/app/jobs/${p.job.id}`,
          title: p.job.title,
          facts: { hours },
        });
      }
    }
  }
  items.push(...[...far.values()].slice(0, LIMIT), ...[...late.values()].slice(0, LIMIT));
  for (const r of data.rejections) {
    const j = data.reworkJobs.find((x) => x.id === r.jobId);
    if (j) {
      items.push({
        kind: 'repeated_rework',
        ref: formatJobNumber(j.jobNumber),
        href: `/app/jobs/${j.id}`,
        title: j.title,
        facts: { rejections: r._count._all },
      });
    }
  }

  await logAiRequest(auth, {
    feature: 'anomalies',
    promptVersion: VERSION,
    provider: 'workproof',
    model: 'rules',
    outcome: 'ok',
  });
  return {
    period: range,
    items,
    basis: 'rules' as const,
    notice:
      'Worth a look, not a finding. Each item usually has an ordinary reason; check with the people involved before drawing conclusions.',
    promptVersion: VERSION,
  };
}
