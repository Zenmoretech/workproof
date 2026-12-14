import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { pct, pilotMetrics, sum } from '../../scripts/pilot-metrics';
import { prisma } from '../client';
import { withTenant } from '../with-tenant';

describe('pilot metric helpers', () => {
  it('formats ratios and adds them up', () => {
    expect(pct({ hit: 0, of: 0 }).trim()).toBe('n/a');
    expect(pct({ hit: 2, of: 3 }).trim()).toBe('67%');
    expect(
      sum([
        { hit: 1, of: 2 },
        { hit: 3, of: 4 },
      ]),
    ).toEqual({ hit: 4, of: 6 });
  });
});

/** Needs a migrated Postgres (DB_TESTS=1), like rls.test.ts. */
describe.skipIf(process.env.DB_TESTS !== '1')('pilot metrics', () => {
  const suffix = randomUUID().slice(0, 8);
  const slug = `pilot-test-${suffix}`;
  const DAY = 86_400_000;
  const now = new Date();
  const signedUp = new Date(now.getTime() - 20 * DAY);
  // The company is left behind under its unique slug: the app role may not delete
  // evidence (by design), so its job and company cannot be removed either.
  let tenantId: string;
  let userId: string;

  const mine = async () => {
    const rows = await pilotMetrics(prisma, {
      from: new Date(now.getTime() - 14 * DAY),
      to: now,
      now,
    });
    return rows.find((r) => r.slug === slug)!;
  };

  it('counts only what the company did, inside its own row-level security', async () => {
    tenantId = (
      await prisma.tenant.create({
        data: {
          name: `Pilot ${suffix}`,
          slug,
          countryCode: 'LK',
          baseCurrency: 'LKR',
          createdAt: signedUp,
        },
      })
    ).id;
    userId = (
      await prisma.user.create({
        data: { email: `pilot-${suffix}@example.com`, name: 'Pilot worker' },
      })
    ).id;

    // 20 days old, no job yet: not activated, nothing to measure.
    let m = await mine();
    expect(m.activated).toBe(false);
    expect(m.documentedCompletions).toEqual({ hit: 0, of: 0 });
    expect(m.activeWeeks.of).toBe(2);

    // A job created and assigned on day 2 activates the company.
    const day2 = new Date(signedUp.getTime() + 2 * DAY);
    const done = new Date(now.getTime() - 3 * DAY);
    const jobId = await withTenant(tenantId, async (tx) => {
      const customer = await tx.customer.create({ data: { tenantId, name: 'Pilot customer' } });
      const job = await tx.job.create({
        data: {
          tenantId,
          jobNumber: 1001,
          customerId: customer.id,
          title: 'Office clean',
          createdAt: day2,
          status: 'COMPLETED',
          completedAt: done,
        },
      });
      await tx.jobAssignment.create({
        data: { tenantId, jobId: job.id, userId, assignedAt: day2 },
      });
      return job.id;
    });
    m = await mine();
    expect(m.activated).toBe(true);
    // Completed and billable, but no evidence and no invoice yet.
    expect(m.documentedCompletions).toEqual({ hit: 0, of: 1 });
    expect(m.invoicedBillableJobs).toEqual({ hit: 0, of: 1 });

    await withTenant(tenantId, async (tx) => {
      const job = await tx.job.findUniqueOrThrow({ where: { id: jobId } });
      await tx.invoice.create({
        data: {
          tenantId,
          customerId: job.customerId,
          jobId,
          currency: 'LKR',
          subtotal: 100,
          taxTotal: 0,
          total: 100,
          balanceDue: 100,
          status: 'ISSUED',
          invoiceNumber: 1001,
          issuedAt: done,
        },
      });
    });
    expect((await mine()).invoicedBillableJobs).toEqual({ hit: 1, of: 1 });

    // A received photo makes the completed job count as documented (no checklist on it).
    await withTenant(tenantId, (tx) =>
      tx.evidenceFile.create({
        data: {
          tenantId,
          jobId,
          uploadedBy: userId,
          objectKey: `pilot/${suffix}.jpg`,
          fileName: 'after.jpg',
          mediaType: 'image/jpeg',
          sizeBytes: 10,
          status: 'AVAILABLE',
          sha256Hash: 'a'.repeat(64),
          receivedAt: done,
        },
      }),
    );
    expect((await mine()).documentedCompletions).toEqual({ hit: 1, of: 1 });

    // Excluded companies are left out.
    const rows = await pilotMetrics(prisma, { from: signedUp, to: now, exclude: [slug] });
    expect(rows.some((r) => r.slug === slug)).toBe(false);
  }, 180_000);
});
