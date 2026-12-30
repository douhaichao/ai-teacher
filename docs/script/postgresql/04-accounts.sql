-- Keep the original workspace binding if a user changes their login name.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS native_login text;
-- Keep the immutable legacy binding when a learner switches to local sign-in.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS managed_password boolean NOT NULL DEFAULT false;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS login_blocked boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS audit_login_by_actor ON audit(actor,created) WHERE action='account.login';
ALTER TABLE members ADD COLUMN IF NOT EXISTS grade_confirmed bigint;

CREATE TABLE IF NOT EXISTS study_preferences (
  space uuid NOT NULL,student uuid NOT NULL,paused boolean NOT NULL,updated bigint NOT NULL,
  PRIMARY KEY(space,student),FOREIGN KEY(space,student) REFERENCES members(space,actor)
);
