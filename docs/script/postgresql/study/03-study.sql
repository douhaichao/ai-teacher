CREATE SCHEMA IF NOT EXISTS study;
GRANT USAGE ON SCHEMA study TO pilot_work;
CREATE TABLE IF NOT EXISTS study.preferences (
  space uuid NOT NULL,student uuid NOT NULL,consent boolean NOT NULL,version uuid NOT NULL,
  PRIMARY KEY(space,student),FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);
CREATE TABLE IF NOT EXISTS study.signals (
  space uuid NOT NULL,student uuid NOT NULL,grade int NOT NULL,pack text NOT NULL,revision text NOT NULL,
  idx int NOT NULL,round text NOT NULL,wrong boolean NOT NULL,at bigint NOT NULL,
  PRIMARY KEY(space,student,revision,idx,round),FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);
CREATE INDEX IF NOT EXISTS signal_expiry ON study.signals(at);
CREATE TABLE IF NOT EXISTS study.materials (
  space uuid NOT NULL REFERENCES public.spaces,id uuid NOT NULL,digest text NOT NULL,title text NOT NULL,
  pages int NOT NULL,outline jsonb NOT NULL,reference text,body bytea,created bigint NOT NULL,
  PRIMARY KEY(space,id),UNIQUE(space,digest)
);
CREATE TABLE IF NOT EXISTS study.lessons (
  space uuid NOT NULL,student uuid NOT NULL,id uuid NOT NULL,grade int NOT NULL,subject text NOT NULL,
  source uuid,detail jsonb NOT NULL,updated bigint NOT NULL,revision uuid NOT NULL,
  PRIMARY KEY(space,student,id),FOREIGN KEY(space,student) REFERENCES public.members(space,actor),
  FOREIGN KEY(space,source) REFERENCES study.materials(space,id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS study.choices (
  space uuid NOT NULL,student uuid NOT NULL,grade int NOT NULL,today int NOT NULL,
  selection jsonb NOT NULL,version uuid NOT NULL,
  PRIMARY KEY(space,student,grade),FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);
CREATE TABLE IF NOT EXISTS study.stock (
  space uuid NOT NULL,student uuid NOT NULL,mark text NOT NULL,allocation text NOT NULL,
  seen boolean NOT NULL,at bigint NOT NULL,
  PRIMARY KEY(space,student,mark),FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);

CREATE TABLE IF NOT EXISTS study.policy (
  singleton boolean PRIMARY KEY CHECK(singleton),generation bigint NOT NULL,tag text NOT NULL
);

-- Immutable snapshots of confirmed versions. Old references follow source deletion too.
CREATE TABLE IF NOT EXISTS study.lesson_versions (
  space uuid NOT NULL,student uuid NOT NULL,id uuid NOT NULL,grade int NOT NULL,subject text NOT NULL,
  source uuid,detail jsonb NOT NULL,updated bigint NOT NULL,revision uuid NOT NULL,
  PRIMARY KEY(space,student,id,revision),
  FOREIGN KEY(space,student,id) REFERENCES study.lessons(space,student,id) ON DELETE CASCADE,
  FOREIGN KEY(space,source) REFERENCES study.materials(space,id) ON DELETE CASCADE
);
-- One parent-selected, read-only line per learner and active lesson. No original PDF in this table.
CREATE TABLE IF NOT EXISTS study.clips (
  space uuid,student uuid,lesson uuid,revision uuid NOT NULL,token uuid NOT NULL,
  selection jsonb NOT NULL,created bigint NOT NULL,PRIMARY KEY(space,student,lesson),
  FOREIGN KEY(space,student,lesson,revision) REFERENCES study.lesson_versions(space,student,id,revision) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS study.grant_versions (
  generation bigint PRIMARY KEY, tag text NOT NULL, observed bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS study.rounds(
  space uuid,student uuid,task uuid,idx int,correction uuid,due bigint,
  round uuid NOT NULL UNIQUE, position int NOT NULL, mark text NOT NULL, shape text NOT NULL,
  material text, grant_hash text, slot text, exposed bigint, first_event uuid, first_result text,
  decision text, assisted boolean NOT NULL DEFAULT false, updated bigint NOT NULL,
  PRIMARY KEY(space,student,task,idx,correction,due),
  UNIQUE(space,student,mark),
  FOREIGN KEY(space,student,task) REFERENCES public.assignments
);

CREATE TABLE IF NOT EXISTS study.plans(
  space uuid,student uuid,grade int,preferences jsonb NOT NULL,version uuid NOT NULL,
  PRIMARY KEY(space,student,grade), FOREIGN KEY(space,student) REFERENCES public.members
);
CREATE TABLE IF NOT EXISTS study.papers(
  space uuid,student uuid,id uuid NOT NULL, local_day int NOT NULL,
  request uuid NOT NULL, version text NOT NULL, issued bigint NOT NULL, grade int NOT NULL,
  parts jsonb NOT NULL, paused boolean NOT NULL DEFAULT false, settled bigint,
  PRIMARY KEY(space,student,id), UNIQUE(space,student,local_day), UNIQUE(space,student,request),
  FOREIGN KEY(space,student) REFERENCES public.members
);
-- A writer from an older build cannot credit a child for each section, even if it skips the new code.
CREATE OR REPLACE FUNCTION study.guard_credit() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path=pg_catalog,public AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM public.assignments a JOIN public.bundles b ON b.space=a.space AND b.id=a.bundle
    WHERE a.space=NEW.space AND a.student=NEW.student AND a.id=NEW.request AND b.content ? 'paper') THEN
    RAISE EXCEPTION 'section has no standalone credit';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS paper_credit ON public.beans;
CREATE TRIGGER paper_credit BEFORE INSERT ON public.beans FOR EACH ROW EXECUTE FUNCTION study.guard_credit();

-- Open responses are kept apart from scored assignments, model prompts and reports.
CREATE TABLE IF NOT EXISTS study.fieldwork (
 space uuid NOT NULL, student uuid NOT NULL, grade int NOT NULL, epoch bigint NOT NULL,
 code text NOT NULL, id uuid NOT NULL UNIQUE, assigned bigint NOT NULL,
 work jsonb, submitted bigint, feedback jsonb, reviewed bigint,
 PRIMARY KEY(space,student,grade,epoch,code), FOREIGN KEY(space,student) REFERENCES public.members,
 CHECK ((work IS NULL)=(submitted IS NULL) AND (feedback IS NULL)=(reviewed IS NULL)
   AND (reviewed IS NULL OR submitted IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS study.observations (
 space uuid NOT NULL, student uuid NOT NULL, grade int NOT NULL, epoch bigint NOT NULL,
 id uuid PRIMARY KEY, started bigint NOT NULL, goal int NOT NULL CHECK(goal BETWEEN 1 AND 90), stopped bigint,
 FOREIGN KEY(space,student) REFERENCES public.members
);
CREATE UNIQUE INDEX IF NOT EXISTS single_observation ON study.observations(space,student) WHERE stopped IS NULL;
CREATE TABLE IF NOT EXISTS study.coaching (
  space uuid, student uuid, target text, local_day int, kind text,
  state jsonb NOT NULL, updated bigint NOT NULL,
  PRIMARY KEY(space,student,target,local_day,kind),
  FOREIGN KEY(space,student) REFERENCES public.members
);
CREATE TABLE IF NOT EXISTS study.model_calls (
  space uuid,student uuid,request uuid,local_day int NOT NULL,target text NOT NULL,
  path text NOT NULL,created bigint NOT NULL,PRIMARY KEY(space,student,request),
  UNIQUE(space,student,local_day,target),
  FOREIGN KEY(space,student,request) REFERENCES public.usage
);

CREATE TABLE IF NOT EXISTS study.shortage (
  space uuid,student uuid,task uuid,idx int,correction uuid,due bigint,
  PRIMARY KEY(space,student,task,idx,correction,due),
  FOREIGN KEY(space,student,task) REFERENCES public.assignments
);

-- Drafts are outside the marked assignment stream. Exams reference licensed items by revision.
CREATE TABLE IF NOT EXISTS study.exams (
  space uuid,student uuid,id uuid,grade int NOT NULL,request uuid NOT NULL,version text NOT NULL,
  created bigint NOT NULL,plan jsonb NOT NULL,state jsonb NOT NULL,revision uuid NOT NULL,
  closed bigint,PRIMARY KEY(space,student,id),UNIQUE(space,student,request),
  FOREIGN KEY(space,student) REFERENCES public.members
);
CREATE TABLE IF NOT EXISTS study.exam_days (
  space uuid,student uuid,local_day int,paper uuid NOT NULL,seconds int NOT NULL,
  PRIMARY KEY(space,student,local_day),
  FOREIGN KEY(space,student,paper) REFERENCES study.exams
);

CREATE TABLE IF NOT EXISTS study.exam_intervals (
  space uuid,student uuid,request uuid,paper uuid NOT NULL,tag text NOT NULL,started bigint NOT NULL,ended bigint NOT NULL,
  PRIMARY KEY(space,student,request),CHECK(ended-started BETWEEN 0 AND 30000),
  FOREIGN KEY(space,student,paper) REFERENCES study.exams
);
CREATE INDEX IF NOT EXISTS exam_elapsed ON study.exam_intervals(space,student,ended);

-- Optional content-pool rehearsal. Never store test items or answers in the family ledger.
CREATE TABLE IF NOT EXISTS study.pool_holds (
  space uuid NOT NULL, student uuid NOT NULL, request uuid NOT NULL, purpose text NOT NULL,
  token text NOT NULL, marks text[] NOT NULL, status text NOT NULL CHECK(status in ('held','seen','released')),
  PRIMARY KEY(space, student, request), FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);

-- Local release policy is service-owned. Family roles have no access to these tables.
CREATE TABLE IF NOT EXISTS study.tutor_policy(
  singleton boolean PRIMARY KEY CHECK(singleton), revision uuid NOT NULL, config jsonb NOT NULL,
  updated bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS study.tutor_changes(
  revision uuid PRIMARY KEY, previous uuid, at bigint NOT NULL, operator uuid,
  stage text NOT NULL, reason text NOT NULL, entry text NOT NULL, protocol text NOT NULL
);

-- One active state per learner and scoped skill. No prompt, answer, or raw chat.
CREATE TABLE IF NOT EXISTS study.verification_gaps(
  space uuid NOT NULL,student uuid NOT NULL,grade int NOT NULL CHECK(grade BETWEEN 1 AND 9),
  topic text NOT NULL,revision text NOT NULL,stage text NOT NULL,reason text NOT NULL,
  status text NOT NULL CHECK(status IN ('open','blocked','ready','resolved')),
  opened bigint NOT NULL,updated bigint NOT NULL,
  PRIMARY KEY(space,student,grade,topic),FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);

CREATE TABLE IF NOT EXISTS study.grade_scope(
  space uuid NOT NULL,student uuid NOT NULL,grade int NOT NULL CHECK(grade BETWEEN 1 AND 9),
  revision uuid NOT NULL,policy jsonb NOT NULL,updated bigint NOT NULL,
  PRIMARY KEY(space,student,grade),FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);

CREATE TABLE IF NOT EXISTS study.grade_supplements(
  space uuid NOT NULL,student uuid NOT NULL,grade int NOT NULL CHECK(grade BETWEEN 1 AND 9),
  request uuid NOT NULL,topic text NOT NULL,grant_id uuid NOT NULL,version text NOT NULL,
  level int NOT NULL CHECK(level BETWEEN 1 AND 3),created bigint NOT NULL,
  state text NOT NULL CHECK(state IN ('request','draft','approved','rejected','failed')),
  item jsonb, PRIMARY KEY(space,student,request),
  FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);
CREATE INDEX IF NOT EXISTS grade_supplement_by_topic ON study.grade_supplements(space,student,grade,grant_id);

-- Short checks are observations only, never homework, grades or mastery events.
CREATE TABLE IF NOT EXISTS study.skill_checks(
 space uuid NOT NULL,student uuid NOT NULL,grade int NOT NULL CHECK(grade BETWEEN 1 AND 9),
 topic text NOT NULL,permission uuid NOT NULL,source uuid NOT NULL,
 phase text NOT NULL CHECK(phase IN ('probe','repair')),request uuid NOT NULL,
 fingerprint text NOT NULL,confidence text NOT NULL CHECK(confidence IN ('unsure','condition','rule','steps')),
 correct boolean NOT NULL,created bigint NOT NULL,
 PRIMARY KEY(space,student,permission,phase),UNIQUE(space,student,request),
 FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);
CREATE INDEX IF NOT EXISTS checks_for_learner ON study.skill_checks(space,student,grade);

-- S14. Only a category and its confidence survive each coaching turn.
CREATE TABLE IF NOT EXISTS study.guide_steps(
  space uuid NOT NULL, student uuid NOT NULL, grade int NOT NULL, topic text NOT NULL, grant_id uuid NOT NULL,
  task uuid NOT NULL, source uuid NOT NULL, step int NOT NULL CHECK(step BETWEEN 1 AND 3),
  signal text NOT NULL CHECK(signal IN ('condition','rule','steps','unsure','ready')),
  method text NOT NULL CHECK(method IN ('choice','phrase')), request uuid NOT NULL, created bigint NOT NULL,
  PRIMARY KEY(space,student,source,step), UNIQUE(space,student,request),
  FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);
CREATE TABLE IF NOT EXISTS study.teacher_budget(
  space uuid NOT NULL, student uuid NOT NULL, author uuid NOT NULL, revision uuid NOT NULL, binding text NOT NULL,
  enabled boolean NOT NULL, daily int NOT NULL, ceiling int NOT NULL, updated bigint NOT NULL,
  PRIMARY KEY(space,student), FOREIGN KEY(space,student) REFERENCES public.members(space,actor),
  FOREIGN KEY(space,author) REFERENCES public.members(space,actor),
  CHECK(daily>=0 AND daily<=ceiling AND (NOT enabled OR daily>0))
);
CREATE TABLE IF NOT EXISTS study.auto_fills(
  space uuid NOT NULL, student uuid NOT NULL, request uuid NOT NULL, revision uuid NOT NULL,
  local_day int NOT NULL, created bigint NOT NULL,
  PRIMARY KEY(space,student,local_day), UNIQUE(space,student,request),
  FOREIGN KEY(space,student,request) REFERENCES public.usage(space,student,request)
);

-- S15. No pupil text, prompts, model prose or correct answers in the dialogue ledger.
CREATE TABLE IF NOT EXISTS study.reason_policy(
 space uuid NOT NULL, student uuid NOT NULL, author uuid NOT NULL, revision uuid NOT NULL,
 binding text NOT NULL, dialogue boolean NOT NULL, review_key uuid, daily int NOT NULL,
 ceiling int NOT NULL, updated bigint NOT NULL,
 PRIMARY KEY(space,student), FOREIGN KEY(space,student) REFERENCES public.members(space,actor),
 FOREIGN KEY(space,author) REFERENCES public.members(space,actor),
 CHECK(daily>=0 AND daily<=ceiling AND (NOT dialogue OR daily>0))
);
-- Current grants store consent only. Old caps remain available for migration audit.
ALTER TABLE study.reason_policy ALTER COLUMN daily DROP NOT NULL;
ALTER TABLE study.reason_policy ALTER COLUMN ceiling DROP NOT NULL;
CREATE TABLE IF NOT EXISTS study.reason_turns(
 space uuid NOT NULL, student uuid NOT NULL, request uuid NOT NULL, task uuid NOT NULL,
 source uuid NOT NULL, grant_id uuid NOT NULL, revision uuid NOT NULL, turn int NOT NULL,
 signal text CHECK(signal IN ('rule','condition','steps','unsure','ready')),
 approach text NOT NULL, state text NOT NULL CHECK(state IN ('reserved','shown','blocked')),
 created bigint NOT NULL, PRIMARY KEY(space,student,request),
 FOREIGN KEY(space,student,request) REFERENCES public.usage(space,student,request),
 CHECK(turn BETWEEN 1 AND 5)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_reason_turn ON study.reason_turns(space,student,source,turn)
 WHERE state IN ('reserved','shown');
