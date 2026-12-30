-- The control plane is private. Only scoped work runs as pilot_work.
CREATE ROLE pilot_work NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE TABLE accounts (
  id uuid PRIMARY KEY, login text UNIQUE NOT NULL, verifier text, demo boolean NOT NULL DEFAULT false
);
CREATE TABLE spaces (
  id uuid PRIMARY KEY, label text NOT NULL, kind text NOT NULL CHECK(kind IN ('family','school')),
  owner uuid NOT NULL REFERENCES accounts, demo boolean NOT NULL, created bigint NOT NULL
);
CREATE TABLE members (
  space uuid REFERENCES spaces, actor uuid REFERENCES accounts, label text NOT NULL, role text CHECK(role IN ('owner','student')),
  grade int, joined bigint NOT NULL, revoked bigint, revision int NOT NULL DEFAULT 1,
  PRIMARY KEY(space,actor), CHECK(role='owner' OR grade BETWEEN 1 AND 9)
);
CREATE UNIQUE INDEX owner_only ON members(space) WHERE role='owner';
CREATE TABLE sessions (
  digest text PRIMARY KEY, stamp uuid NOT NULL, actor uuid REFERENCES accounts, space uuid, expires bigint NOT NULL,
  FOREIGN KEY(space,actor) REFERENCES members
);
CREATE TABLE invites (
  id uuid PRIMARY KEY, space uuid REFERENCES spaces, label text NOT NULL, grade int NOT NULL CHECK(grade BETWEEN 1 AND 9),
  ticket text UNIQUE NOT NULL, guardian text UNIQUE, issued bigint NOT NULL, expires bigint NOT NULL,
  approved bigint, accepted uuid REFERENCES accounts, revoked bigint, withdrawal text UNIQUE, policy text NOT NULL
);
CREATE TABLE orders (
  space uuid REFERENCES spaces, id uuid PRIMARY KEY, request uuid NOT NULL, kind text NOT NULL,
  amount int NOT NULL CHECK(amount>=0), created bigint NOT NULL, status text NOT NULL, paid bigint, refunded bigint,
  UNIQUE(space,request), UNIQUE(space,id)
);
CREATE TABLE receipts (
  provider text NOT NULL, event text NOT NULL, txn text UNIQUE NOT NULL, ordered uuid UNIQUE NOT NULL REFERENCES orders,
  amount int NOT NULL, paid bigint NOT NULL, PRIMARY KEY(provider,event)
);
CREATE TABLE outbox (
  ordered uuid PRIMARY KEY REFERENCES orders, delivered bigint
);
CREATE TABLE periods (
  space uuid NOT NULL, ordered uuid PRIMARY KEY, starts bigint NOT NULL, ends bigint NOT NULL, cancelled bigint,
  FOREIGN KEY(space,ordered) REFERENCES orders(space,id), CHECK(ends>starts)
);
CREATE TABLE audit (
  id bigserial PRIMARY KEY, space uuid REFERENCES spaces, actor uuid REFERENCES accounts, action text NOT NULL,
  object uuid, created bigint NOT NULL
);
CREATE TABLE bundles (
  space uuid REFERENCES spaces, id uuid NOT NULL, request uuid NOT NULL, fingerprint text NOT NULL, content jsonb NOT NULL,
  created bigint NOT NULL, PRIMARY KEY(space,id), UNIQUE(space,request)
);
CREATE TABLE assignments (
  space uuid, student uuid, id uuid NOT NULL, bundle uuid NOT NULL, created bigint NOT NULL, completed bigint,
  progress jsonb NOT NULL DEFAULT '{}', PRIMARY KEY(space,student,id), UNIQUE(space,student,bundle),
  FOREIGN KEY(space,student) REFERENCES members, FOREIGN KEY(space,bundle) REFERENCES bundles
);
CREATE TABLE variants (
  space uuid, student uuid, task uuid, question int NOT NULL, entry jsonb NOT NULL, created bigint NOT NULL,
  PRIMARY KEY(space,student,task,question), FOREIGN KEY(space,student,task) REFERENCES assignments
);
CREATE TABLE evidence (
  space uuid, student uuid, task uuid NOT NULL, question int NOT NULL, request uuid NOT NULL, fingerprint text NOT NULL,
  id uuid NOT NULL, seq bigserial, entry jsonb NOT NULL, created bigint NOT NULL, PRIMARY KEY(space,student,request),
  FOREIGN KEY(space,student,task) REFERENCES assignments
);
CREATE TABLE beans (
  space uuid, student uuid, request uuid NOT NULL, product text NOT NULL, delta int NOT NULL, created bigint NOT NULL,
  PRIMARY KEY(space,student,request), FOREIGN KEY(space,student) REFERENCES members,
  CHECK ((product='reward' AND delta=20) OR (product IN ('meal','treat','bed','hut','wave') AND delta<0))
);
CREATE TABLE usage (
  space uuid, student uuid, request uuid NOT NULL, purpose text NOT NULL, ordered uuid NOT NULL, evidence uuid NOT NULL,
  reserved int NOT NULL CHECK(reserved>=0), cost int, tokens jsonb, created bigint NOT NULL,
  PRIMARY KEY(space,student,request), FOREIGN KEY(space,student) REFERENCES members, FOREIGN KEY(space,ordered) REFERENCES orders(space,id)
);
CREATE TABLE pilot_version (version int PRIMARY KEY);
INSERT INTO pilot_version VALUES(1);

ALTER TABLE assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY active_member ON assignments USING (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]))
  WITH CHECK (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]));
GRANT SELECT, INSERT ON assignments TO pilot_work;

ALTER TABLE variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE variants FORCE ROW LEVEL SECURITY;
CREATE POLICY active_member ON variants USING (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]))
  WITH CHECK (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]));
GRANT SELECT, INSERT ON variants TO pilot_work;

ALTER TABLE evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE evidence FORCE ROW LEVEL SECURITY;
CREATE POLICY active_member ON evidence USING (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]))
  WITH CHECK (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]));
GRANT SELECT, INSERT ON evidence TO pilot_work;

ALTER TABLE beans ENABLE ROW LEVEL SECURITY;
ALTER TABLE beans FORCE ROW LEVEL SECURITY;
CREATE POLICY active_member ON beans USING (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]))
  WITH CHECK (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]));
GRANT SELECT, INSERT ON beans TO pilot_work;

ALTER TABLE usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage FORCE ROW LEVEL SECURITY;
CREATE POLICY active_member ON usage USING (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]))
  WITH CHECK (space=current_setting('pilot.space',true)::uuid AND student=ANY(current_setting('pilot.visible',true)::uuid[]));
GRANT SELECT, INSERT ON usage TO pilot_work;

ALTER TABLE bundles ENABLE ROW LEVEL SECURITY;
ALTER TABLE bundles FORCE ROW LEVEL SECURITY;
CREATE POLICY active_member ON bundles USING (space=current_setting('pilot.space',true)::uuid AND current_setting('pilot.owner',true)='yes')
  WITH CHECK (space=current_setting('pilot.space',true)::uuid AND current_setting('pilot.owner',true)='yes');
GRANT SELECT, INSERT ON bundles TO pilot_work;

GRANT UPDATE(progress,completed) ON assignments TO pilot_work;
GRANT UPDATE(cost,tokens) ON usage TO pilot_work;
GRANT USAGE ON SEQUENCE evidence_seq_seq TO pilot_work;
CREATE FUNCTION assigned_content(target uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER
  SET search_path = pg_catalog,public AS $$
  SELECT b.content FROM public.bundles b JOIN public.assignments a ON a.space=b.space AND a.bundle=b.id
  WHERE a.id=target AND a.space=current_setting('pilot.space',true)::uuid
    AND a.student=ANY(current_setting('pilot.visible',true)::uuid[]) $$;
REVOKE ALL ON FUNCTION assigned_content(uuid) FROM public;
GRANT EXECUTE ON FUNCTION assigned_content(uuid) TO pilot_work;
