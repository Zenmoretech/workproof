-- Integrations (spec F14): online card payments, personal calendar feeds.

-- CreateEnum
CREATE TYPE "CheckoutStatus" AS ENUM ('PENDING', 'PAID', 'FAILED');

-- AlterTable
ALTER TABLE "memberships" ADD COLUMN "calendar_token_hash" TEXT;

-- CreateTable
CREATE TABLE "payment_checkouts" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "amount" DECIMAL(18,4) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "CheckoutStatus" NOT NULL DEFAULT 'PENDING',
    "provider_ref" TEXT,
    "payment_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ(6),

    CONSTRAINT "payment_checkouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "memberships_calendar_token_hash_key" ON "memberships"("calendar_token_hash");

-- CreateIndex
CREATE INDEX "payment_checkouts_tenant_id_invoice_id_idx" ON "payment_checkouts"("tenant_id", "invoice_id");

-- AddForeignKey
ALTER TABLE "payment_checkouts" ADD CONSTRAINT "payment_checkouts_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Tenant isolation (spec §12).
ALTER TABLE "payment_checkouts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_checkouts" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "payment_checkouts"
  USING ("tenant_id" = app_current_tenant())
  WITH CHECK ("tenant_id" = app_current_tenant());

ALTER TABLE "payment_checkouts"
  ADD CONSTRAINT "payment_checkouts_amount_positive" CHECK ("amount" > 0);

GRANT SELECT, INSERT, UPDATE, DELETE ON "payment_checkouts" TO workproof_app;
