-- Data retention (docs/legal/retention-schedule.md, spec §7, §8, §23):
-- account closure, legal hold, and removal of deleted evidence files.

ALTER TABLE "tenants"
  ADD COLUMN "closure_requested_at" TIMESTAMPTZ(6),
  ADD COLUMN "closure_requested_by" UUID,
  ADD COLUMN "closes_at" TIMESTAMPTZ(6),
  ADD COLUMN "closed_at" TIMESTAMPTZ(6),
  ADD COLUMN "legal_hold_at" TIMESTAMPTZ(6),
  ADD COLUMN "legal_hold_reason" TEXT;

-- The stored file of soft-deleted evidence is removed after 30 days; the row
-- (who uploaded it, who deleted it, when and why) stays for the audit trail.
ALTER TABLE "evidence_files" ADD COLUMN "file_purged_at" TIMESTAMPTZ(6);

-- ---------------------------------------------------------------------------
-- Deleting a closed company.
--
-- The app role may not delete history (activity log, comments, payments, AI log,
-- evidence rows), by privilege and by RLS. Once a closed company's retention
-- period has ended, its whole account is deleted by this one function, which
-- runs as the schema owner and refuses any company that is not closed long
-- enough or is on legal hold. The app can only call it; it cannot use it to
-- delete anything else.
-- ---------------------------------------------------------------------------

-- The append-only tables have no DELETE policy. These let only the schema owner
-- (who runs this function) delete rows, and only for the company being purged.
-- The app role still has no DELETE privilege on them.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['activity_events', 'ai_requests', 'job_comments', 'payments'] LOOP
    EXECUTE format(
      'CREATE POLICY tenant_purge ON %I FOR DELETE TO %I USING ("tenant_id" = app_current_tenant())',
      t, current_user);
  END LOOP;
END
$$;

CREATE OR REPLACE FUNCTION workproof_purge_tenant(p_tenant uuid) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  t record;
  n integer;
  total integer := 0;
  blocked integer;
  progressed boolean;
  rounds integer := 0;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM tenants
    WHERE id = p_tenant
      AND status = 'CLOSED'
      AND closed_at IS NOT NULL
      AND closed_at <= now() - interval '60 days'
      AND legal_hold_at IS NULL
  ) THEN
    RAISE EXCEPTION 'company % is not closed for 60 days, or is on legal hold', p_tenant
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  -- RLS still applies to the owner (FORCE): work inside this company only.
  PERFORM set_config('app.tenant_id', p_tenant::text, true);

  -- Delete every company-owned table. Tables that other rows still point at are
  -- tried again on the next round, so no fixed order has to be kept up to date.
  -- What platform staff did (platform_audit_events) is kept (retention: 5 years).
  LOOP
    rounds := rounds + 1;
    blocked := 0;
    progressed := false;
    FOR t IN
      SELECT c.table_name
      FROM information_schema.columns c
      JOIN information_schema.tables tb
        ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
      WHERE c.table_schema = 'public'
        AND c.column_name = 'tenant_id'
        AND tb.table_type = 'BASE TABLE'
        AND c.table_name NOT IN ('tenants', 'platform_audit_events')
    LOOP
      BEGIN
        EXECUTE format('DELETE FROM %I WHERE "tenant_id" = $1', t.table_name) USING p_tenant;
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n > 0 THEN
          progressed := true;
          total := total + n;
        END IF;
      EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
        blocked := blocked + 1;
      END;
    END LOOP;
    EXIT WHEN blocked = 0;
    IF NOT progressed OR rounds > 25 THEN
      RAISE EXCEPTION 'company % could not be deleted: records still refer to each other', p_tenant;
    END IF;
  END LOOP;

  DELETE FROM tenants WHERE id = p_tenant;
  RETURN total;
END;
$$;

REVOKE ALL ON FUNCTION workproof_purge_tenant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workproof_purge_tenant(uuid) TO workproof_app;
