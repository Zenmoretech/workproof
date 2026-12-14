/** Mirrors of the API's F3 DTOs (apps/api customers.mapper.ts). */
export type CustomerType = 'INDIVIDUAL' | 'BUSINESS';
export type ContactChannel = 'EMAIL' | 'PHONE' | 'SMS' | 'WHATSAPP';
export type RecordStatus = 'ACTIVE' | 'INACTIVE';

export interface CustomerSummary {
  id: string;
  customerType: CustomerType;
  name: string;
  email: string | null;
  phone: string | null;
  preferredChannel: ContactChannel | null;
  status: RecordStatus;
  anonymized: boolean;
  siteCount: number;
  primaryContact: string | null;
}

export interface Site {
  id: string;
  label: string;
  address: string;
  latitude: string | null;
  longitude: string | null;
  accessNotes: string | null;
  status: RecordStatus;
}

export interface Contact {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  isPrimary: boolean;
}

export interface Note {
  id: string;
  body: string;
  authorName: string | null;
  createdAt: string;
}

export interface Customer {
  /** Answers to the company's own customer fields (spec §9). */
  customFields: Record<string, string | number | boolean>;
  id: string;
  customerType: CustomerType;
  name: string;
  email: string | null;
  phone: string | null;
  billingAddress: string | null;
  preferredChannel: ContactChannel | null;
  status: RecordStatus;
  anonymized: boolean;
  anonymizedAt: string | null;
  createdAt: string;
  sites: Site[];
  contacts: Contact[];
  noteCount: number;
}
