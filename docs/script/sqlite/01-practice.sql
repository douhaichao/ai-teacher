CREATE TABLE IF NOT EXISTS assignments(
 id TEXT PRIMARY KEY, space_id TEXT NOT NULL DEFAULT 'local' CHECK(space_id='local'), learner TEXT NOT NULL,
 grade INTEGER NOT NULL CHECK(grade IN (4,7)), owner TEXT NOT NULL, title TEXT NOT NULL, mode TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'assigned', version INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS items(
 id TEXT PRIMARY KEY, prompt TEXT NOT NULL, concept TEXT NOT NULL, hint TEXT NOT NULL, source TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rubrics(
 item TEXT PRIMARY KEY REFERENCES items(id), rule TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS revisions(
 original TEXT NOT NULL REFERENCES items(id), owner TEXT NOT NULL, replacement TEXT NOT NULL REFERENCES items(id),
 reason TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(original,owner));
CREATE TABLE IF NOT EXISTS slots(
 id TEXT PRIMARY KEY, assignment TEXT NOT NULL REFERENCES assignments(id), position INTEGER NOT NULL,
 item TEXT NOT NULL REFERENCES items(id), status TEXT NOT NULL DEFAULT 'todo', current_attempt TEXT,
 helped INTEGER NOT NULL DEFAULT 0, UNIQUE(assignment,position));
CREATE TABLE IF NOT EXISTS attempts(
 id TEXT PRIMARY KEY, slot TEXT NOT NULL REFERENCES slots(id), answer TEXT NOT NULL,
 certainty TEXT NOT NULL, helped INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attempts_by_slot ON attempts(slot);
CREATE TABLE IF NOT EXISTS decisions(
 seq INTEGER PRIMARY KEY, attempt TEXT NOT NULL REFERENCES attempts(id), actor TEXT NOT NULL,
 result TEXT NOT NULL, feedback TEXT NOT NULL, evidence TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS decisions_by_attempt ON decisions(attempt);
CREATE TABLE IF NOT EXISTS events(
 seq INTEGER PRIMARY KEY, assignment TEXT NOT NULL REFERENCES assignments(id), version INTEGER NOT NULL,
 kind TEXT NOT NULL, ref TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS payments(
 assignment TEXT PRIMARY KEY REFERENCES assignments(id), space_id TEXT NOT NULL DEFAULT 'local',
 learner TEXT NOT NULL, grade INTEGER NOT NULL, pet TEXT NOT NULL, receipt TEXT NOT NULL UNIQUE,
 amount INTEGER NOT NULL CHECK(amount=20), created INTEGER NOT NULL, delivered INTEGER,
 UNIQUE(space_id,learner,assignment));
CREATE TABLE IF NOT EXISTS requests(
 actor TEXT NOT NULL, key TEXT NOT NULL, signature TEXT NOT NULL, response TEXT NOT NULL, PRIMARY KEY(actor,key));
CREATE TABLE IF NOT EXISTS legacy(
 learner TEXT NOT NULL, task TEXT NOT NULL, state TEXT NOT NULL, receipt TEXT NOT NULL, snapshot TEXT NOT NULL,
 PRIMARY KEY(learner,task));
CREATE TABLE IF NOT EXISTS advice(
 attempt TEXT PRIMARY KEY REFERENCES attempts(id), day TEXT NOT NULL, response TEXT);

PRAGMA user_version=1;
