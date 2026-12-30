-- Independent, additive schema. Do not change the application's pilot_version.
CREATE SCHEMA IF NOT EXISTS tutor;
CREATE TABLE IF NOT EXISTS tutor.meta (
  singleton boolean PRIMARY KEY CHECK (singleton), version integer NOT NULL
);
INSERT INTO tutor.meta VALUES (true,1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS tutor.prefs (
  space uuid NOT NULL, student uuid NOT NULL, subject text NOT NULL CHECK(subject='数学'),
  mode text NOT NULL CHECK(mode IN ('off','preview','auto')), minutes smallint NOT NULL CHECK(minutes IN (10,15)),
  covered text[] NOT NULL, revision uuid NOT NULL, updated bigint NOT NULL,
  PRIMARY KEY(space,student,subject), FOREIGN KEY(space,student) REFERENCES public.members(space,actor)
);
CREATE TABLE IF NOT EXISTS tutor.daily (
  space uuid NOT NULL, student uuid NOT NULL, local_day int NOT NULL, skipped boolean NOT NULL DEFAULT false,
  task uuid, source text, updated bigint NOT NULL,
  PRIMARY KEY(space,student,local_day), UNIQUE(space,student,source),
  FOREIGN KEY(space,student) REFERENCES public.members(space,actor),
  FOREIGN KEY(space,student,task) REFERENCES public.assignments(space,student,id)
);
CREATE TABLE IF NOT EXISTS tutor.intervals (
  space uuid NOT NULL, student uuid NOT NULL, request uuid NOT NULL, task uuid NOT NULL,
  session_tag text NOT NULL, started bigint NOT NULL, ended bigint NOT NULL,
  CHECK(ended>=started AND ended-started<=30000),
  PRIMARY KEY(space,student,request), FOREIGN KEY(space,student,task) REFERENCES public.assignments(space,student,id)
);
CREATE INDEX IF NOT EXISTS tutor_activity ON tutor.intervals(space,student,ended);
GRANT USAGE ON SCHEMA tutor TO pilot_work;
