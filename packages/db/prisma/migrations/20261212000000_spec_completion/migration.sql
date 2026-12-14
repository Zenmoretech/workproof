-- Spec completion: staff skills, location capture with consent, recurring jobs (service plans).

-- CreateEnum
CREATE TYPE "LocationCapture" AS ENUM ('OFF', 'OPTIONAL', 'REQUIRED');

-- CreateEnum
CREATE TYPE "RecurrenceFrequency" AS ENUM ('WEEKLY', 'MONTHLY');

-- AlterTable
ALTER TABLE "tenants" ADD COLUMN     "location_retention_days" INTEGER NOT NULL DEFAULT 90;

-- AlterTable
ALTER TABLE "memberships" ADD COLUMN     "skills" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "job_types" ADD COLUMN     "location_capture" "LocationCapture" NOT NULL DEFAULT 'OFF';

-- AlterTable
ALTER TABLE "jobs" ADD COLUMN     "recurring_job_id" UUID;

-- AlterTable
ALTER TABLE "evidence_files" ADD COLUMN     "latitude" DECIMAL(9,6),
ADD COLUMN     "location_accuracy_m" INTEGER,
ADD COLUMN     "longitude" DECIMAL(9,6);

-- CreateTable
CREATE TABLE "recurring_jobs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "site_id" UUID,
    "job_type_id" UUID,
    "title" TEXT NOT NULL,
    "instructions" TEXT,
    "priority" "JobPriority" NOT NULL DEFAULT 'NORMAL',
    "tasks" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "assignee_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "frequency" "RecurrenceFrequency" NOT NULL,
    "interval" INTEGER NOT NULL DEFAULT 1,
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "day_of_month" INTEGER,
    "start_time" TEXT NOT NULL,
    "duration_minutes" INTEGER NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "generated_until" DATE,
    "created_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "recurring_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recurring_jobs_tenant_id_active_idx" ON "recurring_jobs"("tenant_id", "active");

-- CreateIndex
CREATE INDEX "jobs_recurring_job_id_idx" ON "jobs"("recurring_job_id");

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_recurring_job_id_fkey" FOREIGN KEY ("recurring_job_id") REFERENCES "recurring_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_jobs" ADD CONSTRAINT "recurring_jobs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_jobs" ADD CONSTRAINT "recurring_jobs_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_jobs" ADD CONSTRAINT "recurring_jobs_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "customer_sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_jobs" ADD CONSTRAINT "recurring_jobs_job_type_id_fkey" FOREIGN KEY ("job_type_id") REFERENCES "job_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Tenant isolation (spec §12) for the new company table.
ALTER TABLE "recurring_jobs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recurring_jobs" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "recurring_jobs"
  USING ("tenant_id" = app_current_tenant())
  WITH CHECK ("tenant_id" = app_current_tenant());

ALTER TABLE "recurring_jobs"
  ADD CONSTRAINT "recurring_jobs_interval_range" CHECK ("interval" BETWEEN 1 AND 52),
  ADD CONSTRAINT "recurring_jobs_day_of_month_range" CHECK ("day_of_month" IS NULL OR "day_of_month" BETWEEN 1 AND 28),
  ADD CONSTRAINT "recurring_jobs_duration_range" CHECK ("duration_minutes" BETWEEN 5 AND 1440),
  ADD CONSTRAINT "recurring_jobs_dates_in_order" CHECK ("ends_on" IS NULL OR "ends_on" >= "starts_on");

ALTER TABLE "evidence_files"
  ADD CONSTRAINT "evidence_latitude_range" CHECK ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90),
  ADD CONSTRAINT "evidence_longitude_range" CHECK ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180);

ALTER TABLE "tenants"
  ADD CONSTRAINT "tenants_location_retention_range" CHECK ("location_retention_days" BETWEEN 1 AND 3650);
