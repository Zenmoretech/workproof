'use client';

import { CheckSquare, MessageSquare, Plus, Square, TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, type ReactNode } from 'react';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { useHydrated } from '@/components/ui/form';
import { EDITABLE_STATUSES, canRecordWork } from '../rules';
import { useJob } from '../store';
import { formatWhen } from '../time';
import type { Job, JobComment } from '../types';
import { useJobAction } from '../use-job-action';

export function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-xl border bg-card shadow-card p-4" aria-label={title}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const EDITABLE = EDITABLE_STATUSES;

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export function TasksPanel({
  job: initial,
  mode,
  userId,
  canUpdate,
}: {
  job: Job;
  mode: 'staff' | 'company';
  userId: string;
  canUpdate: boolean;
}) {
  const job = useJob(initial);
  const t = useTranslations('jobs.tasks');
  const hydrated = useHydrated();
  const { run, busy, error, queued } = useJobAction(job, mode, userId);
  const [title, setTitle] = useState('');
  const inputId = useId();
  const editable = canRecordWork(job, canUpdate);

  return (
    <Panel title={t('title')}>
      {queued && <Alert tone="info" title={t('queued')} />}
      {error && <Alert tone="error" title={error.message} />}
      {job.tasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="space-y-1">
          {job.tasks.map((task) => {
            const done = task.status === 'DONE';
            const Icon = done ? CheckSquare : Square;
            return (
              <li key={task.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={done}
                  disabled={!hydrated || !editable || busy}
                  onClick={() =>
                    void run(
                      t(done ? 'reopen' : 'complete', { title: task.title }),
                      'PATCH',
                      `/jobs/${job.id}/tasks/${task.id}`,
                      { status: done ? 'OPEN' : 'DONE' },
                    )
                  }
                  className="flex min-h-touch w-full items-center gap-3 rounded-md px-2 text-left text-sm hover:bg-muted disabled:cursor-default disabled:hover:bg-transparent"
                >
                  <Icon
                    aria-hidden
                    className={done ? 'size-5 text-success' : 'size-5 text-muted-foreground'}
                  />
                  <span className={done ? 'line-through text-muted-foreground' : ''}>
                    {task.title}
                  </span>
                  {!task.required && (
                    <span className="text-xs text-muted-foreground">{t('optional')}</span>
                  )}
                  {done && task.completedBy?.name && (
                    <span className="ml-auto text-xs text-muted-foreground">
                      {task.completedBy.name}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {canUpdate && mode === 'company' && EDITABLE.includes(job.status) && (
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!title.trim()) return;
            const res = await run(t('add'), 'POST', `/jobs/${job.id}/tasks`, {
              title: title.trim(),
            });
            if (res.ok) setTitle('');
          }}
        >
          <label htmlFor={inputId} className="sr-only">
            {t('newTask')}
          </label>
          <input
            id={inputId}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t('newTask')}
            maxLength={200}
            className="h-touch min-w-0 flex-1 rounded-xl border border-input bg-card px-3 text-base"
          />
          <Button type="submit" variant="outline" disabled={!hydrated || busy}>
            <Plus aria-hidden className="size-4" />
            {t('add')}
          </Button>
        </form>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Comments and reported problems
// ---------------------------------------------------------------------------

export function CommentsPanel({
  job: initial,
  comments: initialComments,
  mode,
  userId,
  timeZone,
}: {
  job: Job;
  comments: JobComment[];
  mode: 'staff' | 'company';
  userId: string;
  timeZone: string;
}) {
  const job = useJob(initial);
  const t = useTranslations('jobs.comments');
  const locale = useLocale();
  const hydrated = useHydrated();
  const { run, busy, error, queued } = useJobAction(job, mode, userId);
  const [comments, setComments] = useState(initialComments);
  const [body, setBody] = useState('');
  const fieldId = useId();

  async function send(kind: 'COMMENT' | 'ISSUE') {
    const text = body.trim();
    if (!text) return;
    const res = await run<JobComment[]>(
      t(kind === 'ISSUE' ? 'report' : 'add'),
      'POST',
      `/jobs/${job.id}/comments`,
      { body: text, kind },
    );
    if (res.ok) {
      setBody('');
      if (res.data) setComments(res.data);
    }
  }

  return (
    <Panel title={t('title')}>
      {queued && <Alert tone="info" title={t('queued')} />}
      {error && <Alert tone="error" title={error.message} />}
      {job.status !== 'ARCHIVED' && (
        <div className="space-y-2">
          <label htmlFor={fieldId} className="block text-sm font-medium">
            {t('label')}
          </label>
          <textarea
            id={fieldId}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            maxLength={4000}
            className="w-full rounded-xl border border-input bg-card px-3 py-2 text-base"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={!hydrated || busy || !body.trim()}
              onClick={() => void send('COMMENT')}
            >
              <MessageSquare aria-hidden className="size-4" />
              {t('add')}
            </Button>
            <Button
              variant="outline"
              disabled={!hydrated || busy || !body.trim()}
              onClick={() => void send('ISSUE')}
            >
              <TriangleAlert aria-hidden className="size-4" />
              {t('report')}
            </Button>
          </div>
        </div>
      )}
      {comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <ul className="space-y-3">
          {comments.map((c) => (
            <li
              key={c.id}
              className={
                c.kind === 'ISSUE'
                  ? 'rounded-md border-l-4 border-warning bg-warning/10 p-3 text-sm'
                  : 'rounded-md bg-muted/40 p-3 text-sm'
              }
            >
              {c.kind === 'ISSUE' && (
                <p className="text-xs font-semibold uppercase">{t('issue')}</p>
              )}
              <p className="whitespace-pre-wrap">{c.body}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {c.author?.name ?? t('someone')} ·{' '}
                <time dateTime={c.createdAt}>{formatWhen(c.createdAt, locale, timeZone)}</time>
              </p>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
