/**
 * Seed. Safe to run more than once.
 *
 * - Everywhere: the data every installation needs (permissions, system roles,
 *   plans, feature flags). Without the system roles nobody can sign up.
 * - Local and development only: one demo company with a known password
 *   (spec §11: synthetic data only; it must never reach staging or production).
 *
 *   pnpm db:seed
 */
import { hash } from '@node-rs/argon2';
import { PrismaClient } from '@prisma/client';
import { PERMISSIONS, SYSTEM_ROLES, type SystemRoleKey } from '@workproof/shared';

const prisma = new PrismaClient();

const DEMO = {
  tenantSlug: 'demo-services',
  tenantName: 'Demo Services (Pvt) Ltd',
  ownerEmail: 'owner@demo.workproof.local',
  ownerName: 'Demo Owner',
  // Local-only demo password. Never seed real credentials.
  ownerPassword: 'demo-password-123',
};

async function seedPermissions() {
  for (const [key, description] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({
      where: { key },
      update: { description },
      create: { key, description },
    });
  }
  const all = await prisma.permission.findMany();
  return new Map(all.map((p) => [p.key, p.id]));
}

async function seedSystemRoles(permissionIds: Map<string, string>) {
  const roleIds = new Map<SystemRoleKey, string>();
  for (const [key, def] of Object.entries(SYSTEM_ROLES) as [
    SystemRoleKey,
    (typeof SYSTEM_ROLES)[SystemRoleKey],
  ][]) {
    // System roles have tenant_id NULL, so look them up by key rather than the compound unique.
    const existing = await prisma.role.findFirst({ where: { tenantId: null, key } });
    const role = existing
      ? await prisma.role.update({ where: { id: existing.id }, data: { name: def.name } })
      : await prisma.role.create({ data: { key, name: def.name, isSystemRole: true } });

    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    await prisma.rolePermission.createMany({
      data: def.permissions.map((p) => ({ roleId: role.id, permissionId: permissionIds.get(p)! })),
    });
    roleIds.set(key, role.id);
  }
  return roleIds;
}

async function seedDemoTenant(roleIds: Map<SystemRoleKey, string>) {
  const tenant = await prisma.tenant.upsert({
    where: { slug: DEMO.tenantSlug },
    update: {},
    create: {
      slug: DEMO.tenantSlug,
      name: DEMO.tenantName,
      countryCode: 'LK',
      timezone: 'Asia/Colombo',
      baseCurrency: 'LKR',
    },
  });

  const owner = await prisma.user.upsert({
    where: { email: DEMO.ownerEmail },
    update: {},
    create: {
      email: DEMO.ownerEmail,
      name: DEMO.ownerName,
      passwordHash: await hash(DEMO.ownerPassword),
      emailVerifiedAt: new Date(),
    },
  });

  await prisma.membership.upsert({
    where: { tenantId_userId: { tenantId: tenant.id, userId: owner.id } },
    update: {},
    create: { tenantId: tenant.id, userId: owner.id, roleId: roleIds.get('owner')! },
  });

  // Tenant-owned tables are under RLS, so write them inside a tenant-scoped transaction.
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;

    if ((await tx.branch.count()) === 0) {
      await tx.branch.create({
        data: { tenantId: tenant.id, name: 'Head office', address: 'Colombo 03, Sri Lanka' },
      });
    }

    if ((await tx.customer.count()) === 0) {
      await tx.customer.create({
        data: {
          tenantId: tenant.id,
          name: 'Sample Customer',
          email: 'customer@example.com',
          sites: {
            create: { tenantId: tenant.id, label: 'Main site', address: 'Kandy, Sri Lanka' },
          },
          contacts: {
            create: { tenantId: tenant.id, name: 'Site Contact', isPrimary: true },
          },
        },
      });
    }
  });

  return { tenant, owner };
}

/**
 * Plans (F16). Prices and limits are PILOT values: final tiers are an open
 * decision (spec §25) and are changed by platform staff in /admin/plans.
 */
async function seedPlans() {
  const all = [
    'dispatch',
    'projects',
    'evidence',
    'approvals',
    'finance',
    'reports',
    'portal',
    'automation',
  ];
  const plans = [
    {
      key: 'trial',
      name: 'Trial',
      priceMonthly: '0',
      limits: { users: 10, jobsPerMonth: 200, storageGb: 5 },
      modules: all,
    },
    {
      key: 'starter',
      name: 'Starter',
      priceMonthly: '29',
      limits: { users: 5, jobsPerMonth: 300, storageGb: 10 },
      modules: ['evidence', 'approvals'],
    },
    {
      key: 'growth',
      name: 'Growth',
      priceMonthly: '79',
      limits: { users: 25, jobsPerMonth: 2000, storageGb: 100 },
      modules: ['dispatch', 'evidence', 'approvals', 'finance', 'reports'],
    },
    {
      key: 'pro',
      name: 'Pro',
      priceMonthly: '199',
      limits: { users: null, jobsPerMonth: null, storageGb: 500 },
      modules: all,
    },
  ];
  for (const p of plans) {
    await prisma.plan.upsert({
      where: { key: p.key },
      update: {},
      create: { ...p, currency: 'USD' },
    });
  }
  await prisma.featureFlag.upsert({
    where: { key: 'ai.report_summary' },
    update: {},
    create: {
      key: 'ai.report_summary',
      description: 'AI-written draft summary on the reports page',
      enabled: false,
    },
  });
}

async function main() {
  const permissionIds = await seedPermissions();
  const roleIds = await seedSystemRoles(permissionIds);
  await seedPlans();
  console.warn(`Seeded ${permissionIds.size} permissions, ${roleIds.size} system roles and plans.`);

  // Spec §11: demo data and the known demo password must never reach real environments.
  const appEnv = process.env.APP_ENV ?? 'local';
  if (appEnv === 'staging' || appEnv === 'production') {
    console.warn(`No demo company: APP_ENV=${appEnv}.`);
    return;
  }
  const { tenant, owner } = await seedDemoTenant(roleIds);
  console.warn(`Demo company "${tenant.name}". Login: ${owner.email} / ${DEMO.ownerPassword}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
