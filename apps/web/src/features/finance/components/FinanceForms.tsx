'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form, useHydrated } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';
import type { Expense, Invoice, Quote, TaxRate } from '../types';
import { QuoteSuggest } from '@/features/ai/components/QuoteSuggest';
import { LineEditor, blankLine, linesForApi, type EditableLine } from './LineEditor';

const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run<T>(fn: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error');
      return null;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

/** After a save: a full page load, so the page always shows exactly what was saved. */
const reload = (href?: string) => (href ? window.location.assign(href) : window.location.reload());

// ---------------------------------------------------------------------------
// New quote or invoice
// ---------------------------------------------------------------------------

export function NewDocumentForm({
  kind,
  customers,
  jobs,
  taxRates,
  currency,
  defaultCustomerId,
  defaultJobId,
  aiSuggest = false,
}: {
  kind: 'quote' | 'invoice';
  customers: { id: string; name: string }[];
  jobs?: { id: string; number: string; title: string; customer: { id: string } }[];
  taxRates: TaxRate[];
  currency: string;
  defaultCustomerId?: string;
  defaultJobId?: string;
  /** Offer AI line suggestions (quotes only, spec §16). */
  aiSuggest?: boolean;
}) {
  const t = useTranslations('finance');
  const id = useId();
  const [customerId, setCustomerId] = useState(defaultCustomerId ?? '');
  const [lines, setLines] = useState<EditableLine[]>([
    blankLine(taxRates.find((r) => r.current)?.ratePercent ?? '0'),
  ]);
  const { busy, error, run } = useAction();

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? '').trim() || null;
    const body = {
      customerId,
      currency,
      lines: linesForApi(lines),
      terms: text('terms'),
      notes: text('notes'),
      ...(kind === 'quote'
        ? { validUntil: text('date') }
        : { dueAt: text('date'), jobId: text('jobId') }),
    };
    const saved = await run(() =>
      api.post<Quote | Invoice>(kind === 'quote' ? '/quotes' : '/invoices', body),
    );
    if (saved) reload(`/app/${kind === 'quote' ? 'quotes' : 'invoices'}/${saved.id}`);
  }

  const customerJobs = (jobs ?? []).filter((j) => j.customer.id === customerId);
  return (
    <Form onSubmit={onSubmit} className="space-y-4 rounded-xl border bg-card shadow-card p-4">
      <h2 className="text-base font-semibold">{t(kind === 'quote' ? 'newQuote' : 'newInvoice')}</h2>
      {error && <Alert tone="error" title={error} />}
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="space-y-1 text-sm font-medium">
          <span>{t('customer')}</span>
          <select
            required
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
            className={control}
          >
            <option value="">{t('chooseCustomer')}</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {kind === 'invoice' && (
          <label className="space-y-1 text-sm font-medium">
            <span>{t('forJob')}</span>
            <select name="jobId" defaultValue={defaultJobId ?? ''} className={control}>
              <option value="">{t('noJob')}</option>
              {customerJobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.number} {j.title}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="space-y-1 text-sm font-medium">
          <span>{t(kind === 'quote' ? 'validUntil' : 'dueAt')}</span>
          <input id={`${id}-date`} name="date" type="date" className={control} />
        </label>
      </div>
      {aiSuggest && kind === 'quote' && (
        <QuoteSuggest
          onLines={(suggested) => {
            const tax = taxRates.find((r) => r.current)?.ratePercent ?? '0';
            setLines((current) => [
              // Keep what the person already typed; drop empty starter lines.
              ...current.filter((l) => l.description.trim() || l.unitPrice.trim()),
              ...suggested.map((s) => ({
                ...blankLine(tax),
                description: s.description,
                quantity: s.quantity,
                unitPrice: s.unitPrice ?? '',
              })),
            ]);
          }}
        />
      )}
      <LineEditor lines={lines} onChange={setLines} currency={currency} taxRates={taxRates} />
      <label className="block space-y-1 text-sm font-medium">
        <span>{t('terms')}</span>
        <textarea
          name="terms"
          rows={2}
          maxLength={4000}
          className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
        />
      </label>
      <label className="block space-y-1 text-sm font-medium">
        <span>{t('notes')}</span>
        <textarea
          name="notes"
          rows={2}
          maxLength={4000}
          className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
        />
      </label>
      <Button
        type="submit"
        disabled={busy || !customerId || linesForApi(lines).length === 0}
        aria-busy={busy}
      >
        {t('saveDraft')}
      </Button>
    </Form>
  );
}

// ---------------------------------------------------------------------------
// Quote actions
// ---------------------------------------------------------------------------

export function QuoteActions({
  quote,
  canConvertJob,
  canConvertInvoice,
}: {
  quote: Quote;
  canConvertJob: boolean;
  canConvertInvoice: boolean;
}) {
  const t = useTranslations('finance.quote');
  const hydrated = useHydrated();
  const { busy, error, run } = useAction();
  const [note, setNote] = useState('');
  const act = async (path: string, body?: unknown, go?: (q: Quote) => string | undefined) => {
    const q = await run(() => api.post<Quote>(`/quotes/${quote.id}/${path}`, body));
    if (q) reload(go?.(q));
  };
  const disabled = !hydrated || busy;
  return (
    <div className="space-y-3">
      {error && <Alert tone="error" title={error} />}
      <div className="flex flex-wrap gap-2">
        {(quote.status === 'DRAFT' || quote.status === 'SENT') && (
          <Button disabled={disabled} onClick={() => void act('send')}>
            {t(quote.status === 'DRAFT' ? 'send' : 'resend')}
          </Button>
        )}
        {quote.status === 'ACCEPTED' && canConvertJob && !quote.jobId && (
          <Button
            disabled={disabled}
            onClick={() =>
              void act('convert', { to: 'job' }, (q) =>
                q.jobId ? `/app/jobs/${q.jobId}` : undefined,
              )
            }
          >
            {t('toJob')}
          </Button>
        )}
        {(quote.status === 'ACCEPTED' || (quote.status === 'CONVERTED' && !quote.invoiceId)) &&
          canConvertInvoice && (
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() =>
                void act('convert', { to: 'invoice' }, (q) =>
                  q.invoiceId ? `/app/invoices/${q.invoiceId}` : undefined,
                )
              }
            >
              {t('toInvoice')}
            </Button>
          )}
      </div>
      {(quote.status === 'SENT' || quote.status === 'EXPIRED') && (
        <div className="space-y-2 rounded-md border p-3">
          <label className="block space-y-1 text-sm font-medium">
            <span>{t('decisionNote')}</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              className={control}
            />
          </label>
          <div className="flex gap-2">
            {quote.status === 'SENT' && (
              <Button
                disabled={disabled}
                onClick={() => void act('accept', { note: note || null })}
              >
                {t('accept')}
              </Button>
            )}
            <Button
              variant="outline"
              disabled={disabled}
              onClick={() => void act('reject', { note: note || null })}
            >
              {t('reject')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Invoice actions and payments
// ---------------------------------------------------------------------------

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2 rounded-md border p-3">
      <p className="text-sm font-semibold">{title}</p>
      {children}
    </div>
  );
}

export function InvoiceActions({
  invoice,
  canIssue,
  canRecordPayment,
}: {
  invoice: Invoice;
  canIssue: boolean;
  canRecordPayment: boolean;
}) {
  const t = useTranslations('finance.invoice');
  const tm = useTranslations('finance.method');
  const hydrated = useHydrated();
  const { busy, error, run } = useAction();
  const open =
    invoice.status === 'ISSUED' ||
    invoice.status === 'PARTIALLY_PAID' ||
    invoice.status === 'OVERDUE';
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="space-y-3">
      {error && <Alert tone="error" title={error} />}
      {canIssue && invoice.status === 'DRAFT' && (
        <Form
          onSubmit={async (e) => {
            e.preventDefault();
            const due = String(new FormData(e.currentTarget).get('dueAt') ?? '') || null;
            if (await run(() => api.post(`/invoices/${invoice.id}/issue`, { dueAt: due })))
              reload();
          }}
          className="flex flex-wrap items-end gap-2"
        >
          <label className="space-y-1 text-sm font-medium">
            <span>{t('dueAt')}</span>
            <input
              name="dueAt"
              type="date"
              defaultValue={invoice.dueAt ?? ''}
              className={control}
            />
          </label>
          <Button type="submit" disabled={busy}>
            {t('issue')}
          </Button>
        </Form>
      )}
      {canRecordPayment && open && (
        <Box title={t('recordPayment')}>
          <Form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              const body = {
                amount: String(f.get('amount') ?? '').trim(),
                method: f.get('method'),
                reference: String(f.get('reference') ?? '').trim() || null,
                paidAt: new Date(`${f.get('paidAt')}T12:00:00`).toISOString(),
              };
              const key = `pay-${crypto.randomUUID()}`;
              if (
                await run(() =>
                  api.send('POST', `/invoices/${invoice.id}/payments`, body, {
                    idempotencyKey: key,
                  }),
                )
              )
                reload();
            }}
            className="grid gap-2 sm:grid-cols-4"
          >
            <label className="space-y-1 text-sm font-medium">
              <span>{t('amount')}</span>
              <input
                name="amount"
                required
                inputMode="decimal"
                defaultValue={invoice.balanceDue}
                className={control}
              />
            </label>
            <label className="space-y-1 text-sm font-medium">
              <span>{t('method')}</span>
              <select name="method" className={control}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {tm(m)}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium">
              <span>{t('reference')}</span>
              <input name="reference" maxLength={120} className={control} />
            </label>
            <label className="space-y-1 text-sm font-medium">
              <span>{t('paidOn')}</span>
              <input name="paidAt" type="date" required defaultValue={today} className={control} />
            </label>
            <div className="sm:col-span-4">
              <Button type="submit" disabled={busy}>
                {t('savePayment')}
              </Button>
              <p className="mt-1 text-xs text-muted-foreground">{t('noCards')}</p>
            </div>
          </Form>
        </Box>
      )}
      {canIssue &&
        invoice.status !== 'VOID' &&
        invoice.status !== 'DRAFT' &&
        Number(invoice.amountPaid) === 0 && (
          <Box title={t('void')}>
            <Form
              onSubmit={async (e) => {
                e.preventDefault();
                const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
                if (await run(() => api.post(`/invoices/${invoice.id}/void`, { reason }))) reload();
              }}
              className="flex flex-wrap items-end gap-2"
            >
              <label className="flex-1 space-y-1 text-sm font-medium">
                <span>{t('voidReason')}</span>
                <input name="reason" required minLength={3} className={control} />
              </label>
              <Button type="submit" variant="outline" disabled={!hydrated || busy}>
                {t('void')}
              </Button>
            </Form>
          </Box>
        )}
    </div>
  );
}

export function ReversePayment({ invoiceId, paymentId }: { invoiceId: string; paymentId: string }) {
  const t = useTranslations('finance.invoice');
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button variant="ghost" className="h-8 px-2 text-xs" onClick={() => setOpen(true)}>
        {t('reverse')}
      </Button>
    );
  }
  return (
    <Form
      onSubmit={async (e) => {
        e.preventDefault();
        const reason = String(new FormData(e.currentTarget).get('reason') ?? '').trim();
        if (
          await run(() =>
            api.post(`/invoices/${invoiceId}/payments/${paymentId}/reverse`, { reason }),
          )
        )
          reload();
      }}
      className="flex flex-wrap items-end gap-2"
    >
      {error && <Alert tone="error" title={error} />}
      <label className="space-y-1 text-xs font-medium">
        <span>{t('reverseReason')}</span>
        <input
          name="reason"
          required
          minLength={3}
          className="h-9 rounded-xl border border-input bg-card px-2 text-sm"
        />
      </label>
      <Button type="submit" className="h-9" disabled={busy}>
        {t('reverse')}
      </Button>
    </Form>
  );
}

// ---------------------------------------------------------------------------
// Expenses and tax rates
// ---------------------------------------------------------------------------

export function ExpenseForm({
  jobs,
  currency,
}: {
  jobs: { id: string; number: string; title: string }[];
  currency: string;
}) {
  const t = useTranslations('finance.expense');
  const tc = useTranslations('finance.category');
  const { busy, error, run } = useAction();
  return (
    <Form
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const body = {
          category: f.get('category'),
          amount: String(f.get('amount') ?? '').trim(),
          occurredAt: f.get('occurredAt'),
          description: String(f.get('description') ?? '').trim() || null,
          jobId: String(f.get('jobId') ?? '') || null,
          currency,
        };
        if (await run(() => api.post<Expense>('/expenses', body))) reload();
      }}
      className="grid gap-3 rounded-xl border bg-card shadow-card p-4 sm:grid-cols-3"
    >
      <h2 className="text-base font-semibold sm:col-span-3">{t('new')}</h2>
      {error && (
        <div className="sm:col-span-3">
          <Alert tone="error" title={error} />
        </div>
      )}
      <label className="space-y-1 text-sm font-medium">
        <span>{t('category')}</span>
        <select name="category" className={control}>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {tc(c)}
            </option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-sm font-medium">
        <span>{t('amount', { currency })}</span>
        <input name="amount" required inputMode="decimal" className={control} />
      </label>
      <label className="space-y-1 text-sm font-medium">
        <span>{t('date')}</span>
        <input
          name="occurredAt"
          type="date"
          required
          defaultValue={new Date().toISOString().slice(0, 10)}
          className={control}
        />
      </label>
      <label className="space-y-1 text-sm font-medium sm:col-span-2">
        <span>{t('description')}</span>
        <input name="description" maxLength={500} className={control} />
      </label>
      <label className="space-y-1 text-sm font-medium">
        <span>{t('job')}</span>
        <select name="jobId" className={control}>
          <option value="">{t('noJob')}</option>
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.number} {j.title}
            </option>
          ))}
        </select>
      </label>
      <div className="sm:col-span-3">
        <Button type="submit" disabled={busy}>
          {t('submit')}
        </Button>
      </div>
    </Form>
  );
}

export function ExpenseDecision({ expenseId }: { expenseId: string }) {
  const t = useTranslations('finance.expense');
  const { busy, error, run } = useAction();
  const [reason, setReason] = useState('');
  return (
    <div className="space-y-1">
      {error && <Alert tone="error" title={error} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          className="h-9"
          disabled={busy}
          onClick={async () =>
            (await run(() => api.post(`/expenses/${expenseId}/decision`, { approve: true }))) &&
            reload()
          }
        >
          {t('approve')}
        </Button>
        <input
          aria-label={t('rejectReason')}
          placeholder={t('rejectReason')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="h-9 rounded-xl border border-input bg-card px-2 text-sm"
        />
        <Button
          variant="outline"
          className="h-9"
          disabled={busy || reason.trim().length < 3}
          onClick={async () =>
            (await run(() =>
              api.post(`/expenses/${expenseId}/decision`, { approve: false, reason }),
            )) && reload()
          }
        >
          {t('reject')}
        </Button>
      </div>
    </div>
  );
}

export function TaxRateForm({ countryCode }: { countryCode: string }) {
  const t = useTranslations('finance.tax');
  const { busy, error, run } = useAction();
  return (
    <Form
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const body = {
          name: String(f.get('name') ?? '').trim(),
          countryCode: String(f.get('countryCode') ?? '')
            .trim()
            .toUpperCase(),
          ratePercent: String(f.get('ratePercent') ?? '').trim(),
          validFrom: f.get('validFrom'),
        };
        if (await run(() => api.post('/tax-rates', body))) reload();
      }}
      className="grid gap-2 sm:grid-cols-5"
    >
      {error && (
        <div className="sm:col-span-5">
          <Alert tone="error" title={error} />
        </div>
      )}
      <label className="space-y-1 text-xs font-medium">
        <span>{t('name')}</span>
        <input name="name" required maxLength={80} className={control} />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('country')}</span>
        <input
          name="countryCode"
          required
          defaultValue={countryCode}
          maxLength={2}
          className={control}
        />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('rate')}</span>
        <input name="ratePercent" required inputMode="decimal" className={control} />
      </label>
      <label className="space-y-1 text-xs font-medium">
        <span>{t('from')}</span>
        <input name="validFrom" type="date" required className={control} />
      </label>
      <div className="flex items-end">
        <Button type="submit" variant="outline" disabled={busy}>
          {t('add')}
        </Button>
      </div>
    </Form>
  );
}
