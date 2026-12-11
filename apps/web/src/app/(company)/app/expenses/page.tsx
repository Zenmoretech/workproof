import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/layout/PageHeader';
import { FinanceStatus } from '@/features/finance/components/DocumentView';
import { ExpenseDecision, ExpenseForm } from '@/features/finance/components/FinanceForms';
import type { Expense } from '@/features/finance/types';
import type { JobSummary } from '@/features/jobs/types';
import { requireSession } from '@/lib/require-session';
import { serverGet } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Expenses' };

/** Expenses (spec F12: /app/expenses): submit, and approve someone else's. */
export default async function ExpensesPage() {
  const me = await requireSession();
  const t = await getTranslations('finance');
  const tc = await getTranslations('finance.category');
  const perms = me.membership?.permissions ?? [];
  const [expenses, jobs] = await Promise.all([
    serverGet<Expense[]>('/expenses?limit=100').then((x) => x ?? []),
    perms.includes('job.read') || perms.includes('job.read_assigned')
      ? serverGet<JobSummary[]>('/jobs?limit=100').then((x) => x ?? [])
      : Promise.resolve([] as JobSummary[]),
  ]);
  const canApprove = perms.includes('expense.approve');

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title={t('expensesTitle')} description={t('expensesDescription')} />
      {perms.includes('expense.create') && (
        <ExpenseForm jobs={jobs} currency={me.activeTenant.baseCurrency} />
      )}
      {expenses.length === 0 ? (
        <p className="rounded-xl border bg-card/60 border-dashed p-6 text-center text-sm text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <ul className="divide-y rounded-xl border bg-card shadow-card">
          {expenses.map((e) => (
            <li key={e.id} className="space-y-2 p-4 text-sm" data-testid="expense">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold tabular-nums">
                  {e.amount} {e.currency}
                </span>
                <span>
                  {tc(e.category)}
                  {e.description ? ` · ${e.description}` : ''}
                </span>
                <span className="text-muted-foreground">
                  {e.occurredAt} · {e.submittedBy?.name ?? ''}
                  {e.job ? ` · ${e.job.number}` : ''}
                </span>
                <span className="ml-auto">
                  <FinanceStatus status={e.status} />
                </span>
              </div>
              {e.decisionReason && <p className="text-muted-foreground">{e.decisionReason}</p>}
              {canApprove && e.status === 'SUBMITTED' && e.submittedBy?.id !== me.user.id && (
                <ExpenseDecision expenseId={e.id} />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
