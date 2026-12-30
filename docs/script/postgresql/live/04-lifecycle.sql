-- The operator workspace references a ticket, never a supplied learner id.
CREATE TABLE IF NOT EXISTS privacy_grants(
 id uuid PRIMARY KEY, ticket uuid NOT NULL REFERENCES learner_cases,
 requester uuid NOT NULL, reviewer uuid, field_scope text NOT NULL CHECK(field_scope IN ('identity','export')),
 purpose text NOT NULL, requested bigint NOT NULL, expires bigint NOT NULL,
 state text NOT NULL CHECK(state IN ('pending','approved','denied','spent','expired')),
 CHECK(reviewer IS NULL OR reviewer<>requester)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_privacy_grant ON privacy_grants(ticket,requester,field_scope)
 WHERE state IN ('pending','approved');
CREATE TABLE IF NOT EXISTS privacy_log(
 entry uuid PRIMARY KEY, operator_id uuid NOT NULL, ticket uuid, action text NOT NULL,
 purpose text NOT NULL, result int NOT NULL, at_ms bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS privacy_recent ON privacy_log(at_ms DESC);
CREATE TABLE IF NOT EXISTS privacy_applied(
 event_id uuid PRIMARY KEY, at_ms bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS privacy_disposals(
 ticket uuid PRIMARY KEY, erased bigint NOT NULL, review_at bigint NOT NULL,
 processor text NOT NULL DEFAULT 'pending' CHECK(processor IN ('pending','sent','ack','na')),
 retired bigint, updated bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS privacy_sweep(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), ran bigint NOT NULL, counts jsonb NOT NULL
);
CREATE OR REPLACE FUNCTION expire_ticket_grants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status<>'handling' THEN
  UPDATE privacy_grants SET state='expired' WHERE ticket=NEW.id AND state IN ('pending','approved');
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS stop_case_access ON learner_cases;
CREATE TRIGGER stop_case_access AFTER UPDATE OF status ON learner_cases FOR EACH ROW EXECUTE FUNCTION expire_ticket_grants();
