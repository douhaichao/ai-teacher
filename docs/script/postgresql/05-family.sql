-- Only installed on a loopback Family portal with the native extension.
CREATE TABLE IF NOT EXISTS family_agents (
  space uuid, student uuid, enabled boolean NOT NULL DEFAULT false, trust boolean NOT NULL DEFAULT false,
  PRIMARY KEY(space,student), FOREIGN KEY(space,student) REFERENCES members
);
CREATE TABLE IF NOT EXISTS family_devices (
  id uuid PRIMARY KEY, space uuid, student uuid, digest text UNIQUE NOT NULL, previous text,
  proof text NOT NULL, label text NOT NULL, until_ms bigint NOT NULL, used bigint NOT NULL,
  sid text UNIQUE NOT NULL, FOREIGN KEY(space,student) REFERENCES family_agents
);
CREATE TABLE IF NOT EXISTS family_tutor_profile (
  space uuid, student uuid, grade int, style text NOT NULL DEFAULT 'guide',
  focus text NOT NULL DEFAULT '', current_chat text NOT NULL DEFAULT '', cleared bigint NOT NULL DEFAULT 0,
  revision int NOT NULL DEFAULT 0,
  PRIMARY KEY(space,student,grade), FOREIGN KEY(space,student) REFERENCES family_agents
);
CREATE TABLE IF NOT EXISTS family_tutor_threads (
  space uuid, student uuid, grade int, chat text, draft text NOT NULL DEFAULT '', version int NOT NULL DEFAULT 0,
  card jsonb, favorite boolean NOT NULL DEFAULT false, updated bigint NOT NULL,
  PRIMARY KEY(space,student,grade,chat), FOREIGN KEY(space,student,grade) REFERENCES family_tutor_profile
);
CREATE TABLE IF NOT EXISTS family_tutor_calls (
  space uuid, student uuid, grade int, request uuid, fingerprint text NOT NULL, chat text, turn_id text,
  message text, created bigint NOT NULL, state text NOT NULL, sample boolean NOT NULL,
  PRIMARY KEY(space,student,request), FOREIGN KEY(space,student,grade) REFERENCES family_tutor_profile
);
ALTER TABLE family_tutor_calls ADD COLUMN IF NOT EXISTS topic text;
CREATE INDEX IF NOT EXISTS family_calls_by_chat ON family_tutor_calls(space,student,chat,created);
CREATE OR REPLACE FUNCTION family_revoke_student() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM family_devices WHERE space=NEW.space AND student=NEW.actor;
  UPDATE family_agents SET enabled=false, trust=false WHERE space=NEW.space AND student=NEW.actor;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS family_unbind ON members;
CREATE TRIGGER family_unbind AFTER UPDATE OF revoked ON members FOR EACH ROW
  WHEN (NEW.revoked IS NOT NULL) EXECUTE FUNCTION family_revoke_student();

-- S17.2. The paper snapshot lives only here. Request receipts never contain answers.
ALTER TABLE family_agents ADD COLUMN IF NOT EXISTS paper_ai boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS family_days (
  space uuid, student uuid, today int, grade int NOT NULL, plan jsonb NOT NULL, created bigint NOT NULL,
  PRIMARY KEY(space,student,today), FOREIGN KEY(space,student) REFERENCES family_agents
);
CREATE TABLE IF NOT EXISTS family_sheets (
  space uuid, student uuid, id uuid, grade int NOT NULL, today int NOT NULL, opened bigint NOT NULL,
  state text NOT NULL CHECK(state IN ('open','paused','done','void')), formal boolean NOT NULL,
  version int NOT NULL DEFAULT 0, snapshot jsonb NOT NULL, ended bigint,
  PRIMARY KEY(space,student,id), FOREIGN KEY(space,student) REFERENCES family_agents
);
CREATE UNIQUE INDEX IF NOT EXISTS family_sheets_live ON family_sheets(space,student) WHERE state='open';
CREATE TABLE IF NOT EXISTS family_sheet_receipts (
  space uuid, student uuid, request uuid, signature text NOT NULL, sheet uuid NOT NULL,
  PRIMARY KEY(space,student,request), FOREIGN KEY(space,student,sheet) REFERENCES family_sheets
);
CREATE TABLE IF NOT EXISTS family_fill (
  space uuid, student uuid, request uuid, today int NOT NULL, skill text NOT NULL, created bigint NOT NULL,
  state text NOT NULL, details jsonb NOT NULL, PRIMARY KEY(space,student,request),
  FOREIGN KEY(space,student) REFERENCES family_agents
);
CREATE INDEX IF NOT EXISTS family_fill_scope ON family_fill(space,student,skill,today);

-- S17.3. Only the current ruling lives with the mark. Preserve revision history.
CREATE TABLE IF NOT EXISTS family_rulings (
  space uuid, student uuid, request uuid, actor uuid NOT NULL, grade int NOT NULL,
  ref uuid NOT NULL, idx int NOT NULL, part text NOT NULL, revision int NOT NULL,
  verdict text NOT NULL, reason text NOT NULL, signature text NOT NULL, created bigint NOT NULL,
  PRIMARY KEY(space,student,request), UNIQUE(space,student,ref,idx,part,revision),
  FOREIGN KEY(space,student) REFERENCES family_agents
);

ALTER TABLE family_tutor_calls ADD COLUMN IF NOT EXISTS card_mark jsonb;

-- S17 真人试卷。试卷照片不入库，只存选中的学科、去标识的题目与本次核对证据。
ALTER TABLE family_agents ADD COLUMN IF NOT EXISTS scan_ok boolean NOT NULL DEFAULT false;
ALTER TABLE family_agents ADD COLUMN IF NOT EXISTS scan_revision int NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS family_scans (
  space uuid, student uuid, grade int NOT NULL, request uuid, actor uuid NOT NULL,
  digest text NOT NULL, subject text NOT NULL, created bigint NOT NULL, state text NOT NULL,
  records jsonb NOT NULL DEFAULT '[]', PRIMARY KEY(space,student,request),
  FOREIGN KEY(space,student) REFERENCES family_agents
);
CREATE UNIQUE INDEX IF NOT EXISTS scan_reuse ON family_scans(space,student,grade,digest) WHERE state IN ('running','done');
CREATE TABLE IF NOT EXISTS family_mastery_rule (
  singleton int PRIMARY KEY CHECK(singleton=1), goal int NOT NULL CHECK(goal BETWEEN 2 AND 5), revision int NOT NULL
);
INSERT INTO family_mastery_rule VALUES(1,2,1) ON CONFLICT DO NOTHING;
-- Scoped homework submissions may snapshot only the public practice-day target.
GRANT SELECT(goal) ON family_mastery_rule TO pilot_work;
CREATE TABLE IF NOT EXISTS family_mastery_award (
  space uuid, student uuid, grade int, point text, request uuid NOT NULL UNIQUE, sheet uuid NOT NULL,
  PRIMARY KEY(space,student,grade,point), FOREIGN KEY(space,student,sheet) REFERENCES family_sheets
);
DO $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='beans'::regclass AND conname='beans_mastery_rule') THEN
   ALTER TABLE beans DROP CONSTRAINT beans_check;
   ALTER TABLE beans ADD CONSTRAINT beans_mastery_rule CHECK (
      (product='reward' AND delta=20) OR (product='mastery' AND delta=1)
      OR (product IN ('meal','treat','bed','hut','wave') AND delta<0));
 END IF;
END $$;

ALTER TABLE family_tutor_threads ADD COLUMN IF NOT EXISTS discipline text NOT NULL DEFAULT '';

-- One metered request pair per learner and Beijing day, independent of device/grade.
-- Only approved items survive. No second copy of the original photo or answer.
CREATE TABLE IF NOT EXISTS family_variant_runs (
  space uuid, student uuid, today int, grade int NOT NULL, request uuid NOT NULL UNIQUE,
  state text NOT NULL CHECK (state IN ('writing','checking','ready','rejected','interrupted')),
  created bigint NOT NULL, proposed int NOT NULL, valid jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY(space,student,today), FOREIGN KEY(space,student) REFERENCES family_agents
);
CREATE INDEX IF NOT EXISTS variant_pool ON family_variant_runs(space,student,grade)
  WHERE state='ready';

-- A region belongs to one learner. It never goes into a public assignment.
CREATE TABLE IF NOT EXISTS family_quiz_region(
  space uuid,student uuid,city text NOT NULL,district text NOT NULL,revision int NOT NULL DEFAULT 1,
  PRIMARY KEY(space,student),FOREIGN KEY(space,student) REFERENCES family_agents
);
ALTER TABLE family_quiz_region ADD COLUMN IF NOT EXISTS local_province text NOT NULL DEFAULT '';
ALTER TABLE family_quiz_region ADD COLUMN IF NOT EXISTS local_school text NOT NULL DEFAULT '';
ALTER TABLE family_tutor_threads ADD COLUMN IF NOT EXISTS teaching_mode jsonb;
ALTER TABLE family_tutor_calls ADD COLUMN IF NOT EXISTS quiz_clue text;
CREATE TABLE IF NOT EXISTS family_quiz_runs(
  space uuid,student uuid,today int,grade int NOT NULL,request uuid UNIQUE NOT NULL,
  created bigint NOT NULL,state text NOT NULL CHECK(state IN ('writing','checking','ready','failed')),
  sheet uuid, PRIMARY KEY(space,student,today),
  FOREIGN KEY(space,student) REFERENCES family_agents,
  FOREIGN KEY(space,student,sheet) REFERENCES family_sheets
);

ALTER TABLE family_agents ADD COLUMN IF NOT EXISTS quiz_ok boolean NOT NULL DEFAULT false;
-- Per-chat unfinished exercise and pending server receipts. Existing records
-- remain unchanged. A missed exercise uses the existing card marking ledger.
ALTER TABLE family_tutor_threads ADD COLUMN IF NOT EXISTS exercise jsonb;
ALTER TABLE family_tutor_calls ADD COLUMN IF NOT EXISTS practice jsonb;
