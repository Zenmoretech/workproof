import { prisma, withTenant, type Prisma, type TenantTx } from '@workproof/db';
import {
  AUTOMATION_LIMITS,
  AUTOMATION_TRIGGERS,
  automationRuleSchema,
  type AutomationAction,
  type AutomationCondition,
  type AutomationEntity,
  type AutomationRuleInput,
  type AutomationRuleUpdateInput,
  type AutomationTestInput,
} from '@workproof/shared';
import { AppError } from '../../common/errors/app-error';
import { recordActivity } from '../../common/events/activity';
import type { AuthContext } from '../../types/express';
import { describe, loadSubject, recipientsFor, testCondition } from './automation.engine';

type Ctx = { auth: AuthContext; requestId: string };
type RuleRow = Prisma.AutomationRuleGetPayload<object>;

export function toRuleDto(r: RuleRow) {
  return {
    id: r.id,
    name: r.name,
    trigger: r.trigger,
    conditions: r.conditions as AutomationCondition[],
    actions: r.actions as AutomationAction[],
    enabled: r.enabled,
    runCount: r.runCount,
    lastRunAt: r.lastRunAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

async function loadRule(tx: TenantTx, id: string) {
  const r = await tx.automationRule.findUnique({ where: { id } });
  if (!r) throw AppError.notFound('Rule');
  return r;
}

/** Roles and people named in actions must belong to this company. */
async function assertTargets(tx: TenantTx, tenantId: string, actions: AutomationAction[]) {
  for (const a of actions) {
    if (a.type !== 'notify') continue;
    if (a.to === 'role') {
      const role = await tx.role.findFirst({
        where: { id: a.roleId, OR: [{ tenantId }, { tenantId: null }] },
        select: { id: true },
      });
      if (!role) {
        throw new AppError('VALIDATION_ERROR', 'Choose one of your roles.', [
          { field: 'actions', issue: 'role_invalid' },
        ]);
      }
    }
    if (a.to === 'user') {
      const m = await tx.membership.findFirst({
        where: { tenantId, userId: a.userId },
        select: { id: true },
      });
      if (!m) {
        throw new AppError('VALIDATION_ERROR', 'Choose someone in your team.', [
          { field: 'actions', issue: 'user_invalid' },
        ]);
      }
    }
  }
}

function audit(tx: TenantTx, ctx: Ctx, id: string, action: string, after?: object) {
  return recordActivity(tx, {
    tenantId: ctx.auth.tenantId,
    actorId: ctx.auth.userId,
    entityType: 'automation_rule',
    entityId: id,
    action,
    after: after as Prisma.InputJsonObject | undefined,
    requestId: ctx.requestId,
  });
}

export function list(auth: AuthContext) {
  return withTenant(auth.tenantId, async (tx) =>
    (await tx.automationRule.findMany({ orderBy: { createdAt: 'asc' } })).map(toRuleDto),
  );
}

export function get(auth: AuthContext, id: string) {
  return withTenant(auth.tenantId, async (tx) => toRuleDto(await loadRule(tx, id)));
}

export function create(ctx: Ctx, input: AutomationRuleInput) {
  const { auth } = ctx;
  return withTenant(auth.tenantId, async (tx) => {
    const count = await tx.automationRule.count();
    if (count >= AUTOMATION_LIMITS.rulesPerCompany) {
      throw new AppError(
        'CONFLICT',
        `A company can have up to ${AUTOMATION_LIMITS.rulesPerCompany} rules. Delete one first.`,
      );
    }
    await assertTargets(tx, auth.tenantId, input.actions);
    const r = await tx.automationRule.create({
      data: {
        tenantId: auth.tenantId,
        name: input.name,
        trigger: input.trigger,
        conditions: input.conditions as unknown as Prisma.InputJsonArray,
        actions: input.actions as unknown as Prisma.InputJsonArray,
        enabled: input.enabled,
        createdBy: auth.userId,
      },
    });
    await audit(tx, ctx, r.id, 'automation.created', {
      name: r.name,
      trigger: r.trigger,
      actions: input.actions.map((a) => a.type),
    });
    return toRuleDto(r);
  });
}

export function update(ctx: Ctx, id: string, input: AutomationRuleUpdateInput) {
  const { auth } = ctx;
  return withTenant(auth.tenantId, async (tx) => {
    const r = await loadRule(tx, id);
    // Check the rule as a whole: a new trigger must still fit the conditions and actions.
    const merged = automationRuleSchema.safeParse({
      name: input.name ?? r.name,
      trigger: input.trigger ?? r.trigger,
      conditions: input.conditions ?? r.conditions,
      actions: input.actions ?? r.actions,
      enabled: input.enabled ?? r.enabled,
    });
    if (!merged.success) {
      throw new AppError(
        'VALIDATION_ERROR',
        merged.error.issues[0]?.message ?? 'Check the rule.',
        merged.error.issues.map((i) => ({ field: i.path.join('.'), issue: i.message })),
      );
    }
    const next = merged.data;
    await assertTargets(tx, auth.tenantId, next.actions);
    const row = await tx.automationRule.update({
      where: { id },
      data: {
        name: next.name,
        trigger: next.trigger,
        conditions: next.conditions as unknown as Prisma.InputJsonArray,
        actions: next.actions as unknown as Prisma.InputJsonArray,
        enabled: next.enabled,
      },
    });
    const onlyToggle = Object.keys(input).every((k) => k === 'enabled');
    await audit(
      tx,
      ctx,
      id,
      onlyToggle
        ? next.enabled
          ? 'automation.resumed'
          : 'automation.paused'
        : 'automation.updated',
      { fields: Object.keys(input) },
    );
    return toRuleDto(row);
  });
}

export function remove(ctx: Ctx, id: string) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const r = await loadRule(tx, id);
    await tx.automationRule.delete({ where: { id } });
    await audit(tx, ctx, id, 'automation.deleted', { name: r.name });
  });
}

/** Execution history: newest first. */
export function runs(auth: AuthContext, id: string, limit: number) {
  return withTenant(auth.tenantId, async (tx) => {
    await loadRule(tx, id);
    const rows = await tx.automationRun.findMany({
      where: { ruleId: id },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((r) => ({
      id: r.id,
      trigger: r.trigger,
      entityType: r.entityType,
      entityId: r.entityId,
      status: r.status,
      attempts: r.attempts,
      results: r.results,
      error: r.error,
      nextAttemptAt: r.nextAttemptAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  });
}

/** The most recent record of a kind, for a dry run with no record chosen. */
async function latestOf(tx: TenantTx, entity: AutomationEntity) {
  const order = { orderBy: { createdAt: 'desc' as const }, select: { id: true } };
  switch (entity) {
    case 'job':
      return (await tx.job.findFirst(order))?.id ?? null;
    case 'invoice':
      return (await tx.invoice.findFirst(order))?.id ?? null;
    case 'quote':
      return (await tx.quote.findFirst(order))?.id ?? null;
    case 'customer':
      return (await tx.customer.findFirst(order))?.id ?? null;
  }
}

/**
 * Dry run (spec §17 "dry-run/test mode"): checks the rule against a real record
 * and says what it would do. Nothing is changed, sent or recorded.
 */
export async function test(auth: AuthContext, input: AutomationTestInput) {
  const company = await prisma.tenant.findUnique({
    where: { id: auth.tenantId },
    select: { name: true },
  });
  return withTenant(auth.tenantId, async (tx) => {
    const { rule } = input;
    await assertTargets(tx, auth.tenantId, rule.actions);
    const entity = AUTOMATION_TRIGGERS[rule.trigger];
    const id = input.entityId ?? (await latestOf(tx, entity));
    const subject = id ? await loadSubject(tx, entity, id) : null;
    if (input.entityId && !subject) throw AppError.notFound('Record');
    const conditions = subject ? rule.conditions.map((c) => testCondition(c, subject)) : [];
    const matched = !!subject && conditions.every((c) => c.passed);
    const actions = [];
    for (const a of rule.actions) {
      actions.push({
        type: a.type,
        description: describe(a, subject, company?.name ?? 'WorkProof'),
        recipients:
          a.type === 'notify' && subject
            ? (await recipientsFor(tx, auth.tenantId, a, subject)).length
            : null,
      });
    }
    return {
      record: subject ? { type: entity, id: subject.id, label: subject.label } : null,
      matched,
      conditions,
      actions,
    };
  });
}
