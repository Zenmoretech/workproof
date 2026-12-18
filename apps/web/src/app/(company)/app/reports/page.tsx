import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { JOB_STATUSES } from '@workproof/shared';
import { Button } from '@/components/ui/button';
import { PrintButton } from '@/features/finance/components/PrintButton';
import { todayIn } from '@/features/jobs/time';
import type { StaffLane } from '@/features/jobs/types';
import { Anomalies } from '@/features/ai/components/Anomalies';
import { AskPanel } from '@/features/ai/components/AskPanel';
import { aiFeatures } from '@/features/ai/server';
import { AiSummary } from '@/features/reports/components/AiSummary';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Reports' };

type Name = 'operations' | 'quality' | 'financial' | 'receivables';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;
const control = 'h-touch rounded-xl border border-input bg-card px-3 text-base';

/* eslint-disable @typescript-eslint/no-explicit-any -- report shapes vary by report */
type Report = {
  meta: { timeZone: string; currency: string; from: string; to: string; generatedAt: string };
} & Record<string, any>;

function Table({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: string[];
  rows: (string | number | null)[][];
}) {
  return (
    // Focusable so keyboard users can scroll a wide table on a phone.
    <div
      className="overflow-x-auto rounded-xl border bg-card shadow-card"
      role="region"
      aria-label={caption}
      tabIndex={0}
    >
      <table className="w-full text-sm">
        <caption className="p-3 text-left font-semibold">{caption}</caption>
        <thead>
          <tr className="border-y bg-muted/40 text-left">
            {columns.map((c) => (
              <th key={c} scope="col" className="px-3 py-2">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-3 py-3 text-muted-foreground">
                —
              </td>
            </tr>
          ) : (
            rows.map((r, i) => (
              <tr key={i} className="border-b last:border-0">
                {r.map((v, j) => (
                  <td key={j} className="px-3 py-2">
                    {v ?? '—'}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Reports (spec F13: /app/reports): operations, quality, money and receivables, with filters and CSV. */
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const me = await requireSession();
  const t = await getTranslations('reports');
  const ts = await getTranslations('status.job');
  const tc = await getTranslations('common');
  const sp = await searchParams;
  const perms = me.membership?.permissions ?? [];
  const tz = me.activeTenant.timezone;
  const today = todayIn(tz);
  const to = sp.to && DAY.test(sp.to) ? sp.to : today;
  const from = sp.from && DAY.test(sp.from) ? sp.from : `${to.slice(0, 8)}01`;
  const money = ['invoice.read', 'invoice.issue', 'payment.record'].some((p) => perms.includes(p));
  const names: Name[] = [
    'operations',
    'quality',
    ...(money ? (['financial', 'receivables'] as const) : []),
  ];
  const name: Name = names.includes(sp.report as Name) ? (sp.report as Name) : 'operations';
  // Filters (spec §6.10): date, branch, team member, job type, customer and status.
  const filters: Record<string, string> = { from, to };
  for (const k of ['branchId', 'jobTypeId', 'customerId', 'assigneeId'] as const) {
    const v = sp[k];
    if (v && UUID.test(v)) filters[k] = v;
  }
  if (sp.status && (JOB_STATUSES as readonly string[]).includes(sp.status))
    filters.status = sp.status;
  const qs = new URLSearchParams(filters).toString();
  // The extra filter lists load only when asked for (or already in use): fewer
  // lookups on every report view.
  const showMore = sp.more === '1' || Object.keys(filters).length > 2;
  const none = Promise.resolve([] as never[]);
  const [report, branches, jobTypes, customers, staff, ai] = await Promise.all([
    perms.includes('report.read') ? serverGet<Report>(`/reports/${name}?${qs}`) : null,
    !showMore
      ? none
      : me.membership?.branchId === null
        ? serverGet<{ id: string; name: string; status: string }[]>('/branches').then(
            (x) => x ?? [],
          )
        : Promise.resolve([]),
    showMore ? serverGet<{ id: string; name: string }[]>('/job-types').then((x) => x ?? []) : none,
    showMore
      ? serverGet<{ id: string; name: string }[]>('/customers?limit=100').then((x) => x ?? [])
      : none,
    showMore && perms.includes('job.read')
      ? serverGet<StaffLane[]>(
          `/scheduling/staff?from=${new Date(Date.now() - 86_400_000).toISOString()}&to=${new Date().toISOString()}`,
        ).then((x) => x ?? [])
      : Promise.resolve([] as StaffLane[]),
    aiFeatures(),
  ]);
  const choose = (key: string, label: string, options: { value: string; label: string }[]) =>
    options.length > 0 && (
      <label className="space-y-1 text-sm font-medium">
        <span className="block">{label}</span>
        <select name={key} defaultValue={filters[key] ?? ''} className={control}>
          <option value="">{t('any')}</option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    );

  if (!report) {
    return (
      <div className="max-w-3xl space-y-4">
        <PageHeader title={t('title')} description={t('description')} />
        <p className="rounded-xl border bg-card/60 border-dashed p-6 text-sm text-muted-foreground">
          {t('notAllowed')}
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title={t('title')} description={t('description')} />
      {/* Plain links: a full page load always shows the chosen report. */}
      <nav aria-label={t('choose')} className="flex flex-wrap gap-2 print:hidden">
        {names.map((n) => (
          <a
            key={n}
            href={`/app/reports?report=${n}&${qs}`}
            aria-current={n === name ? 'page' : undefined}
            className={cn(
              'inline-flex h-touch items-center rounded-md border px-3 text-sm font-medium',
              n === name ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
            )}
          >
            {t(`name.${n}`)}
          </a>
        ))}
      </nav>
      <form
        method="get"
        className="flex flex-wrap items-end gap-3 rounded-xl border bg-card shadow-card p-4 print:hidden"
        aria-label={t('filters')}
      >
        <input type="hidden" name="report" value={name} />
        {showMore && <input type="hidden" name="more" value="1" />}
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('from')}</span>
          <input
            type="date"
            name="from"
            defaultValue={from}
            className="h-touch rounded-xl border border-input bg-card px-3 text-base"
          />
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span className="block">{t('to')}</span>
          <input
            type="date"
            name="to"
            defaultValue={to}
            className="h-touch rounded-xl border border-input bg-card px-3 text-base"
          />
        </label>
        {choose(
          'branchId',
          t('branch'),
          branches
            .filter((b) => b.status === 'ACTIVE')
            .map((b) => ({ value: b.id, label: b.name })),
        )}
        {choose(
          'assigneeId',
          t('person'),
          staff.map((p) => ({ value: p.userId, label: p.name })),
        )}
        {choose(
          'jobTypeId',
          t('jobType'),
          jobTypes.map((x) => ({ value: x.id, label: x.name })),
        )}
        {choose(
          'customerId',
          t('customer'),
          customers.map((c) => ({ value: c.id, label: c.name })),
        )}
        {choose(
          'status',
          t('status'),
          JOB_STATUSES.map((x) => ({ value: x, label: ts(x) })),
        )}
        <Button type="submit">{t('show')}</Button>
        {!showMore && (
          <a
            href={`/app/reports?report=${name}&${qs}&more=1`}
            className="inline-flex h-touch items-center text-sm font-medium text-primary underline"
          >
            {t('moreFilters')}
          </a>
        )}
        {perms.includes('report.export') && (
          // Plain links: the browser downloads the CSV or PDF with the session cookie.
          <a
            href={`/api/v1/reports/${name}?${qs}&format=csv`}
            className="inline-flex h-touch items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
          >
            {t('csv')}
          </a>
        )}
        {perms.includes('report.export') && (
          <a
            href={`/api/v1/reports/${name}?${qs}&format=pdf`}
            download
            data-testid="download-pdf"
            className="inline-flex h-touch items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
          >
            {tc('downloadPdf')}
          </a>
        )}
        {perms.includes('report.export') && <PrintButton />}
      </form>
      <p className="text-xs text-muted-foreground" data-testid="report-meta">
        {t('meta', {
          timeZone: report.meta.timeZone,
          currency: report.meta.currency,
          from: report.meta.from,
          to: report.meta.to,
          when: new Date(report.meta.generatedAt).toLocaleString(),
        })}
      </p>

      {name === 'operations' && (
        <>
          <ul className="grid gap-3 sm:grid-cols-3">
            <li className="rounded-xl border bg-card shadow-card p-4">
              <p className="text-xs text-muted-foreground">{t('ops.completed')}</p>
              <p className="text-2xl font-semibold">{report.completed}</p>
            </li>
            <li className="rounded-xl border bg-card shadow-card p-4">
              <p className="text-xs text-muted-foreground">{t('ops.avgHours')}</p>
              <p className="text-2xl font-semibold">{report.averageCompletionHours ?? '—'}</p>
            </li>
            <li className="rounded-xl border bg-card shadow-card p-4">
              <p className="text-xs text-muted-foreground">{t('ops.rework')}</p>
              <p className="text-2xl font-semibold">{report.rework.now}</p>
            </li>
          </ul>
          <Table
            caption={t('ops.byStatus')}
            columns={[t('col.status'), t('col.jobs')]}
            rows={Object.entries(report.jobsByStatus as Record<string, number>).map(([s, n]) => [
              ts(s),
              n,
            ])}
          />
          <Table
            caption={t('ops.overdue')}
            columns={[t('col.job'), t('col.status'), t('col.due')]}
            rows={(report.overdue as any[]).map((j) => [
              `${j.number} ${j.title}`,
              ts(j.status),
              new Date(j.scheduledEnd).toLocaleString(),
            ])}
          />
          <Table
            caption={t('ops.workload')}
            columns={[t('col.person'), t('col.jobs'), t('col.completed'), t('col.hours')]}
            rows={(report.workload as any[]).map((w) => [
              w.name,
              w.jobs,
              w.completed,
              w.scheduledHours,
            ])}
          />
        </>
      )}
      {name === 'quality' && (
        <>
          <Table
            caption={t('quality.outcomes')}
            columns={[t('col.outcome'), t('col.count')]}
            rows={Object.entries(report.approvals as Record<string, number>).map(([k, v]) => [
              t(`quality.${k}`),
              v,
            ])}
          />
          <Table
            caption={t('quality.missing')}
            columns={[t('col.measure'), t('col.count')]}
            rows={[
              [t('quality.overrides'), report.missingEvidence.submittedWithOverride],
              [t('quality.noEvidence'), report.missingEvidence.completedWithoutEvidence],
              [t('quality.received'), report.evidenceReceived],
            ]}
          />
          <Table
            caption={t('quality.reasons')}
            columns={[t('col.job'), t('col.by'), t('col.reason')]}
            rows={(report.rejectionReasons as any[]).map((r) => [r.job, r.by, r.reason])}
          />
        </>
      )}
      {name === 'financial' && (
        <>
          <Table
            caption={t('fin.summary')}
            columns={[t('col.measure'), t('col.amount', { currency: report.meta.currency })]}
            rows={[
              [t('fin.quoted'), report.quotes.total],
              [t('fin.invoiced'), report.invoiced],
              [t('fin.collected'), report.collected],
              [t('fin.outstanding'), report.outstanding],
              [t('fin.expenses'), report.expenses],
              [t('fin.margin'), report.grossMargin],
            ]}
          />
          <Table
            caption={t('fin.jobMargins')}
            columns={[t('col.job'), t('fin.invoiced'), t('fin.expenses'), t('fin.margin')]}
            rows={(report.jobMargins as any[]).map((m) => [m.job, m.invoiced, m.costs, m.margin])}
          />
        </>
      )}
      {name === 'receivables' && (
        <Table
          caption={t('rec.byCustomer', {
            total: report.total,
            overdue: report.overdue,
            currency: report.meta.currency,
          })}
          columns={[
            t('col.customer'),
            t('rec.current'),
            t('rec.d1_30'),
            t('rec.d31_60'),
            t('rec.d61_90'),
            t('rec.d90_plus'),
            t('rec.total'),
          ]}
          rows={(report.customers as any[]).map((c) => [
            c.customer,
            c.current,
            c.d1_30,
            c.d31_60,
            c.d61_90,
            c.d90_plus,
            c.total,
          ])}
        />
      )}
      <div className="space-y-4 print:hidden">
        {ai.has('ask') && <AskPanel />}
        {ai.has('anomalies') && perms.includes('report.read') && <Anomalies from={from} to={to} />}
        <AiSummary from={from} to={to} />
      </div>
    </div>
  );
}
