-- CreateTable
CREATE TABLE "change_log" (
    "seq" BIGSERIAL NOT NULL,
    "txid" xid8 NOT NULL DEFAULT pg_current_xact_id(),
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "op" TEXT NOT NULL,
    "at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "change_log_pkey" PRIMARY KEY ("seq")
);

-- CreateIndex
CREATE INDEX "change_log_txid_seq_idx" ON "change_log"("txid", "seq");

-- CreateIndex
CREATE INDEX "change_log_at_idx" ON "change_log"("at");

ALTER TABLE "change_log" ADD CONSTRAINT "change_log_op_check" CHECK ("op" IN ('upsert', 'delete'));

-- One row per written row of a table the apps show (BC-066). It is part of the writer's transaction, so it
-- exists only if that commits; NOTIFY is delivered only after commit too, and identical notifications in one
-- transaction are sent once.
CREATE FUNCTION log_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    INSERT INTO "change_log" ("entity", "entityId", "op") VALUES (TG_ARGV[0], OLD."id", 'delete');
  ELSE
    INSERT INTO "change_log" ("entity", "entityId", "op") VALUES (TG_ARGV[0], NEW."id", 'upsert');
  END IF;
  PERFORM pg_notify('change_log', '');
  RETURN NULL;
END;
$$;

CREATE TRIGGER "conversations_change_log" AFTER INSERT OR UPDATE OR DELETE ON "conversations" FOR EACH ROW EXECUTE FUNCTION log_change('conversation');
CREATE TRIGGER "messages_change_log" AFTER INSERT OR UPDATE OR DELETE ON "messages" FOR EACH ROW EXECUTE FUNCTION log_change('message');
CREATE TRIGGER "bot_turns_change_log" AFTER INSERT OR UPDATE OR DELETE ON "bot_turns" FOR EACH ROW EXECUTE FUNCTION log_change('bot_turn');
CREATE TRIGGER "customers_change_log" AFTER INSERT OR UPDATE OR DELETE ON "customers" FOR EACH ROW EXECUTE FUNCTION log_change('customer');
CREATE TRIGGER "health_forms_change_log" AFTER INSERT OR UPDATE OR DELETE ON "health_forms" FOR EACH ROW EXECUTE FUNCTION log_change('health_form');
CREATE TRIGGER "appointments_change_log" AFTER INSERT OR UPDATE OR DELETE ON "appointments" FOR EACH ROW EXECUTE FUNCTION log_change('appointment');
CREATE TRIGGER "waitlist_entries_change_log" AFTER INSERT OR UPDATE OR DELETE ON "waitlist_entries" FOR EACH ROW EXECUTE FUNCTION log_change('waitlist_entry');
CREATE TRIGGER "booking_requests_change_log" AFTER INSERT OR UPDATE OR DELETE ON "booking_requests" FOR EACH ROW EXECUTE FUNCTION log_change('booking_request');
CREATE TRIGGER "projects_change_log" AFTER INSERT OR UPDATE OR DELETE ON "projects" FOR EACH ROW EXECUTE FUNCTION log_change('project');
CREATE TRIGGER "payments_change_log" AFTER INSERT OR UPDATE OR DELETE ON "payments" FOR EACH ROW EXECUTE FUNCTION log_change('payment');
CREATE TRIGGER "deposits_change_log" AFTER INSERT OR UPDATE OR DELETE ON "deposits" FOR EACH ROW EXECUTE FUNCTION log_change('deposit');
CREATE TRIGGER "staff_change_log" AFTER INSERT OR UPDATE OR DELETE ON "staff" FOR EACH ROW EXECUTE FUNCTION log_change('staff');
CREATE TRIGGER "google_credentials_change_log" AFTER INSERT OR UPDATE OR DELETE ON "google_credentials" FOR EACH ROW EXECUTE FUNCTION log_change('google_credential');
CREATE TRIGGER "notifications_change_log" AFTER INSERT OR UPDATE OR DELETE ON "notifications" FOR EACH ROW EXECUTE FUNCTION log_change('notification');
CREATE TRIGGER "settings_change_log" AFTER INSERT OR UPDATE OR DELETE ON "settings" FOR EACH ROW EXECUTE FUNCTION log_change('settings');
CREATE TRIGGER "studio_closures_change_log" AFTER INSERT OR UPDATE OR DELETE ON "studio_closures" FOR EACH ROW EXECUTE FUNCTION log_change('closure');
CREATE TRIGGER "faq_change_log" AFTER INSERT OR UPDATE OR DELETE ON "faq" FOR EACH ROW EXECUTE FUNCTION log_change('faq');
CREATE TRIGGER "time_blocks_change_log" AFTER INSERT OR UPDATE OR DELETE ON "time_blocks" FOR EACH ROW EXECUTE FUNCTION log_change('time_block');
