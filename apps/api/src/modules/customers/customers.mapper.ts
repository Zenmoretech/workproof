import type { CustomerContact, CustomerNote, CustomerSite } from '@prisma/client';
import type { CustomerDetailRow, CustomerSummaryRow } from './customers.repository';

const iso = (d: Date | null) => d?.toISOString() ?? null;
/** Coordinates as decimal strings, so no precision is lost in JSON. */
const coord = (d: { toString(): string } | null) => (d === null ? null : d.toString());

export function toCustomerSummaryDto(c: CustomerSummaryRow) {
  return {
    id: c.id,
    customerType: c.customerType,
    name: c.name,
    email: c.email,
    phone: c.phone,
    preferredChannel: c.preferredChannel,
    status: c.status,
    customFields: (c.customFields ?? {}) as Record<string, string | number | boolean>,
    anonymized: c.anonymizedAt !== null,
    siteCount: c._count.sites,
    primaryContact: c.contacts[0]?.name ?? null,
  };
}

export function toSiteDto(s: CustomerSite) {
  return {
    id: s.id,
    label: s.label,
    address: s.address,
    latitude: coord(s.latitude),
    longitude: coord(s.longitude),
    accessNotes: s.accessNotes,
    status: s.status,
  };
}

export function toContactDto(c: CustomerContact) {
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    jobTitle: c.jobTitle,
    isPrimary: c.isPrimary,
  };
}

export function toNoteDto(n: CustomerNote, authorName: string | null) {
  return { id: n.id, body: n.body, authorName, createdAt: n.createdAt.toISOString() };
}

export function toCustomerDto(c: CustomerDetailRow) {
  return {
    id: c.id,
    customerType: c.customerType,
    name: c.name,
    email: c.email,
    phone: c.phone,
    billingAddress: c.billingAddress,
    preferredChannel: c.preferredChannel,
    status: c.status,
    customFields: (c.customFields ?? {}) as Record<string, string | number | boolean>,
    anonymized: c.anonymizedAt !== null,
    anonymizedAt: iso(c.anonymizedAt),
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
    sites: c.sites.map(toSiteDto),
    contacts: c.contacts.map(toContactDto),
    noteCount: c._count.notes,
  };
}
export type CustomerDto = ReturnType<typeof toCustomerDto>;
