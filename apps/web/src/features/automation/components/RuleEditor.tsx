'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent } from 'react';
import {
  APPROVAL_POLICIES,
  AUTOMATION_FIELDS,
  AUTOMATION_LIMITS,
  AUTOMATION_OPERATORS,
  AUTOMATION_PLACEHOLDERS,
  AUTOMATION_RECIPIENTS,
  AUTOMATION_TRIGGERS,
  AUTOMATION_TRIGGER_KEYS,
  CUSTOMER_REQUEST_KINDS,
  CUSTOMER_TYPES,
  INVOICE_STATUSES_ALL,
  JOB_ONLY_ACTIONS,
  JOB_PRIORITIES,
  JOB_STATUSES,
  QUOTE_STATUSES_ALL,
  type AutomationAction,
  type AutomationCondition,
  type AutomationOperator,
  type AutomationTrigger,
} from '@workproof/shared';
import { Alert } from '@/components/shared/Alert';
import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { ApiError, api } from '@/lib/api-client';
import type { CustomFieldDef } from '@/features/custom-fields/types';
import type { AutomationRule, DryRun, Option } from '../types';

const control = 'h-touch w-full rounded-xl border border-input bg-card px-3 text-base';
const area = 'w-full rounded-xl border border-input bg-card px-3 py-2 text-base';

/** Values a condition can be compared with, offered as suggestions. */
const SUGGESTIONS: Record<string, readonly string[]> = {
  'job.status': JOB_STATUSES,
  'job.priority': JOB_PRIORITIES,
  'job.approvalPolicy': APPROVAL_POLICIES,
  'job.billable': ['true', 'false'],
  'invoice.status': INVOICE_STATUSES_ALL,
  'quote.status': QUOTE_STATUSES_ALL,
  'customer.customerType': CUSTOMER_TYPES,
  'customer.status': ['ACTIVE', 'INACTIVE'],
  'customer.requestKind': CUSTOMER_REQUEST_KINDS,
};
const NUMERIC = new Set(['invoice.total', 'invoice.balanceDue', 'quote.total']);

const blankAction = (type: AutomationAction['type']): AutomationAction => {
  switch (type) {
    case 'notify':
      return { type, to: 'managers', message: '' };
    case 'set_priority':
      return { type, priority: 'HIGH' };
    case 'add_task':
      return { type, title: '', required: false };
    case 'email_customer':
      return { type, subject: '', message: '' };
  }
};

export interface RuleDraft {
  name: string;
  trigger: AutomationTrigger;
  conditions: AutomationCondition[];
  actions: AutomationAction[];
  enabled: boolean;
}

/**
 * Builds one rule (spec §17): a trigger, up to five conditions and up to five
 * actions from fixed lists. "Test" runs it against a real record without
 * changing or sending anything.
 */
export function RuleEditor({
  rule,
  roles,
  people,
  customFields,
  onSaved,
  onCancel,
}: {
  rule: AutomationRule | null;
  roles: Option[];
  people: Option[];
  customFields: CustomFieldDef[];
  onSaved: (r: AutomationRule) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('automation');
  const tj = useTranslations('jobs');
  const id = useId();
  const [draft, setDraft] = useState<RuleDraft>(
    rule
      ? {
          name: rule.name,
          trigger: rule.trigger,
          conditions: rule.conditions,
          actions: rule.actions,
          enabled: rule.enabled,
        }
      : {
          name: '',
          trigger: 'job.submitted',
          conditions: [],
          actions: [blankAction('notify')],
          enabled: true,
        },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dry, setDry] = useState<DryRun | null>(null);

  const entity = AUTOMATION_TRIGGERS[draft.trigger];
  const fields: { value: string; label: string }[] = [
    ...(AUTOMATION_FIELDS[entity] as readonly string[]).map((f) => ({
      value: f,
      label: t(`field.${f}`),
    })),
    ...(entity === 'job' || entity === 'customer'
      ? customFields
          .filter((f) => f.entity === entity.toUpperCase() && !f.archived)
          .map((f) => ({ value: `custom.${f.key}`, label: f.label }))
      : []),
  ];
  const suggestionsFor = (field: string) => {
    if (field.startsWith('custom.')) {
      const def = customFields.find((f) => `custom.${f.key}` === field);
      return def?.fieldType === 'SELECT'
        ? def.options
        : def?.fieldType === 'BOOLEAN'
          ? ['true', 'false']
          : [];
    }
    return SUGGESTIONS[`${entity}.${field}`] ?? [];
  };
  const isNumeric = (field: string) =>
    NUMERIC.has(`${entity}.${field}`) ||
    customFields.some((f) => `custom.${f.key}` === field && f.fieldType === 'NUMBER');

  const setCondition = (i: number, c: Partial<AutomationCondition>) =>
    setDraft((d) => ({
      ...d,
      conditions: d.conditions.map((x, j) =>
        j === i ? ({ ...x, ...c } as AutomationCondition) : x,
      ),
    }));
  const setAction = (i: number, a: AutomationAction) =>
    setDraft((d) => ({ ...d, actions: d.actions.map((x, j) => (j === i ? a : x)) }));

  /** Conditions and actions that do not fit a new trigger are dropped. */
  function changeTrigger(trigger: AutomationTrigger) {
    const next = AUTOMATION_TRIGGERS[trigger];
    const allowed = AUTOMATION_FIELDS[next] as readonly string[];
    setDry(null);
    setDraft((d) => ({
      ...d,
      trigger,
      conditions: d.conditions.filter((c) =>
        c.field.startsWith('custom.') ? next === entity : allowed.includes(c.field),
      ),
      actions:
        next === 'job'
          ? d.actions
          : d.actions.filter((a) => !JOB_ONLY_ACTIONS.includes(a.type)).length
            ? d.actions.filter((a) => !JOB_ONLY_ACTIONS.includes(a.type))
            : [blankAction('notify')],
    }));
  }

  /** What the API gets: numbers as numbers, no value for "is set" checks. */
  function payload() {
    return {
      ...draft,
      name: draft.name.trim(),
      conditions: draft.conditions.map((c) =>
        c.operator === 'is_set' || c.operator === 'is_not_set'
          ? { field: c.field, operator: c.operator }
          : {
              ...c,
              value:
                (c.operator === 'greater_than' ||
                  c.operator === 'less_than' ||
                  isNumeric(c.field)) &&
                c.value !== '' &&
                Number.isFinite(Number(c.value))
                  ? Number(c.value)
                  : String(c.value ?? ''),
            },
      ),
    };
  }

  async function call<T>(fn: () => Promise<T>) {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('error'));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const saved = await call(() =>
      rule
        ? api.patch<AutomationRule>(`/automations/${rule.id}`, payload())
        : api.post<AutomationRule>('/automations', payload()),
    );
    if (saved) onSaved(saved);
  }

  async function test() {
    const r = await call(() => api.post<DryRun>('/automations/test', { rule: payload() }));
    if (r) setDry(r);
  }

  return (
    <Form onSubmit={onSubmit} className="space-y-5 rounded-xl border bg-card shadow-card p-4">
      <h2 className="text-base font-semibold">
        {rule ? t('editTitle', { name: rule.name }) : t('addTitle')}
      </h2>
      {error && <Alert tone="error" title={error} />}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={`${id}-name`} className="text-sm font-medium">
            {t('name')}
          </label>
          <input
            id={`${id}-name`}
            required
            maxLength={100}
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            className={control}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${id}-trigger`} className="text-sm font-medium">
            {t('when')}
          </label>
          <select
            id={`${id}-trigger`}
            value={draft.trigger}
            onChange={(e) => changeTrigger(e.target.value as AutomationTrigger)}
            className={control}
          >
            {AUTOMATION_TRIGGER_KEYS.map((k) => (
              <option key={k} value={k}>
                {t(`trigger.${k}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">{t('conditionsTitle')}</legend>
        <p className="text-xs text-muted-foreground">{t('conditionsHint')}</p>
        {draft.conditions.map((c, i) => {
          const noValue = c.operator === 'is_set' || c.operator === 'is_not_set';
          const listId = `${id}-values-${i}`;
          return (
            <div
              key={i}
              className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_1fr_1fr_auto]"
            >
              <select
                aria-label={t('conditionField', { n: i + 1 })}
                value={c.field}
                onChange={(e) => setCondition(i, { field: e.target.value, value: '' })}
                className={control}
              >
                {fields.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
              <select
                aria-label={t('conditionOperator', { n: i + 1 })}
                value={c.operator}
                onChange={(e) =>
                  setCondition(i, { operator: e.target.value as AutomationOperator })
                }
                className={control}
              >
                {AUTOMATION_OPERATORS.map((o) => (
                  <option key={o} value={o}>
                    {t(`operator.${o}`)}
                  </option>
                ))}
              </select>
              {noValue ? (
                <span />
              ) : (
                <>
                  <input
                    aria-label={t('conditionValue', { n: i + 1 })}
                    list={listId}
                    required
                    maxLength={200}
                    value={String(c.value ?? '')}
                    onChange={(e) => setCondition(i, { value: e.target.value })}
                    className={control}
                  />
                  <datalist id={listId}>
                    {suggestionsFor(c.field).map((v) => (
                      <option key={v} value={v} />
                    ))}
                  </datalist>
                </>
              )}
              <Button
                size="icon"
                variant="ghost"
                aria-label={t('removeCondition', { n: i + 1 })}
                onClick={() =>
                  setDraft((d) => ({ ...d, conditions: d.conditions.filter((_, j) => j !== i) }))
                }
              >
                <Trash2 aria-hidden className="size-4" />
              </Button>
            </div>
          );
        })}
        {draft.conditions.length < AUTOMATION_LIMITS.conditionsPerRule && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setDraft((d) => ({
                ...d,
                conditions: [
                  ...d.conditions,
                  { field: fields[0]?.value ?? 'status', operator: 'equals', value: '' },
                ],
              }))
            }
          >
            <Plus aria-hidden className="size-4" />
            {t('addCondition')}
          </Button>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">{t('actionsTitle')}</legend>
        <p className="text-xs text-muted-foreground">
          {t('placeholdersHint', { list: AUTOMATION_PLACEHOLDERS.join(' ') })}
        </p>
        {draft.actions.map((a, i) => (
          <div key={i} className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center gap-2">
              <select
                aria-label={t('actionType', { n: i + 1 })}
                value={a.type}
                onChange={(e) =>
                  setAction(i, blankAction(e.target.value as AutomationAction['type']))
                }
                className={control}
              >
                {(['notify', 'set_priority', 'add_task', 'email_customer'] as const)
                  .filter((x) => entity === 'job' || !JOB_ONLY_ACTIONS.includes(x))
                  .map((x) => (
                    <option key={x} value={x}>
                      {t(`action.${x}`)}
                    </option>
                  ))}
              </select>
              {draft.actions.length > 1 && (
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={t('removeAction', { n: i + 1 })}
                  onClick={() =>
                    setDraft((d) => ({ ...d, actions: d.actions.filter((_, j) => j !== i) }))
                  }
                >
                  <Trash2 aria-hidden className="size-4" />
                </Button>
              )}
            </div>
            {a.type === 'notify' && (
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  aria-label={t('notifyWho', { n: i + 1 })}
                  value={a.to}
                  onChange={(e) =>
                    setAction(i, {
                      type: 'notify',
                      to: e.target.value as (typeof AUTOMATION_RECIPIENTS)[number],
                      message: a.message,
                    })
                  }
                  className={control}
                >
                  {AUTOMATION_RECIPIENTS.filter((r) => entity === 'job' || r !== 'assignees').map(
                    (r) => (
                      <option key={r} value={r}>
                        {t(`recipient.${r}`)}
                      </option>
                    ),
                  )}
                </select>
                {a.to === 'role' && (
                  <select
                    aria-label={t('chooseRole')}
                    required
                    value={a.roleId ?? ''}
                    onChange={(e) => setAction(i, { ...a, roleId: e.target.value })}
                    className={control}
                  >
                    <option value="">{t('chooseRole')}</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                )}
                {a.to === 'user' && (
                  <select
                    aria-label={t('choosePerson')}
                    required
                    value={a.userId ?? ''}
                    onChange={(e) => setAction(i, { ...a, userId: e.target.value })}
                    className={control}
                  >
                    <option value="">{t('choosePerson')}</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
                <textarea
                  aria-label={t('message', { n: i + 1 })}
                  placeholder={t('message', { n: i + 1 })}
                  required
                  maxLength={500}
                  rows={2}
                  value={a.message}
                  onChange={(e) => setAction(i, { ...a, message: e.target.value })}
                  className={`${area} sm:col-span-2`}
                />
              </div>
            )}
            {a.type === 'set_priority' && (
              <select
                aria-label={t('priority')}
                value={a.priority}
                onChange={(e) =>
                  setAction(i, {
                    type: 'set_priority',
                    priority: e.target.value as typeof a.priority,
                  })
                }
                className={control}
              >
                {JOB_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {tj(`priority.${p}`)}
                  </option>
                ))}
              </select>
            )}
            {a.type === 'add_task' && (
              <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                <input
                  aria-label={t('taskTitle')}
                  placeholder={t('taskTitle')}
                  required
                  maxLength={200}
                  value={a.title}
                  onChange={(e) => setAction(i, { ...a, title: e.target.value })}
                  className={control}
                />
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={a.required}
                    onChange={(e) => setAction(i, { ...a, required: e.target.checked })}
                  />
                  {t('taskRequired')}
                </label>
              </div>
            )}
            {a.type === 'email_customer' && (
              <div className="space-y-2">
                <input
                  aria-label={t('emailSubject')}
                  placeholder={t('emailSubject')}
                  required
                  maxLength={150}
                  value={a.subject}
                  onChange={(e) => setAction(i, { ...a, subject: e.target.value })}
                  className={control}
                />
                <textarea
                  aria-label={t('emailMessage')}
                  placeholder={t('emailMessage')}
                  required
                  maxLength={2000}
                  rows={3}
                  value={a.message}
                  onChange={(e) => setAction(i, { ...a, message: e.target.value })}
                  className={area}
                />
              </div>
            )}
          </div>
        ))}
        {draft.actions.length < AUTOMATION_LIMITS.actionsPerRule && (
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setDraft((d) => ({ ...d, actions: [...d.actions, blankAction('notify')] }))
            }
          >
            <Plus aria-hidden className="size-4" />
            {t('addAction')}
          </Button>
        )}
      </fieldset>

      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          className="size-5"
          checked={draft.enabled}
          onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
        />
        {t('enabled')}
      </label>

      {dry && <DryRunResult result={dry} />}

      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          {t('save')}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => void test()}>
          {t('test')}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </Form>
  );
}

function DryRunResult({ result }: { result: DryRun }) {
  const t = useTranslations('automation');
  if (!result.record) return <Alert tone="info" title={t('dry.noRecord')} />;
  return (
    <div className="space-y-2 rounded-lg border border-primary/30 bg-accent/40 p-3 text-sm">
      <p className="font-semibold">
        {result.matched
          ? t('dry.matched', { record: result.record.label })
          : t('dry.notMatched', { record: result.record.label })}
      </p>
      {result.conditions.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5">
          {result.conditions.map((c, i) => (
            <li key={i}>
              {c.passed ? '✓' : '✗'} {c.field} {t(`operator.${c.operator}`)} {String(c.value ?? '')}{' '}
              <span className="text-muted-foreground">
                ({t('dry.actual', { value: c.actual === null ? '—' : String(c.actual) })})
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="font-medium">{result.matched ? t('dry.wouldDo') : t('dry.wouldSkip')}</p>
      <ul className="list-disc space-y-0.5 pl-5">
        {result.actions.map((a, i) => (
          <li key={i}>
            {a.description}
            {a.recipients !== null ? ` (${t('dry.people', { count: a.recipients })})` : ''}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">{t('dry.nothingChanged')}</p>
    </div>
  );
}
