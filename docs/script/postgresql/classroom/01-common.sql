CREATE TABLE IF NOT EXISTS classroom_prefs (
    space uuid,student uuid,cloud boolean NOT NULL DEFAULT false,voices jsonb NOT NULL DEFAULT '{}',
    PRIMARY KEY(space,student), FOREIGN KEY(space,student) REFERENCES members(space,actor));
CREATE TABLE IF NOT EXISTS classroom_threads (
    space uuid,student uuid,thread uuid,subject text NOT NULL,title text NOT NULL,updated bigint NOT NULL,version integer NOT NULL DEFAULT 1,
    PRIMARY KEY(space,student,thread), FOREIGN KEY(space,student) REFERENCES members(space,actor));
CREATE TABLE IF NOT EXISTS classroom_turns (
    space uuid,student uuid,request uuid,thread uuid,seq bigserial,fingerprint text NOT NULL,
    question text NOT NULL,reply text NOT NULL DEFAULT '',status text NOT NULL,created bigint NOT NULL,
    PRIMARY KEY(space,student,request), FOREIGN KEY(space,student,thread) REFERENCES classroom_threads(space,student,thread) ON DELETE CASCADE);
ALTER TABLE classroom_turns ADD COLUMN IF NOT EXISTS saved boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS classroom_history ON classroom_turns(space,student,thread,seq);
