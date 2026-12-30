-- One transaction on both empty and existing v1 stores. Do not reprice historical orders.
ALTER TABLE orders ADD COLUMN sku text NOT NULL DEFAULT 'legacy'
  CHECK (sku IN ('legacy','family','extra','school','sample')),
  ADD COLUMN quantity int NOT NULL DEFAULT 2 CHECK (quantity BETWEEN 1 AND 9999),
  ADD COLUMN tariff int NOT NULL DEFAULT 1;
ALTER TABLE members ADD COLUMN preference bigint NOT NULL DEFAULT 0,
  ADD COLUMN joined_order bigserial,
  ADD COLUMN held_since bigint;
ALTER TABLE assignments ADD COLUMN grade_snapshot int;
CREATE TABLE extra_periods (
  space uuid NOT NULL, ordered uuid PRIMARY KEY, starts bigint NOT NULL, cancelled bigint,
  FOREIGN KEY(space,ordered) REFERENCES orders(space,id)
);
CREATE INDEX periods_space ON periods(space,starts);
CREATE INDEX extras_space ON extra_periods(space,starts);
CREATE INDEX order_space ON orders(space,created);
CREATE TABLE family_actions (
  space uuid REFERENCES spaces, request uuid, command text NOT NULL, actor uuid NOT NULL, target uuid NOT NULL,
  PRIMARY KEY(space,request), FOREIGN KEY(space,target) REFERENCES members
);
CREATE TABLE binding_keys (
  id uuid PRIMARY KEY, space uuid NOT NULL, student uuid NOT NULL, digest text UNIQUE NOT NULL,
  expires bigint NOT NULL, consumed bigint, revoked bigint,
  FOREIGN KEY(space,student) REFERENCES members(space,actor)
);
CREATE INDEX binding_student ON binding_keys(space,student);
UPDATE pilot_version SET version=2;
-- Only locally migrated identities are associated with an existing DeepTutor account.
-- Never infer this association when accepting a public registration.
ALTER TABLE accounts ADD COLUMN native_id text UNIQUE, ADD COLUMN native_admin boolean NOT NULL DEFAULT false;
ALTER TABLE sessions ADD COLUMN native_digest text;
