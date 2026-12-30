-- Only the official individual learning service installs these tables.
CREATE TABLE IF NOT EXISTS learner_preferences (
 space uuid, student uuid, edition text NOT NULL REFERENCES learning_legal_editions,
 age_band text NOT NULL CHECK(age_band IN ('adult','under14','teen','closed')),
 guardian_verifier text, province text NOT NULL DEFAULT '', school text NOT NULL DEFAULT '',
 ai boolean NOT NULL, photo boolean NOT NULL, revision integer NOT NULL DEFAULT 1,
 updated bigint NOT NULL, PRIMARY KEY(space,student), FOREIGN KEY(space,student) REFERENCES family_agents,
 CHECK(NOT photo OR ai), CHECK((age_band IN ('adult','closed'))=(guardian_verifier IS NULL))
);
-- Age information is optional for a new profile.
ALTER TABLE learner_preferences ALTER COLUMN age_band DROP NOT NULL;
CREATE TABLE IF NOT EXISTS learner_permissions (
 space uuid,student uuid,revision integer,edition text NOT NULL REFERENCES learning_legal_editions,
 event text NOT NULL,ai boolean NOT NULL,photo boolean NOT NULL,school boolean NOT NULL,
 at_ms bigint NOT NULL,PRIMARY KEY(space,student,revision),
 FOREIGN KEY(space,student) REFERENCES learner_preferences
);
CREATE TABLE IF NOT EXISTS learner_cases (
 id uuid PRIMARY KEY, space uuid,student uuid,kind text NOT NULL
 CHECK(kind IN ('copy','correct','delete','withdraw','appeal','restrict','close','guardian')),
 status text NOT NULL CHECK(status IN ('open','handling','cancelled','resolved','declined','verified','closed')),
 created bigint NOT NULL,updated bigint NOT NULL, operator_id text, note text NOT NULL DEFAULT '',
 FOREIGN KEY(space,student) REFERENCES family_agents
);
CREATE UNIQUE INDEX IF NOT EXISTS learner_pending ON learner_cases(space,student,kind)
 WHERE status IN ('open','handling','verified');
CREATE INDEX IF NOT EXISTS learner_inbox ON learner_cases(status,updated);
CREATE TABLE IF NOT EXISTS learner_case_events (
 id uuid PRIMARY KEY, ticket uuid NOT NULL REFERENCES learner_cases, status text NOT NULL,
 at_ms bigint NOT NULL, operator_id text
);
