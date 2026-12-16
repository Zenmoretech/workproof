import { prisma, withTenant, type Prisma, type TenantTx } from '@workproof/db';
import type {
  TimelineQuery,
  CreateContactInput,
  CreateCustomerInput,
  CreateSiteInput,
  UpdateContactInput,
  UpdateCustomerInput,
  UpdateSiteInput,
} from '@workproof/shared';
import { recordActivity } from '../../common/events/activity';
import { AppError } from '../../common/errors/app-error';
import { decodeCursor, toCursorPage } from '../../common/http/pagination';
import type { AuthContext } from '../../types/express';
import {
  toContactDto,
  toCustomerDto,
  toCustomerSummaryDto,
  toNoteDto,
  toSiteDto,
} from './customers.mapper';
import {
  PERSONAL_FIELDS,
  assertNoRetentionHold,
  assertNotAnonymized,
  csvCell,
} from './customers.policy';
import * as auditLog from '../audit/audit.service';
import { checkValues } from '../custom-fields/custom-fields.service';
import { locate } from '../integrations/outbound';
import * as repo from './customers.repository';

type Ctx = { auth: AuthContext; requestId: string };

function audit(
  tx: TenantTx,
  { auth, requestId }: Ctx,
  e: {
    entityType: string;
    entityId: string;
    action: string;
    before?: object;
    after?: object;
    metadata?: object;
  },
) {
  return recordActivity(tx, {
    tenantId: auth.tenantId,
    actorId: auth.userId,
    requestId,
    ...e,
  } as Parameters<typeof recordActivity>[1]);
}

/** Field-level change summary; personal data is named but its values are not copied into the log. */
function changes<T extends object>(before: T, input: Partial<T>) {
  const keys = (Object.keys(input) as (keyof T & string)[]).filter(
    (k) => input[k] !== undefined && input[k] !== before[k],
  );
  const pick = (src: Partial<T>) =>
    Object.fromEntries(keys.filter((k) => !PERSONAL_FIELDS.has(k)).map((k) => [k, src[k] ?? null]));
  return { keys, before: pick(before), after: pick(input), fields: keys };
}

async function loadCustomer(tx: TenantTx, id: string) {
  const c = await repo.findCustomer(tx, id);
  if (!c) throw AppError.notFound('Customer');
  return c;
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export function list(
  auth: AuthContext,
  q: {
    q?: string;
    status?: 'ACTIVE' | 'INACTIVE';
    type?: 'INDIVIDUAL' | 'BUSINESS';
    cursor?: string;
    limit: number;
  },
) {
  return withTenant(auth.tenantId, async (tx) => {
    const where: Prisma.CustomerWhereInput = {
      tenantId: auth.tenantId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.type ? { customerType: q.type } : {}),
      ...(q.q
        ? {
            OR: [
              { name: { contains: q.q, mode: 'insensitive' } },
              { email: { contains: q.q, mode: 'insensitive' } },
              { phone: { contains: q.q } },
              { contacts: { some: { name: { contains: q.q, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };
    const rows = await repo.listCustomers(tx, where, q.limit + 1, decodeCursor(q.cursor));
    const page = toCursorPage(rows, q.limit);
    return { ...page, items: page.items.map(toCustomerSummaryDto) };
  });
}

export function get(auth: AuthContext, id: string) {
  return withTenant(auth.tenantId, async (tx) => toCustomerDto(await loadCustomer(tx, id)));
}

/** The customer's audit timeline: only for people who can open the customer. */
export async function activity(auth: AuthContext, id: string, q: TimelineQuery) {
  await withTenant(auth.tenantId, (tx) => loadCustomer(tx, id));
  return auditLog.timeline(auth, { type: 'customer', id }, q);
}

export function create(ctx: Ctx, input: CreateCustomerInput) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const customFields = await checkValues(
      tx,
      'CUSTOMER',
      input.customFields,
      {},
      {
        requireAll: true,
      },
    );
    const c = await tx.customer.create({
      data: {
        tenantId: ctx.auth.tenantId,
        customerType: input.customerType,
        name: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        billingAddress: input.billingAddress ?? null,
        preferredChannel: input.preferredChannel ?? null,
        customFields,
      },
    });
    await audit(tx, ctx, {
      entityType: 'customer',
      entityId: c.id,
      action: 'customer.created',
      after: { customerType: c.customerType },
    });
    return toCustomerDto(await loadCustomer(tx, c.id));
  });
}

export function update(ctx: Ctx, id: string, input: UpdateCustomerInput) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const c = await loadCustomer(tx, id);
    assertNotAnonymized(c);
    const { customFields: answers, ...fields } = input;
    const diff = changes(c, fields);
    const customFields =
      answers === undefined
        ? undefined
        : await checkValues(tx, 'CUSTOMER', answers, c.customFields, { requireAll: true });
    if (customFields && JSON.stringify(customFields) !== JSON.stringify(c.customFields)) {
      diff.keys.push('customFields' as never);
      diff.fields.push('customFields' as never);
    }
    if (diff.keys.length === 0) return toCustomerDto(c);

    await tx.customer.update({
      where: { id },
      data: { ...fields, ...(customFields ? { customFields } : {}) },
    });
    const statusChanged = diff.keys.includes('status');
    await audit(tx, ctx, {
      entityType: 'customer',
      entityId: id,
      action: statusChanged
        ? input.status === 'INACTIVE'
          ? 'customer.archived'
          : 'customer.reactivated'
        : 'customer.updated',
      before: diff.before,
      after: { ...diff.after, fields: diff.fields },
    });
    return toCustomerDto(await loadCustomer(tx, id));
  });
}

// ---------------------------------------------------------------------------
// Sites (several service addresses per customer)
// ---------------------------------------------------------------------------

export function listSites(auth: AuthContext, customerId: string) {
  return withTenant(auth.tenantId, async (tx) =>
    (await loadCustomer(tx, customerId)).sites.map(toSiteDto),
  );
}

export async function createSite(ctx: Ctx, customerId: string, input: CreateSiteInput) {
  // With Maps connected, a site without a map point gets one from its address.
  const point =
    input.latitude == null && input.longitude == null
      ? await locate(ctx.auth.tenantId, input.address)
      : null;
  return withTenant(ctx.auth.tenantId, async (tx) => {
    assertNotAnonymized(await loadCustomer(tx, customerId));
    const s = await tx.customerSite.create({
      data: {
        tenantId: ctx.auth.tenantId,
        customerId,
        label: input.label,
        address: input.address,
        latitude: input.latitude ?? point?.latitude ?? null,
        longitude: input.longitude ?? point?.longitude ?? null,
        accessNotes: input.accessNotes ?? null,
      },
    });
    await audit(tx, ctx, {
      entityType: 'customer',
      entityId: customerId,
      action: 'customer.site_added',
      after: { siteId: s.id, label: s.label },
    });
    return toSiteDto(s);
  });
}

export async function updateSite(
  ctx: Ctx,
  customerId: string,
  siteId: string,
  input: UpdateSiteInput,
) {
  // A new address without a new map point: look the point up again (Maps connected).
  const point =
    input.address && input.latitude === undefined && input.longitude === undefined
      ? await locate(ctx.auth.tenantId, input.address)
      : null;
  return withTenant(ctx.auth.tenantId, async (tx) => {
    assertNotAnonymized(await loadCustomer(tx, customerId));
    const site = await tx.customerSite.findFirst({ where: { id: siteId, customerId } });
    if (!site) throw AppError.notFound('Site');
    const s = await tx.customerSite.update({
      where: { id: siteId },
      data: point ? { ...input, latitude: point.latitude, longitude: point.longitude } : input,
    });
    await audit(tx, ctx, {
      entityType: 'customer',
      entityId: customerId,
      action: 'customer.site_updated',
      after: { siteId, fields: Object.keys(input) },
    });
    return toSiteDto(s);
  });
}

// ---------------------------------------------------------------------------
// Contacts
// ---------------------------------------------------------------------------

export function listContacts(auth: AuthContext, customerId: string) {
  return withTenant(auth.tenantId, async (tx) =>
    (await loadCustomer(tx, customerId)).contacts.map(toContactDto),
  );
}

/** Only one primary contact per customer. */
async function clearPrimary(tx: TenantTx, customerId: string, exceptId?: string) {
  await tx.customerContact.updateMany({
    where: { customerId, isPrimary: true, ...(exceptId ? { id: { not: exceptId } } : {}) },
    data: { isPrimary: false },
  });
}

export function createContact(ctx: Ctx, customerId: string, input: CreateContactInput) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const c = await loadCustomer(tx, customerId);
    assertNotAnonymized(c);
    // The first contact becomes the primary one.
    const isPrimary = input.isPrimary ?? c.contacts.length === 0;
    if (isPrimary) await clearPrimary(tx, customerId);
    const contact = await tx.customerContact.create({
      data: {
        tenantId: ctx.auth.tenantId,
        customerId,
        name: input.name,
        email: input.email ?? null,
        phone: input.phone ?? null,
        jobTitle: input.jobTitle ?? null,
        isPrimary,
      },
    });
    await audit(tx, ctx, {
      entityType: 'customer',
      entityId: customerId,
      action: 'customer.contact_added',
      after: { contactId: contact.id, isPrimary },
    });
    return toContactDto(contact);
  });
}

export function updateContact(
  ctx: Ctx,
  customerId: string,
  contactId: string,
  input: UpdateContactInput,
) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    assertNotAnonymized(await loadCustomer(tx, customerId));
    const existing = await tx.customerContact.findFirst({ where: { id: contactId, customerId } });
    if (!existing) throw AppError.notFound('Contact');
    if (input.isPrimary) await clearPrimary(tx, customerId, contactId);
    const contact = await tx.customerContact.update({ where: { id: contactId }, data: input });
    await audit(tx, ctx, {
      entityType: 'customer',
      entityId: customerId,
      action: 'customer.contact_updated',
      after: { contactId, fields: Object.keys(input) },
    });
    return toContactDto(contact);
  });
}

// ---------------------------------------------------------------------------
// Notes (never edited)
// ---------------------------------------------------------------------------

async function authorNames(ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map<string, string>();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, name: true },
  });
  return new Map(users.map((u) => [u.id, u.name]));
}

export async function listNotes(auth: AuthContext, customerId: string) {
  const notes = await withTenant(auth.tenantId, async (tx) => {
    await loadCustomer(tx, customerId);
    return repo.listNotes(tx, customerId);
  });
  const names = await authorNames(notes.flatMap((n) => (n.authorId ? [n.authorId] : [])));
  return notes.map((n) => toNoteDto(n, n.authorId ? (names.get(n.authorId) ?? null) : null));
}

export async function createNote(ctx: Ctx, customerId: string, body: string) {
  const note = await withTenant(ctx.auth.tenantId, async (tx) => {
    assertNotAnonymized(await loadCustomer(tx, customerId));
    const n = await tx.customerNote.create({
      data: { tenantId: ctx.auth.tenantId, customerId, authorId: ctx.auth.userId, body },
    });
    await audit(tx, ctx, {
      entityType: 'customer',
      entityId: customerId,
      action: 'customer.note_added',
      after: { noteId: n.id },
    });
    return n;
  });
  const names = await authorNames([ctx.auth.userId]);
  return toNoteDto(note, names.get(ctx.auth.userId) ?? null);
}

// ---------------------------------------------------------------------------
// Export and anonymisation (spec §6.3, subject to legal retention)
// ---------------------------------------------------------------------------

const CSV_COLUMNS = [
  'id',
  'type',
  'name',
  'email',
  'phone',
  'billing_address',
  'preferred_channel',
  'status',
  'sites',
  'contacts',
  'created_at',
] as const;

/** All the company's customers as CSV (customer.export). The export itself is logged. */
export function exportCsv(ctx: Ctx) {
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const rows = await repo.allForExport(tx, ctx.auth.tenantId);
    const lines = [
      CSV_COLUMNS.join(','),
      ...rows.map((c) =>
        [
          c.id,
          c.customerType,
          c.name,
          c.email,
          c.phone,
          c.billingAddress,
          c.preferredChannel,
          c.anonymizedAt ? 'ANONYMIZED' : c.status,
          c._count.sites,
          c._count.contacts,
          c.createdAt.toISOString(),
        ]
          .map(csvCell)
          .join(','),
      ),
    ];
    await audit(tx, ctx, {
      entityType: 'tenant',
      entityId: ctx.auth.tenantId,
      action: 'customer.exported',
      metadata: { rows: rows.length, format: 'csv' },
    });
    // BOM so spreadsheet apps read Tamil and other non-Latin text correctly.
    return `\uFEFF${lines.join('\r\n')}\r\n`;
  });
}

/** Everything held about one customer, for a data access request (customer.export). */
export async function exportOne(ctx: Ctx, customerId: string) {
  const record = await withTenant(ctx.auth.tenantId, async (tx) => {
    const r = await repo.fullRecord(tx, customerId);
    if (!r) throw AppError.notFound('Customer');
    await audit(tx, ctx, {
      entityType: 'customer',
      entityId: customerId,
      action: 'customer.data_exported',
      metadata: { format: 'json' },
    });
    return r;
  });
  const names = await authorNames(record.notes.flatMap((n) => (n.authorId ? [n.authorId] : [])));
  return {
    exportedAt: new Date().toISOString(),
    customer: {
      id: record.id,
      customerType: record.customerType,
      name: record.name,
      email: record.email,
      phone: record.phone,
      billingAddress: record.billingAddress,
      preferredChannel: record.preferredChannel,
      status: record.status,
      customFields: record.customFields,
      createdAt: record.createdAt.toISOString(),
    },
    sites: record.sites.map(toSiteDto),
    contacts: record.contacts.map(toContactDto),
    notes: record.notes.map((n) =>
      toNoteDto(n, n.authorId ? (names.get(n.authorId) ?? null) : null),
    ),
  };
}

/**
 * Removes the customer's personal details for good (right to erasure), while
 * keeping the record so jobs and invoices that refer to it stay intact.
 */
export async function anonymize(ctx: Ctx, customerId: string) {
  await assertNoRetentionHold(ctx.auth.tenantId);
  return withTenant(ctx.auth.tenantId, async (tx) => {
    const c = await loadCustomer(tx, customerId);
    assertNotAnonymized(c);
    await tx.customer.update({
      where: { id: customerId },
      data: {
        name: 'Anonymised customer',
        email: null,
        phone: null,
        billingAddress: null,
        preferredChannel: null,
        // Extra fields may hold personal details too.
        customFields: {},
        status: 'INACTIVE',
        anonymizedAt: new Date(),
      },
    });
    await tx.customerContact.updateMany({
      where: { customerId },
      data: { name: 'Removed', email: null, phone: null, jobTitle: null },
    });
    await tx.customerSite.updateMany({
      where: { customerId },
      data: {
        address: 'Removed',
        latitude: null,
        longitude: null,
        accessNotes: null,
        status: 'INACTIVE',
      },
    });
    // Notes can hold personal details too.
    await tx.customerNote.deleteMany({ where: { customerId } });
    await audit(tx, ctx, {
      entityType: 'customer',
      entityId: customerId,
      action: 'customer.anonymized',
    });
    return toCustomerDto(await loadCustomer(tx, customerId));
  });
}
