-- Separate editorial store only. No user, session or family data.
CREATE SCHEMA IF NOT EXISTS editorial;
CREATE TABLE IF NOT EXISTS editorial.meta (
  singleton boolean PRIMARY KEY CHECK(singleton), version int NOT NULL
);
INSERT INTO editorial.meta VALUES(true,1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS editorial.map_version (
  domain text NOT NULL, rev int NOT NULL, digest text NOT NULL, graph jsonb NOT NULL,
  PRIMARY KEY(domain,rev)
);
CREATE TABLE IF NOT EXISTS editorial.topic (
  domain text NOT NULL, topic text NOT NULL, revision int NOT NULL, body jsonb NOT NULL,
  PRIMARY KEY(domain,topic,revision)
);
CREATE TABLE IF NOT EXISTS editorial.snapshot (
  domain text NOT NULL, origin text NOT NULL, generation bigint NOT NULL,
  digest text NOT NULL, revision text NOT NULL,
  PRIMARY KEY(domain,origin,generation)
);
CREATE TABLE IF NOT EXISTS editorial.material (
  domain text NOT NULL, digest text NOT NULL, body text NOT NULL, PRIMARY KEY(domain,digest)
);
CREATE TABLE IF NOT EXISTS editorial.item (
  domain text NOT NULL, digest text NOT NULL, topic text, topic_rev int, grade int NOT NULL,
  subject text NOT NULL, material text, body jsonb NOT NULL, PRIMARY KEY(domain,digest),
  FOREIGN KEY(domain,material) REFERENCES editorial.material(domain,digest)
);
CREATE INDEX IF NOT EXISTS topic_pool ON editorial.item(domain,topic,topic_rev);
CREATE TABLE IF NOT EXISTS editorial.position (
  domain text NOT NULL, origin text NOT NULL, generation bigint NOT NULL, locator text NOT NULL,
  item text NOT NULL, purpose text NOT NULL, stage text NOT NULL CHECK(stage IN ('draft','reviewed','licensed','reference')),
  rights jsonb, PRIMARY KEY(domain,origin,generation,locator,purpose),
  FOREIGN KEY(domain,origin,generation) REFERENCES editorial.snapshot(domain,origin,generation),
  FOREIGN KEY(domain,item) REFERENCES editorial.item(domain,digest)
);
CREATE TABLE IF NOT EXISTS editorial.need (
  domain text NOT NULL, key text NOT NULL, payload jsonb NOT NULL, PRIMARY KEY(domain,key)
);

-- H: single writer. Never share the family usage table or its billing period.
CREATE TABLE IF NOT EXISTS editorial.author_policy (
  mode text PRIMARY KEY CHECK(mode IN ('fixture','ark')), revision int NOT NULL, config jsonb NOT NULL,
  frozen boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS editorial.batch (
  id uuid PRIMARY KEY, domain text NOT NULL, request uuid NOT NULL, preview text NOT NULL,
  spec jsonb NOT NULL, created bigint NOT NULL, cancelled bigint, stop_reason text,
  UNIQUE(domain,request)
);
CREATE TABLE IF NOT EXISTS editorial.job (
  batch uuid NOT NULL REFERENCES editorial.batch(id), slot int NOT NULL CHECK(slot BETWEEN 1 AND 6),
  need text NOT NULL, ordinal int NOT NULL CHECK(ordinal>0), plan jsonb NOT NULL,
  state text NOT NULL CHECK(state IN ('queued','leased','sent','pending','checked','isolated','cancelled')),
  lease uuid, expires bigint, PRIMARY KEY(batch,slot)
);
CREATE UNIQUE INDEX IF NOT EXISTS active_slot ON editorial.job(need,ordinal)
  WHERE state IN ('queued','leased','sent','pending','checked');
CREATE UNIQUE INDEX IF NOT EXISTS one_worker ON editorial.job(batch)
  WHERE state IN ('leased','sent','pending');
CREATE TABLE IF NOT EXISTS editorial.attempt (
  request uuid PRIMARY KEY, batch uuid NOT NULL, slot int NOT NULL, attempt int NOT NULL,
  mode text NOT NULL, day int NOT NULL, reserved bigint NOT NULL CHECK(reserved>0),
  cost bigint, usage jsonb, receipt text, sent bigint NOT NULL, settled bigint,
  UNIQUE(batch,slot,attempt), UNIQUE(mode,receipt),
  FOREIGN KEY(batch,slot) REFERENCES editorial.job(batch,slot)
);
CREATE INDEX IF NOT EXISTS charge_day ON editorial.attempt(mode,day);
CREATE TABLE IF NOT EXISTS editorial.candidate (
  batch uuid NOT NULL, slot int NOT NULL, revision int NOT NULL, digest text NOT NULL,
  body jsonb, checks jsonb NOT NULL, created bigint NOT NULL,
  PRIMARY KEY(batch,slot,revision), FOREIGN KEY(batch,slot) REFERENCES editorial.job(batch,slot)
);
CREATE TABLE IF NOT EXISTS editorial.job_event (
  seq bigserial PRIMARY KEY, batch uuid NOT NULL REFERENCES editorial.batch(id), slot int, at bigint NOT NULL, code text NOT NULL
);
UPDATE editorial.meta SET version=2 WHERE singleton AND version=1;

-- S4. Every immutable document is addressed by its proof. Heads and incident flags are mutable.
ALTER TABLE editorial.batch ADD COLUMN IF NOT EXISTS editor uuid;
ALTER TABLE editorial.batch ADD COLUMN IF NOT EXISTS skipped jsonb NOT NULL DEFAULT '[]';
CREATE TABLE IF NOT EXISTS editorial.run (
  proof text PRIMARY KEY, batch uuid NOT NULL REFERENCES editorial.batch(id),
  revision int NOT NULL, parent text REFERENCES editorial.run(proof),
  content_hash text NOT NULL, editor uuid NOT NULL, created bigint NOT NULL,
  drafts jsonb NOT NULL, report jsonb NOT NULL, reason text NOT NULL,
  UNIQUE(batch,revision)
);
CREATE TABLE IF NOT EXISTS editorial.edge (
  proof text REFERENCES editorial.run(proof), dependency text, kind text NOT NULL,
  PRIMARY KEY(proof,dependency,kind)
);
CREATE INDEX IF NOT EXISTS by_dependency ON editorial.edge(dependency);
CREATE TABLE IF NOT EXISTS editorial.queue (
  batch uuid PRIMARY KEY REFERENCES editorial.batch(id), proof text UNIQUE NOT NULL REFERENCES editorial.run(proof),
  stage text NOT NULL CHECK(stage IN ('review','blocked','returned','approved','active','frozen','withdrawn')),
  reviewer uuid, note text
);
CREATE TABLE IF NOT EXISTS editorial.blind (
  proof text REFERENCES editorial.run(proof), actor uuid, at bigint NOT NULL, answers jsonb NOT NULL,
  PRIMARY KEY(proof,actor)
);
CREATE TABLE IF NOT EXISTS editorial.decision (
  proof text PRIMARY KEY REFERENCES editorial.run(proof), actor uuid NOT NULL,
  at bigint NOT NULL, accepted boolean NOT NULL, checks jsonb NOT NULL, note text NOT NULL
);
CREATE TABLE IF NOT EXISTS editorial.command (
  domain text, request uuid, actor uuid NOT NULL, action text NOT NULL, at bigint NOT NULL,
  input_hash text NOT NULL, output jsonb NOT NULL, PRIMARY KEY(domain,request)
);
CREATE TABLE IF NOT EXISTS editorial.pointer (
  domain text PRIMARY KEY, generation int NOT NULL, digest text NOT NULL
);
CREATE TABLE IF NOT EXISTS editorial.fragment (
  domain text, proof text REFERENCES editorial.run(proof), digest text NOT NULL,
  payload jsonb NOT NULL, PRIMARY KEY(domain,proof)
);
CREATE TABLE IF NOT EXISTS editorial.manifest (
  domain text, generation int, digest text NOT NULL, listing jsonb NOT NULL, at bigint NOT NULL,
  PRIMARY KEY(domain,generation)
);
CREATE TABLE IF NOT EXISTS editorial.denied (
  domain text, proof text REFERENCES editorial.run(proof), at bigint NOT NULL,
  hidden boolean NOT NULL, reason text NOT NULL, PRIMARY KEY(domain,proof)
);
CREATE TABLE IF NOT EXISTS editorial.outbox (
  event uuid PRIMARY KEY, domain text NOT NULL, generation int NOT NULL, proof text, action text NOT NULL,
  at bigint NOT NULL, details jsonb NOT NULL, applied bigint, impact jsonb, UNIQUE(domain,generation)
);
UPDATE editorial.meta SET version=3 WHERE singleton AND version=2;
