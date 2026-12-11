'use client';

import { Camera } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import type { ChecklistItemView, JobChecklist } from '../types';
import { useJobAction } from '../use-job-action';

/**
 * A job's checklist (spec F6): one control per item type. Each answer is saved
 * on its own (through the offline queue in the staff app), so nothing typed is
 * lost if the signal drops halfway through.
 */
export function ChecklistForm({
  job,
  checklist: initial,
  mode,
  userId,
  editable,
  captureBase,
}: {
  job: { id: string; number: string };
  checklist: JobChecklist;
  mode: 'staff' | 'company';
  userId: string;
  editable: boolean;
  /** The capture page for this job: items that need a photo link to it. */
  captureBase?: string;
}) {
  const t = useTranslations('jobs.checklist');
  const hydrated = useHydrated();
  const { run, busy, error, queued } = useJobAction(job, mode, userId);
  const [list, setList] = useState(initial);
  /** Answers saved on the phone but not yet sent. */
  const [waiting, setWaiting] = useState<Record<string, ChecklistItemView['answer']>>({});

  if (!list.template) return <p className="text-sm text-muted-foreground">{t('none')}</p>;

  async function save(item: ChecklistItemView, response: boolean | number | string | null) {
    const res = await run<JobChecklist>(
      t('answer', { label: item.label }),
      'PUT',
      `/jobs/${job.id}/checklist/${item.id}`,
      { response },
    );
    if (res.ok && res.data) setList(res.data);
    if (res.queued) {
      setWaiting((w) => ({
        ...w,
        [item.id]: {
          response,
          note: null,
          completedBy: null,
          completedAt: new Date().toISOString(),
        },
      }));
    }
  }

  let section: string | null = null;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {t('version', { name: list.template.name, version: list.template.version })}
      </p>
      {queued && <Alert tone="info" title={t('queued')} />}
      {error && <Alert tone="error" title={error.message} />}
      <ul className="space-y-3">
        {list.items.map((item) => {
          const heading = item.section && item.section !== section ? item.section : null;
          section = item.section;
          const answer = waiting[item.id] ?? item.answer;
          const value = answer?.response ?? null;
          const disabled = !hydrated || !editable || busy;
          const id = `item-${item.id}`;
          return (
            <li key={item.id} className="space-y-2">
              {heading && <h3 className="pt-2 text-sm font-semibold">{heading}</h3>}
              <div className="rounded-md border p-3" data-testid="checklist-item">
                <div className="flex items-start justify-between gap-2">
                  <label htmlFor={id} className="text-sm font-medium">
                    {item.label}
                    {item.required && <span className="text-destructive"> *</span>}
                  </label>
                  {waiting[item.id] && (
                    <span className="text-xs text-muted-foreground">{t('waiting')}</span>
                  )}
                </div>
                <div className="mt-2">
                  {item.responseType === 'CHECKBOX' && (
                    <input
                      id={id}
                      type="checkbox"
                      className="size-6"
                      checked={value === true}
                      disabled={disabled}
                      onChange={(e) => void save(item, e.target.checked)}
                    />
                  )}
                  {item.responseType === 'YES_NO' && (
                    <div className="flex gap-2" role="group" aria-labelledby={id}>
                      <span id={id} className="sr-only">
                        {item.label}
                      </span>
                      {[true, false].map((v) => (
                        <Button
                          key={String(v)}
                          variant={value === v ? 'primary' : 'outline'}
                          aria-pressed={value === v}
                          disabled={disabled}
                          onClick={() => void save(item, v)}
                        >
                          {t(v ? 'yes' : 'no')}
                        </Button>
                      ))}
                    </div>
                  )}
                  {item.responseType === 'SELECT' && (
                    <select
                      id={id}
                      className="h-touch w-full rounded-xl border border-input bg-card px-3 text-base"
                      value={typeof value === 'string' ? value : ''}
                      disabled={disabled}
                      onChange={(e) => void save(item, e.target.value || null)}
                    >
                      <option value="">{t('choose')}</option>
                      {(item.options ?? []).map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  )}
                  {(item.responseType === 'TEXT' ||
                    item.responseType === 'NUMBER' ||
                    item.responseType === 'DATE') && (
                    <input
                      id={id}
                      type={
                        item.responseType === 'NUMBER'
                          ? 'number'
                          : item.responseType === 'DATE'
                            ? 'date'
                            : 'text'
                      }
                      inputMode={item.responseType === 'NUMBER' ? 'decimal' : undefined}
                      step="any"
                      defaultValue={value === null ? '' : String(value)}
                      disabled={disabled}
                      onBlur={(e) => {
                        const raw = e.target.value.trim();
                        const next =
                          raw === '' ? null : item.responseType === 'NUMBER' ? Number(raw) : raw;
                        if (next !== value) void save(item, next);
                      }}
                      className="h-touch w-full rounded-xl border border-input bg-card px-3 text-base"
                    />
                  )}
                </div>
                {item.evidenceRequired && (
                  <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                    <Camera aria-hidden className="size-4" />
                    {t('photoNeeded', { count: item.evidenceCount })}
                    {captureBase && editable && (
                      <Link
                        href={`${captureBase}?item=${item.id}`}
                        className="font-medium text-primary underline"
                      >
                        {t('addPhoto')}
                      </Link>
                    )}
                  </p>
                )}
                {answer?.completedBy?.name && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t('answeredBy', { name: answer.completedBy.name })}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
