-- Rules Prisma cannot express.

ALTER TABLE "AuditEvent"
  ADD CONSTRAINT "AuditEvent_action_format_chk" CHECK ("action" ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$');
ALTER TABLE "AuditEvent"
  ADD CONSTRAINT "AuditEvent_summary_not_blank_chk" CHECK (btrim("summary") <> '' AND btrim("actorLabel") <> '');

-- Append-only. An audit trail that anyone (or any bug, or any SQL-injection) can edit proves nothing.
--  * UPDATE is refused, except the one change PostgreSQL itself makes: ON DELETE SET NULL clearing "actorId"
--    when a person's account is removed.
--  * DELETE is refused unless the transaction says it is an intentional purge:
--        SET LOCAL travex.audit_purge = 'on';
--    (retention jobs, test clean-up, deleting a whole farm). That is a speed bump against accidents and
--    casual tampering, not a defence against someone with full database access: see docs/SECURITY.md.
CREATE FUNCTION "AuditEvent_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."actorId" IS NULL
       AND (to_jsonb(NEW) - 'actorId') = (to_jsonb(OLD) - 'actorId') THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'AuditEvent rows cannot be modified' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF current_setting('travex.audit_purge', true) = 'on' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'AuditEvent rows cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "AuditEvent_guard_trg"
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION "AuditEvent_guard"();
