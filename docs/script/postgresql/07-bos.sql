CREATE SCHEMA IF NOT EXISTS bos;
REVOKE ALL ON SCHEMA bos FROM PUBLIC;
CREATE TABLE IF NOT EXISTS bos.meta (
  version int PRIMARY KEY CHECK(version=1), started bigint NOT NULL, practice_started bigint
);
CREATE TABLE IF NOT EXISTS bos.birth (
  actor uuid PRIMARY KEY REFERENCES public.accounts(id) ON DELETE CASCADE,
  created bigint, channel text NOT NULL, initial text NOT NULL
);
CREATE INDEX IF NOT EXISTS births_by_date ON bos.birth(created);
CREATE TABLE IF NOT EXISTS bos.checks (
  round uuid PRIMARY KEY, space uuid NOT NULL, student uuid NOT NULL,
  created bigint NOT NULL, grade int NOT NULL, subject text NOT NULL,
  total int NOT NULL, right_count int NOT NULL,
  FOREIGN KEY(space,student) REFERENCES public.members(space,actor) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS checks_by_date ON bos.checks(created);
CREATE TABLE IF NOT EXISTS bos.audit (
  request uuid PRIMARY KEY, actor uuid, action text NOT NULL, status int NOT NULL,
  created bigint NOT NULL, criteria jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS ops_audit_by_time ON bos.audit(created);
REVOKE ALL ON ALL TABLES IN SCHEMA bos FROM PUBLIC;
CREATE TABLE IF NOT EXISTS bos.promo_info(
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), started bigint NOT NULL
);
CREATE TABLE IF NOT EXISTS bos.promo_seen(
  d text NOT NULL, digest text NOT NULL, hits int NOT NULL, registrations int NOT NULL,
  PRIMARY KEY(d,digest)
);
CREATE TABLE IF NOT EXISTS bos.promo_days(
  d text NOT NULL, src text NOT NULL, pv bigint NOT NULL, uv bigint NOT NULL,
  PRIMARY KEY(d,src)
);
CREATE TABLE IF NOT EXISTS bos.promo_join(
  actor uuid PRIMARY KEY REFERENCES public.accounts(id) ON DELETE CASCADE,
  src text NOT NULL, converted boolean NOT NULL
);
REVOKE ALL ON ALL TABLES IN SCHEMA bos FROM PUBLIC;
