import type { Tenant } from '@prisma/client';

export function toCompanyDto(t: Tenant) {
  return {
    id: t.id,
    name: t.name,
    slug: t.slug,
    countryCode: t.countryCode,
    timezone: t.timezone,
    baseCurrency: t.baseCurrency.trim(),
    defaultLanguage: t.defaultLanguage,
    businessCategory: t.businessCategory,
    locationRetentionDays: t.locationRetentionDays,
    status: t.status,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}
export type CompanyDto = ReturnType<typeof toCompanyDto>;
