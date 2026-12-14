import type { Prisma, TenantTx } from '@workproof/db';
import { AUTOMATION_TRIGGERS, type ActivitySource } from '@workproof/shared';
import { writeOutbox } from './outbox';

export interface ActivityInput {
  tenantId: string;
  /** The person who acted; null for automatic (system) work. */
  actorId: string | null;
  /** e.g. "tenant", "branch", "user" */
  entityType: string;
  entityId: string;
  /** resource.verb in the past tense, e.g. "branch.created" */
  action: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  /** Extra facts that are not before/after values, e.g. { rows: 120 } for an export. */
  metadata?: Prisma.InputJsonValue;
  /** Why it was done, when the person gave a reason (suspension, cancellation, ...). */
  reason?: string | null;
  /** Defaults to "user" when there is an actor, "system" when there is not. */
  source?: ActivitySource;
  /** Set only on a correction record: the event it corrects. */
  correctsEventId?: string;
  requestId?: string;
  /**
   * Set on changes an automation rule made: they never start rules themselves,
   * so rules cannot trigger each other in a loop (spec §17).
   */
  fromAutomation?: boolean;
}

export const REDACTED = '[redacted]';

/**
 * Keys whose values never belong in an audit record: secrets and credentials.
 * Matched on the key name (any case, ignoring _ and -) anywhere in the
 * before/after/metadata objects. Integrity hashes such as an evidence file's
 * sha256Hash are not secrets and stay visible; password and token hashes match
 * on "password"/"token". (Personal data is kept out by each module recording
 * field names, not values.)
 */
const SECRET_PART =
  /password|passcode|passphrase|secret|token|cookie|authorization|apikey|privatekey|recoverycode/;
const SECRET_WHOLE = /^(otp|totp|pin|cvv|cvc|cardnumber)$/;
const isSecretKey = (key: string) => {
  const k = key.toLowerCase().replace(/[_-]/g, '');
  return SECRET_PART.test(k) || SECRET_WHOLE.test(k);
};

/** Spec §20: before/after values are redacted. Returns a copy; never mutates the input. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 8) return REDACTED;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, isSecretKey(k) ? REDACTED : redact(v, depth + 1)]),
    );
  }
  return value;
}

const json = (v: Prisma.InputJsonValue | undefined) =>
  v === undefined ? undefined : (redact(v) as Prisma.InputJsonValue);

/**
 * Audit trail (spec F4, §20). Call inside the same transaction as the change, so
 * the record exists exactly when the change does. The activity_events table is
 * append-only: no UPDATE/DELETE privilege for the app, and a trigger refuses
 * updates from any role. Mistakes are fixed with a correction record.
 */
export async function recordActivity(tx: TenantTx, a: ActivityInput) {
  const event = await tx.activityEvent.create({
    data: {
      tenantId: a.tenantId,
      actorId: a.actorId,
      entityType: a.entityType,
      entityId: a.entityId,
      action: a.action,
      beforeJson: json(a.before),
      afterJson: json(a.after),
      metadata: json(a.metadata),
      reason: a.reason?.trim() || null,
      source: a.source ?? (a.actorId ? 'user' : 'system'),
      correctsEventId: a.correctsEventId,
      requestId: a.requestId,
    },
  });
  if (!a.fromAutomation && Object.prototype.hasOwnProperty.call(AUTOMATION_TRIGGERS, a.action)) {
    await queueForAutomation(tx, a, event.id);
  }
  return event;
}

/**
 * Workflow automation (spec §17): an event that can start a rule is written to
 * the outbox in the same transaction, but only when the company has a switched-on
 * rule for it. The automation runner picks it up after the change commits.
 */
async function queueForAutomation(tx: TenantTx, a: ActivityInput, activityId: string) {
  const rules = await tx.automationRule.count({ where: { trigger: a.action, enabled: true } });
  if (rules === 0) return;
  const after = a.after && typeof a.after === 'object' && !Array.isArray(a.after) ? a.after : {};
  await writeOutbox(tx, {
    type: a.action,
    tenantId: a.tenantId,
    payload: {
      activityId,
      entityType: a.entityType,
      entityId: a.entityId,
      actorId: a.actorId,
      after: redact(after) as Prisma.InputJsonObject,
    },
    requestId: a.requestId,
  });
}
