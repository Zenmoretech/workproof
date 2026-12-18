import { prisma, withTenant, type Prisma, type TenantTx } from '@workproof/db';
import {
  AUTOMATION_LIMITS,
  AUTOMATION_TRIGGERS,
  formatJobNumber,
  type AutomationAction,
  type AutomationCondition,
  type AutomationEntity,
  type AutomationTrigger,
} from '@workproof/shared';
import { email as mailer } from '../../adapters/email/provider';
import { recordActivity } from '../../common/events/activity';
import { taskFailed } from '../../common/error-reporting';
import { activeMembersWith } from '../../common/members';
import { companyModules } from '../../common/middleware/require-module';
import { deliverNotifications, queueNotifications } from '../notifications/notifications.service';

/**
 * The automation runner (spec §17 automation rule model). For each event in the
 * outbox it finds the company's switched-on rules for that trigger, checks their
 * conditions against the record as it is now, and runs their actions one by one.
 *
 * Safety rules:
 * - (rule, event) is unique: an event never runs the same rule twice (dedupe).
 * - Changes made by a rule never start rules (no loops), and each rule has at
 *   most five actions and a daily run cap.
 * - A failed action is tried again later, up to three attempts; actions that
 *   already worked are not repeated.
 * - Actions come from a fixed list. No code and no outgoing web requests.
 */

/** What a rule looks at: facts for conditions, and details for actions and messages. */
export interface Subject {
  entity: AutomationEntity;
  id: string;
  label: string;
  facts: Record<string, unknown>;
  custom: Record<string, unknown>;
  jobId: string | null;
  jobNumber: number | null;
  jobTitle: string | null;
  branchId: string | null;
  assigneeIds: string[];
  customerId: string | null;
  customerName: string | null;
  customerEmail: string | null;
  invoiceNumber: number | null;
  quoteNumber: number | null;
}

const money = (d: Prisma.Decimal | null | undefined) => (d == null ? null : Number(d));

/** Loads the record a rule is about, as it is now. Null when it no longer exists. */
export async function loadSubject(
  tx: TenantTx,
  entity: AutomationEntity,
  id: string,
  extra: Record<string, unknown> = {},
): Promise<Subject | null> {
  const base = {
    jobId: null,
    jobNumber: null,
    jobTitle: null,
    branchId: null,
    assigneeIds: [] as string[],
    invoiceNumber: null,
    quoteNumber: null,
  };
  const customerOf = (c: { name: string; email: string | null; anonymizedAt: Date | null }) => ({
    customerName: c.name,
    customerEmail: c.anonymizedAt ? null : c.email,
  });
  switch (entity) {
    case 'job': {
      const j = await tx.job.findUnique({
        where: { id },
        include: {
          customer: true,
          jobType: { select: { name: true } },
          branch: { select: { name: true } },
          assignments: { where: { assignmentStatus: { not: 'REMOVED' } } },
        },
      });
      if (!j) return null;
      return {
        ...base,
        entity,
        id,
        label: `${formatJobNumber(j.jobNumber)} ${j.title}`,
        facts: {
          status: j.status,
          priority: j.priority,
          jobType: j.jobType?.name ?? null,
          branch: j.branch?.name ?? null,
          customer: j.customer.name,
          title: j.title,
          billable: j.billable,
          approvalPolicy: j.approvalPolicy,
        },
        custom: (j.customFields ?? {}) as Record<string, unknown>,
        jobId: j.id,
        jobNumber: j.jobNumber,
        jobTitle: j.title,
        branchId: j.branchId,
        assigneeIds: j.assignments.map((a) => a.userId),
        customerId: j.customerId,
        ...customerOf(j.customer),
      };
    }
    case 'invoice': {
      const i = await tx.invoice.findUnique({ where: { id }, include: { customer: true } });
      if (!i) return null;
      return {
        ...base,
        entity,
        id,
        label: i.invoiceNumber ? `INV-${i.invoiceNumber}` : 'Draft invoice',
        facts: {
          status: i.status,
          total: money(i.total),
          balanceDue: money(i.balanceDue),
          customer: i.customer.name,
        },
        custom: {},
        jobId: i.jobId,
        customerId: i.customerId,
        invoiceNumber: i.invoiceNumber,
        ...customerOf(i.customer),
      };
    }
    case 'quote': {
      const q = await tx.quote.findUnique({ where: { id }, include: { customer: true } });
      if (!q) return null;
      return {
        ...base,
        entity,
        id,
        label: `Q-${q.quoteNumber}`,
        facts: { status: q.status, total: money(q.total), customer: q.customer.name },
        custom: {},
        customerId: q.customerId,
        quoteNumber: q.quoteNumber,
        ...customerOf(q.customer),
      };
    }
    case 'customer': {
      const c = await tx.customer.findUnique({ where: { id } });
      if (!c) return null;
      return {
        ...base,
        entity,
        id,
        label: c.name,
        facts: {
          customerType: c.customerType,
          name: c.name,
          status: c.status,
          requestKind: typeof extra.kind === 'string' ? extra.kind : null,
        },
        custom: (c.customFields ?? {}) as Record<string, unknown>,
        customerId: c.id,
        ...customerOf(c),
      };
    }
  }
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === '';
const text = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : String(v));

/** One condition against the record. Text compares without regard to case. */
export function testCondition(c: AutomationCondition, s: Subject) {
  const actual = c.field.startsWith('custom.') ? s.custom[c.field.slice(7)] : s.facts[c.field];
  let passed: boolean;
  switch (c.operator) {
    case 'is_set':
      passed = !isEmpty(actual);
      break;
    case 'is_not_set':
      passed = isEmpty(actual);
      break;
    case 'equals':
      passed = !isEmpty(actual) && text(actual) === text(c.value);
      break;
    case 'not_equals':
      passed = isEmpty(actual) || text(actual) !== text(c.value);
      break;
    case 'contains':
      passed = !isEmpty(actual) && text(actual).includes(text(c.value));
      break;
    case 'greater_than':
    case 'less_than': {
      const a = typeof actual === 'number' ? actual : Number(actual);
      const b = typeof c.value === 'number' ? c.value : Number(c.value);
      passed =
        !isEmpty(actual) &&
        Number.isFinite(a) &&
        Number.isFinite(b) &&
        (c.operator === 'greater_than' ? a > b : a < b);
      break;
    }
  }
  return { ...c, actual: actual ?? null, passed };
}

/** Fills the allowed {{placeholders}} in a message; anything else is left as written. */
export function render(template: string, s: Subject, company: string) {
  const values: Record<string, string> = {
    'company.name': company,
    'customer.name': s.customerName ?? '',
    'job.number': s.jobNumber ? formatJobNumber(s.jobNumber) : '',
    'job.title': s.jobTitle ?? '',
    'invoice.number': s.invoiceNumber ? `INV-${s.invoiceNumber}` : '',
    'quote.number': s.quoteNumber ? `Q-${s.quoteNumber}` : '',
  };
  return template.replace(/\{\{\s*([a-z]+\.[a-z]+)\s*\}\}/g, (all, key: string) =>
    key in values ? values[key]! : all,
  );
}

/** Who a "notify" action reaches. */
export async function recipientsFor(
  tx: TenantTx,
  tenantId: string,
  a: Extract<AutomationAction, { type: 'notify' }>,
  s: Subject,
) {
  switch (a.to) {
    case 'assignees':
      return s.assigneeIds;
    case 'managers':
      return activeMembersWith(
        tenantId,
        s.entity === 'job' ? ['job.assign', 'job.close'] : ['company.update'],
        s.branchId,
        tx,
      );
    case 'role':
      return (
        await tx.membership.findMany({
          where: { tenantId, roleId: a.roleId, status: 'ACTIVE' },
          select: { userId: true },
        })
      ).map((m) => m.userId);
    case 'user':
      return (
        await tx.membership.findMany({
          where: { tenantId, userId: a.userId, status: 'ACTIVE' },
          select: { userId: true },
        })
      ).map((m) => m.userId);
  }
}

/** A plain description of what an action would do, for the dry run and the history. */
export function describe(a: AutomationAction, s: Subject | null, company: string) {
  const fill = (t: string) => (s ? render(t, s, company) : t);
  switch (a.type) {
    case 'notify':
      return `Notify ${a.to}: "${fill(a.message)}"`;
    case 'set_priority':
      return `Set the job's priority to ${a.priority}`;
    case 'add_task':
      return `Add the task "${a.title}"${a.required ? ' (required)' : ''}`;
    case 'email_customer':
      return s && !s.customerEmail
        ? 'Email the customer: skipped, the customer has no email address'
        : `Email the customer: "${fill(a.subject)}"`;
  }
}

export interface ActionResult {
  index: number;
  type: AutomationAction['type'];
  ok: boolean;
  detail: string;
}

interface RunInput {
  tenantId: string;
  company: string;
  rule: { id: string; name: string };
  runId: string;
  subject: Subject;
}

/** Runs one action. Each runs in its own transaction, so one failure keeps the others. */
async function runAction(r: RunInput, a: AutomationAction, index: number): Promise<ActionResult> {
  const { tenantId, subject: s } = r;
  const audit = (tx: TenantTx, action: string, after: object) =>
    recordActivity(tx, {
      tenantId,
      actorId: null,
      source: 'system',
      entityType: 'job',
      entityId: s.jobId!,
      action,
      after: after as Prisma.InputJsonObject,
      metadata: { automationRuleId: r.rule.id, automationRule: r.rule.name },
      fromAutomation: true,
    });
  switch (a.type) {
    case 'notify': {
      const ids = await withTenant(tenantId, async (tx) => {
        const userIds = await recipientsFor(tx, tenantId, a, s);
        return {
          count: userIds.length,
          queued: await queueNotifications(tx, {
            tenantId,
            eventType: 'automation.notice',
            userIds,
            payload: {
              jobId: s.jobId ?? undefined,
              jobNumber: s.jobNumber ?? undefined,
              title: s.jobTitle ?? undefined,
              reason: render(a.message, s, r.company),
              actorName: r.rule.name,
              link:
                s.entity === 'customer'
                  ? `/app/customers/${s.id}`
                  : s.entity === 'invoice'
                    ? `/app/invoices/${s.id}`
                    : s.entity === 'quote'
                      ? `/app/quotes/${s.id}`
                      : null,
            },
            dedupeKey: `automation:${r.runId}:${index}`,
          }),
        };
      });
      await deliverNotifications(tenantId, ids.queued);
      return { index, type: a.type, ok: true, detail: `Notified ${ids.count} people` };
    }
    case 'set_priority': {
      const changed = await withTenant(tenantId, async (tx) => {
        const { count } = await tx.job.updateMany({
          where: { id: s.jobId!, priority: { not: a.priority } },
          data: { priority: a.priority, version: { increment: 1 } },
        });
        if (count) await audit(tx, 'job.updated', { fields: ['priority'], priority: a.priority });
        return count > 0;
      });
      return {
        index,
        type: a.type,
        ok: true,
        detail: changed ? `Priority set to ${a.priority}` : `Priority was already ${a.priority}`,
      };
    }
    case 'add_task': {
      await withTenant(tenantId, async (tx) => {
        const last = await tx.jobTask.findFirst({
          where: { jobId: s.jobId! },
          orderBy: { sortOrder: 'desc' },
          select: { sortOrder: true },
        });
        const task = await tx.jobTask.create({
          data: {
            tenantId,
            jobId: s.jobId!,
            title: a.title,
            required: a.required,
            sortOrder: (last?.sortOrder ?? -1) + 1,
          },
        });
        await audit(tx, 'job.task_added', { taskId: task.id });
      });
      return { index, type: a.type, ok: true, detail: `Task added: ${a.title}` };
    }
    case 'email_customer': {
      if (!s.customerEmail) {
        return { index, type: a.type, ok: true, detail: 'Skipped: the customer has no email' };
      }
      await mailer.send({
        to: s.customerEmail,
        subject: render(a.subject, s, r.company),
        text: `${render(a.message, s, r.company)}\n\n${r.company}`,
      });
      return { index, type: a.type, ok: true, detail: 'Email sent to the customer' };
    }
  }
}

type RuleRow = Prisma.AutomationRuleGetPayload<object>;

/**
 * Runs (or continues) one rule's actions for one run. Results of earlier attempts
 * are kept: actions that worked are skipped, the first failure stops the run and
 * schedules another attempt.
 */
async function execute(
  tenantId: string,
  company: string,
  rule: RuleRow,
  run: { id: string; attempts: number; results: ActionResult[] },
  subject: Subject,
) {
  const actions = rule.actions as AutomationAction[];
  const results = [...run.results];
  let error: string | null = null;
  for (const [index, action] of actions.entries()) {
    if (results.some((x) => x.index === index && x.ok)) continue;
    try {
      const res = await runAction(
        { tenantId, company, rule, runId: run.id, subject },
        action,
        index,
      );
      results.push(res);
    } catch (err) {
      error = (err as Error).message.slice(0, 500);
      results.push({ index, type: action.type, ok: false, detail: error });
      break;
    }
  }
  const finalResults = results
    .filter((x, i, all) => all.findLastIndex((y) => y.index === x.index) === i)
    .sort((a, b) => a.index - b.index);
  const giveUp = run.attempts >= AUTOMATION_LIMITS.attempts;
  await withTenant(tenantId, (tx) =>
    tx.automationRun.update({
      where: { id: run.id },
      data: {
        status: error ? 'FAILED' : 'SUCCEEDED',
        error,
        results: finalResults as unknown as Prisma.InputJsonArray,
        // 5, then 10 minutes between attempts.
        nextAttemptAt: error && !giveUp ? new Date(Date.now() + run.attempts * 5 * 60_000) : null,
      },
    }),
  );
}

async function companyName(tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
  return t?.name ?? 'WorkProof';
}

interface OutboxPayload {
  entityType?: string;
  entityId?: string;
  after?: Record<string, unknown>;
}

/** Handles one outbox event: every matching rule gets at most one run. */
async function handleEvent(ev: {
  id: string;
  tenantId: string;
  eventType: string;
  payload: unknown;
}) {
  const trigger = ev.eventType as AutomationTrigger;
  const entity = AUTOMATION_TRIGGERS[trigger];
  const p = (ev.payload ?? {}) as OutboxPayload;
  if (!entity || !p.entityId || p.entityType !== entity) return;

  const modules = await companyModules(ev.tenantId);
  if (modules && !modules.includes('automation')) return;

  const company = await companyName(ev.tenantId);
  const since = new Date(Date.now() - 24 * 60 * 60_000);
  const work = await withTenant(ev.tenantId, async (tx) => {
    const rules = await tx.automationRule.findMany({
      where: { trigger, enabled: true },
      orderBy: { createdAt: 'asc' },
    });
    if (rules.length === 0) return [];
    const subject = await loadSubject(tx, entity, p.entityId!, p.after ?? {});
    const todo: { rule: RuleRow; runId: string; subject: Subject }[] = [];
    for (const rule of rules) {
      const exists = await tx.automationRun.findUnique({
        where: { ruleId_eventId: { ruleId: rule.id, eventId: ev.id } },
        select: { id: true },
      });
      if (exists) continue;
      const base = {
        tenantId: ev.tenantId,
        ruleId: rule.id,
        eventId: ev.id,
        trigger,
        entityType: entity,
        entityId: p.entityId!,
      };
      const recent = await tx.automationRun.count({
        where: { ruleId: rule.id, createdAt: { gte: since }, status: { not: 'SKIPPED' } },
      });
      const checks = subject
        ? (rule.conditions as AutomationCondition[]).map((c) => testCondition(c, subject))
        : [];
      const skip = !subject
        ? 'The record no longer exists'
        : recent >= AUTOMATION_LIMITS.runsPerRulePerDay
          ? `Daily limit of ${AUTOMATION_LIMITS.runsPerRulePerDay} runs reached`
          : checks.some((c) => !c.passed)
            ? 'Conditions not met'
            : null;
      const run = await tx.automationRun.create({
        data: {
          ...base,
          status: skip ? 'SKIPPED' : 'FAILED',
          error: skip,
          attempts: skip ? 0 : 1,
          // If this server stops mid-run, the retry picks the run up later.
          nextAttemptAt: skip ? null : new Date(Date.now() + 5 * 60_000),
          results: (skip ? checks : []) as unknown as Prisma.InputJsonArray,
        },
      });
      if (skip) continue;
      await tx.automationRule.update({
        where: { id: rule.id },
        data: { runCount: { increment: 1 }, lastRunAt: new Date() },
      });
      todo.push({ rule, runId: run.id, subject: subject! });
    }
    return todo;
  });
  for (const w of work) {
    await execute(
      ev.tenantId,
      company,
      w.rule,
      { id: w.runId, attempts: 1, results: [] },
      w.subject,
    );
  }
}

/** Failed runs whose wait is over get another attempt. */
async function retryFailedRuns(tenantId: string, now: Date) {
  const runs = await withTenant(tenantId, (tx) =>
    tx.automationRun.findMany({
      where: {
        status: 'FAILED',
        nextAttemptAt: { lte: now },
        attempts: { lt: AUTOMATION_LIMITS.attempts },
      },
      include: { rule: true },
      take: 20,
    }),
  );
  if (runs.length === 0) return;
  const company = await companyName(tenantId);
  for (const run of runs) {
    // Claim it so two servers never retry the same run.
    const claimed = await withTenant(tenantId, async (tx) => {
      const { count } = await tx.automationRun.updateMany({
        where: { id: run.id, nextAttemptAt: run.nextAttemptAt },
        data: { attempts: { increment: 1 }, nextAttemptAt: null },
      });
      if (count === 0) return null;
      return loadSubject(tx, run.entityType as AutomationEntity, run.entityId);
    });
    if (!claimed) continue;
    if (!run.rule.enabled) {
      await withTenant(tenantId, (tx) =>
        tx.automationRun.update({
          where: { id: run.id },
          data: { status: 'SKIPPED', error: 'The rule was switched off' },
        }),
      );
      continue;
    }
    await execute(
      tenantId,
      company,
      run.rule,
      {
        id: run.id,
        attempts: run.attempts + 1,
        results: run.results as unknown as ActionResult[],
      },
      claimed,
    );
  }
}

let running = false;

/**
 * Processes waiting automation events, then retries failed runs. Safe to run on
 * several servers at once: each event is claimed before it is handled.
 */
export async function runAutomations(opts: { now?: Date; tenantIds?: string[] } = {}) {
  if (running) return;
  running = true;
  const now = opts.now ?? new Date();
  try {
    const events = await prisma.outboxEvent.findMany({
      where: {
        processedAt: null,
        availableAt: { lte: now },
        tenantId: opts.tenantIds ? { in: opts.tenantIds } : { not: null },
      },
      orderBy: { createdAt: 'asc' },
      take: 100,
    });
    const tenants = new Set<string>(opts.tenantIds ?? []);
    for (const ev of events) {
      tenants.add(ev.tenantId!);
      const { count } = await prisma.outboxEvent.updateMany({
        where: { id: ev.id, processedAt: null, availableAt: ev.availableAt },
        data: { availableAt: new Date(now.getTime() + 2 * 60_000), attempts: { increment: 1 } },
      });
      if (count === 0) continue;
      try {
        await handleEvent({ ...ev, tenantId: ev.tenantId! });
        await prisma.outboxEvent.update({
          where: { id: ev.id },
          data: { processedAt: new Date(), lastError: null },
        });
      } catch (err) {
        const message = (err as Error).message.slice(0, 500);
        taskFailed('automation-event', err, { eventId: ev.id }, 'automation event failed');
        await prisma.outboxEvent.update({
          where: { id: ev.id },
          // Five tries, then it is set aside with its error for a developer to look at.
          data: {
            lastError: message,
            ...(ev.attempts + 1 >= 5 ? { processedAt: new Date() } : {}),
          },
        });
      }
    }
    for (const tenantId of tenants) await retryFailedRuns(tenantId, now);
  } finally {
    running = false;
  }
}

/** Retries for companies without new events: run by the periodic sweep. */
export async function retryAutomations(tenantId: string, now = new Date()) {
  await retryFailedRuns(tenantId, now);
  // Keep 90 days of run history.
  await withTenant(tenantId, (tx) =>
    tx.automationRun.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - 90 * 86_400_000) } },
    }),
  );
}

/** Checks for new automation events every few seconds in the API process (not in tests). */
export function startAutomations(everyMs = 15_000) {
  const timer = setInterval(() => void runAutomations(), everyMs);
  timer.unref();
  return timer;
}
