-- Customer portal accounts, customer requests (service and support) and staff time off.

-- CreateEnum
CREATE TYPE "PortalAccountStatus" AS ENUM ('INVITED', 'ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "CustomerRequestKind" AS ENUM ('SERVICE', 'SUPPORT');

-- CreateEnum
CREATE TYPE "CustomerRequestStatus" AS ENUM ('OPEN', 'CLOSED', 'DECLINED');

-- CreateTable
CREATE TABLE "portal_accounts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "user_id" UUID,
    "status" "PortalAccountStatus" NOT NULL DEFAULT 'INVITED',
    "token_hash" TEXT,
    "token_expires_at" TIMESTAMPTZ(6),
    "invited_by" UUID,
    "last_sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "accepted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "portal_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_requests" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "portal_account_id" UUID,
    "kind" "CustomerRequestKind" NOT NULL,
    "subject" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "site_id" UUID,
    "preferred_date" DATE,
    "status" "CustomerRequestStatus" NOT NULL DEFAULT 'OPEN',
    "response" TEXT,
    "responded_by" UUID,
    "responded_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "customer_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "time_off" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "reason" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "time_off_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "portal_accounts_token_hash_key" ON "portal_accounts"("token_hash");

-- CreateIndex
CREATE INDEX "portal_accounts_user_id_idx" ON "portal_accounts"("user_id");

-- CreateIndex
CREATE INDEX "portal_accounts_tenant_id_customer_id_idx" ON "portal_accounts"("tenant_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "portal_accounts_tenant_id_email_key" ON "portal_accounts"("tenant_id", "email");

-- CreateIndex
CREATE INDEX "customer_requests_tenant_id_status_created_at_idx" ON "customer_requests"("tenant_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "customer_requests_tenant_id_customer_id_idx" ON "customer_requests"("tenant_id", "customer_id");

-- CreateIndex
CREATE INDEX "time_off_tenant_id_user_id_starts_on_idx" ON "time_off"("tenant_id", "user_id", "starts_on");

-- CreateIndex
CREATE INDEX "time_off_tenant_id_starts_on_ends_on_idx" ON "time_off"("tenant_id", "starts_on", "ends_on");

-- AddForeignKey
ALTER TABLE "portal_accounts" ADD CONSTRAINT "portal_accounts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_accounts" ADD CONSTRAINT "portal_accounts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "portal_accounts" ADD CONSTRAINT "portal_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_requests" ADD CONSTRAINT "customer_requests_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_requests" ADD CONSTRAINT "customer_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_requests" ADD CONSTRAINT "customer_requests_portal_account_id_fkey" FOREIGN KEY ("portal_account_id") REFERENCES "portal_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "time_off" ADD CONSTRAINT "time_off_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Tenant isolation (spec §12) for the new company tables. portal_accounts is a
-- link table like memberships: it is read before a company is known (sign-in,
-- invitation links), so every query on it names the company explicitly.
ALTER TABLE "customer_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "customer_requests"
  USING ("tenant_id" = app_current_tenant())
  WITH CHECK ("tenant_id" = app_current_tenant());

ALTER TABLE "time_off" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "time_off" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "time_off"
  USING ("tenant_id" = app_current_tenant())
  WITH CHECK ("tenant_id" = app_current_tenant());

ALTER TABLE "time_off"
  ADD CONSTRAINT "time_off_dates_in_order" CHECK ("ends_on" >= "starts_on");

ALTER TABLE "portal_accounts"
  ADD CONSTRAINT "portal_accounts_active_has_user" CHECK ("status" <> 'ACTIVE' OR "user_id" IS NOT NULL);

-- The app role reads and writes the new tables (default privileges only cover
-- tables created by the role that set them, so grant explicitly).
GRANT SELECT, INSERT, UPDATE, DELETE ON "portal_accounts", "customer_requests", "time_off" TO workproof_app;
