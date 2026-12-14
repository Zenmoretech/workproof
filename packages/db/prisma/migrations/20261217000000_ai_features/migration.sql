-- AI features each company has switched on (spec §16). Report summary stays on
-- for companies that already use it; everything else starts off.
ALTER TABLE "tenants"
  ADD COLUMN "ai_features" TEXT[] NOT NULL DEFAULT ARRAY['report_summary']::TEXT[];
