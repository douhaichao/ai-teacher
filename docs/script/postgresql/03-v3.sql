-- Existing logins, students and native roles are unchanged.
CREATE TABLE parent_emails (
  actor uuid PRIMARY KEY REFERENCES accounts(id),
  address text UNIQUE NOT NULL CHECK(address=lower(address) AND length(address) BETWEEN 5 AND 254),
  verified_at bigint NOT NULL
);
UPDATE pilot_version SET version=3;
