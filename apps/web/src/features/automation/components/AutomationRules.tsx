'use client';

import { Plus, Workflow } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { AUTOMATION_LIMITS } from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { EmptyState } from '@/components/shared/EmptyState';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';
import type { CustomFieldDef } from '@/features/custom-fields/types';
import type { AutomationRule, AutomationRun, Option } from '../types';
import { RuleEditor } from './RuleEditor';

/**
 * Settings > Automation (spec §17, Release 1.2): the company's rules, with
 * pause/resume, run history and a dry run in the editor.
 */
export function AutomationRules({
  rules: initial,
  roles,
  people,
  customFields,
}: {
  rules: AutomationRule[];
  roles: Option[];
  people: Option[];
  customFields: CustomFieldDef[];
}) {
  const t = useTranslations('automation');
  const format = useFormatter();
  const hydrated = useHydrated();
  const [rules, setRules] = useState(initial);
  const [editing, setEditing] = useState<AutomationRule | 'new' | null>(null);
  const [history, setHistory] = useState<{ id: string; runs: AutomationRun[] } | null>(null);
  const [deleting, setDeleting] = useState<AutomationRule | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upsert = (r: AutomationRule) =>
    setRules((all) =>
      all.some((x) => x.id === r.id) ? all.map((x) => (x.id === r.id ? r : x)) : [...all, r],
    );

  async function call(fn: () => Promise<void>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error'));
    }
  }

  const toggle = (r: AutomationRule) =>
    call(async () =>
      upsert(await api.patch<AutomationRule>(`/automations/${r.id}`, { enabled: !r.enabled })),
    );

  const showHistory = (r: AutomationRule) =>
    call(async () => {
      if (history?.id === r.id) return setHistory(null);
      setHistory({ id: r.id, runs: await api.get<AutomationRun[]>(`/automations/${r.id}/runs`) });
    });

  if (editing) {
    return (
      <RuleEditor
        rule={editing === 'new' ? null : editing}
        roles={roles}
        people={people}
        customFields={customFields}
        onCancel={() => setEditing(null)}
        onSaved={(r) => {
          upsert(r);
          setEditing(null);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      {error && <Alert tone="error" title={error} />}
      {rules.length < AUTOMATION_LIMITS.rulesPerCompany && (
        <Button disabled={!hydrated} onClick={() => setEditing('new')}>
          <Plus aria-hidden className="size-4" />
          {t('add')}
        </Button>
      )}
      {rules.length === 0 ? (
        <EmptyState icon={Workflow} title={t('emptyTitle')} body={t('emptyBody')} />
      ) : (
        <ul className="space-y-3">
          {rules.map((r) => (
            <li key={r.id} className="space-y-2 rounded-xl border bg-card shadow-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {r.name}
                    {!r.enabled && (
                      <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs font-normal">
                        {t('paused')}
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {t(`trigger.${r.trigger}`)} ·{' '}
                    {t('summary', { conditions: r.conditions.length, actions: r.actions.length })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {r.lastRunAt
                      ? t('lastRun', {
                          count: r.runCount,
                          when: format.dateTime(new Date(r.lastRunAt), {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          }),
                        })
                      : t('neverRun')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!hydrated}
                    onClick={() => void toggle(r)}
                  >
                    {r.enabled ? t('pause') : t('resume')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!hydrated}
                    onClick={() => setEditing(r)}
                  >
                    {t('edit')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!hydrated}
                    aria-expanded={history?.id === r.id}
                    onClick={() => void showHistory(r)}
                  >
                    {t('history')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!hydrated}
                    onClick={() => setDeleting(r)}
                  >
                    {t('delete')}
                  </Button>
                </div>
              </div>
              {history?.id === r.id && <RunHistory runs={history.runs} />}
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <ConfirmDialog
          open
          title={t('deleteTitle', { name: deleting.name })}
          body={t('deleteBody')}
          confirmLabel={t('delete')}
          destructive
          onCancel={() => setDeleting(null)}
          onConfirm={() =>
            void call(async () => {
              await api.send('DELETE', `/automations/${deleting.id}`);
              setRules((all) => all.filter((x) => x.id !== deleting.id));
              setDeleting(null);
            })
          }
        />
      )}
    </div>
  );
}

function RunHistory({ runs }: { runs: AutomationRun[] }) {
  const t = useTranslations('automation');
  const format = useFormatter();
  if (runs.length === 0) return <p className="text-sm text-muted-foreground">{t('noRuns')}</p>;
  return (
    <ul className="divide-y rounded-lg border text-sm">
      {runs.map((run) => (
        <li key={run.id} className="space-y-1 p-3">
          <p className="flex flex-wrap items-center gap-2">
            <span
              className={
                run.status === 'SUCCEEDED'
                  ? 'font-medium text-success'
                  : run.status === 'FAILED'
                    ? 'font-medium text-destructive'
                    : 'font-medium text-muted-foreground'
              }
            >
              {t(`runStatus.${run.status}`)}
            </span>
            <time dateTime={run.createdAt} className="text-muted-foreground">
              {format.dateTime(new Date(run.createdAt), {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </time>
            {run.attempts > 1 && (
              <span className="text-muted-foreground">
                {t('attempts', { count: run.attempts })}
              </span>
            )}
          </p>
          {run.status === 'SKIPPED' && run.error && (
            <p className="text-muted-foreground">{run.error}</p>
          )}
          {run.status !== 'SKIPPED' && (
            <ul className="list-disc pl-5 text-muted-foreground">
              {run.results.map((x, i) => (
                <li key={i}>{x.detail}</li>
              ))}
            </ul>
          )}
          {run.status === 'FAILED' && run.nextAttemptAt && (
            <p className="text-muted-foreground">{t('retrying')}</p>
          )}
        </li>
      ))}
    </ul>
  );
}
