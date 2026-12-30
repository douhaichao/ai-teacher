CREATE TABLE IF NOT EXISTS reader_state(
  space uuid NOT NULL, student uuid NOT NULL, book text NOT NULL, edition text NOT NULL,
  page integer NOT NULL CHECK(page>=1), reached integer NOT NULL CHECK(reached>=page),
  finished bigint, updated bigint NOT NULL, quiz jsonb, answers jsonb,
  PRIMARY KEY(space,student,book,edition),
  FOREIGN KEY(space,student) REFERENCES members(space,actor),
  CHECK(quiz IS NULL OR finished IS NOT NULL), CHECK(answers IS NULL OR quiz IS NOT NULL)
);
ALTER TABLE reader_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE reader_state FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reader_self ON reader_state;
CREATE POLICY reader_self ON reader_state USING(
  current_setting('pilot.owner',true)='no' AND space=current_setting('pilot.space',true)::uuid
  AND student=ANY(current_setting('pilot.visible',true)::uuid[])
);
GRANT SELECT,INSERT,UPDATE ON reader_state TO pilot_work;
CREATE TABLE IF NOT EXISTS reader_jobs(
  space uuid NOT NULL, student uuid NOT NULL, job uuid PRIMARY KEY, creator uuid NOT NULL,
  request uuid NOT NULL, fingerprint text NOT NULL, scheduled int NOT NULL,
  grade int NOT NULL CHECK(grade BETWEEN 1 AND 9), book text NOT NULL, edition text NOT NULL,
  first_page int NOT NULL CHECK(first_page>=1), last_page int NOT NULL CHECK(last_page>=first_page),
  page int NOT NULL DEFAULT 1, reached int NOT NULL DEFAULT 0,
  created bigint NOT NULL, updated bigint NOT NULL, finished bigint, quiz jsonb,
  submitted bigint, answers jsonb, task uuid, cancelled bigint,
  FOREIGN KEY(space,student) REFERENCES members(space,actor),
  FOREIGN KEY(space,student,task) REFERENCES assignments(space,student,id),
  UNIQUE(space,request,scheduled),
  CHECK(page>=1 AND page<=greatest(reached,1) AND reached BETWEEN 0 AND last_page-first_page+1),
  CHECK(finished IS NULL OR reached=last_page-first_page+1),
  CHECK(quiz IS NULL OR finished IS NOT NULL),
  CHECK((answers IS NULL AND task IS NULL AND submitted IS NULL) OR
        (answers IS NOT NULL AND task IS NOT NULL AND submitted IS NOT NULL AND quiz IS NOT NULL)),
  CHECK(cancelled IS NULL OR reached=0)
);
CREATE UNIQUE INDEX IF NOT EXISTS reading_book_day ON reader_jobs(space,student,scheduled,book) WHERE cancelled IS NULL;
ALTER TABLE reader_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE reader_jobs FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reader_member ON reader_jobs;
CREATE POLICY reader_member ON reader_jobs USING(
  space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[])
);
GRANT SELECT,INSERT,UPDATE ON reader_jobs TO pilot_work;
ALTER TABLE reader_jobs ADD COLUMN IF NOT EXISTS teacher jsonb;
ALTER TABLE reader_jobs ADD COLUMN IF NOT EXISTS writing jsonb;
ALTER TABLE reader_jobs ADD COLUMN IF NOT EXISTS lesson_cursor jsonb;
ALTER TABLE reader_jobs ADD COLUMN IF NOT EXISTS lesson_help boolean NOT NULL DEFAULT false;
ALTER TABLE reader_jobs ADD COLUMN IF NOT EXISTS lesson_lock boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS reader_one_check ON reader_jobs(space,student)
  WHERE lesson_lock AND submitted IS NULL AND cancelled IS NULL;
ALTER TABLE reader_state ADD COLUMN IF NOT EXISTS writing jsonb;
CREATE UNIQUE INDEX IF NOT EXISTS reading_teacher_language_day
  ON reader_jobs(space,student,scheduled,(split_part(book,'-',1))) WHERE teacher IS NOT NULL AND cancelled IS NULL;
DROP INDEX IF EXISTS reading_teacher_day;
CREATE TABLE IF NOT EXISTS reader_tutor(
  space uuid NOT NULL,student uuid NOT NULL,paused boolean NOT NULL,updated bigint NOT NULL,
  PRIMARY KEY(space,student),FOREIGN KEY(space,student) REFERENCES members(space,actor));
ALTER TABLE reader_tutor ADD COLUMN IF NOT EXISTS zh_level smallint NOT NULL DEFAULT -1 CHECK(zh_level BETWEEN -1 AND 2);
ALTER TABLE reader_tutor ADD COLUMN IF NOT EXISTS en_level smallint NOT NULL DEFAULT -1 CHECK(en_level BETWEEN -1 AND 2);
ALTER TABLE reader_tutor ADD COLUMN IF NOT EXISTS journey boolean NOT NULL DEFAULT false;
ALTER TABLE reader_tutor ENABLE ROW LEVEL SECURITY;
ALTER TABLE reader_tutor FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reader_coach ON reader_tutor;
CREATE POLICY reader_coach ON reader_tutor USING(
  space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[])
) WITH CHECK(current_setting('pilot.owner',true)='yes' AND space=current_setting('pilot.space',true)::uuid
  AND student=ANY(current_setting('pilot.visible',true)::uuid[]));
GRANT SELECT,INSERT,UPDATE ON reader_tutor TO pilot_work;
