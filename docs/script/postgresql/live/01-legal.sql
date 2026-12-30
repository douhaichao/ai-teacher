CREATE TABLE IF NOT EXISTS learning_legal_editions(
  edition text PRIMARY KEY, digest text NOT NULL, content text NOT NULL
);
CREATE TABLE IF NOT EXISTS learning_legal_receipts(
  actor uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  edition text NOT NULL REFERENCES learning_legal_editions,
  channel text NOT NULL CHECK(channel IN ('register','join','createChild')),
  declared_as text NOT NULL CHECK(declared_as IN ('self','guardian')),
  terms boolean NOT NULL CHECK(terms), privacy boolean NOT NULL CHECK(privacy),
  child_data boolean NOT NULL, model_processing boolean NOT NULL, confirmed_at bigint NOT NULL,
  PRIMARY KEY(actor,edition),CHECK(child_data=(declared_as='guardian'))
);
