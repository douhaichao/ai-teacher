-- An invitation to open practice, never a photo, prompt, answer or model job.
CREATE TABLE IF NOT EXISTS learner_schedule (
 space uuid, student uuid, edition text NOT NULL, enabled boolean NOT NULL, personal boolean NOT NULL,
 settings jsonb NOT NULL, version int NOT NULL, updated bigint NOT NULL, next_check bigint,
 PRIMARY KEY(space,student),FOREIGN KEY(space,student) REFERENCES learner_preferences,
 CHECK(enabled OR NOT personal)
);
CREATE INDEX IF NOT EXISTS learner_schedule_tick ON learner_schedule(next_check) WHERE enabled;
CREATE TABLE IF NOT EXISTS learner_notices (
 space uuid, student uuid, local_date date, delivered bigint NOT NULL,
 revision int NOT NULL, shown bigint, opened bigint, sheet uuid, dismissed boolean NOT NULL DEFAULT false,
 PRIMARY KEY(space,student,local_date),
 FOREIGN KEY(space,student) REFERENCES learner_schedule ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS learner_notices_time ON learner_notices(delivered);
CREATE TABLE IF NOT EXISTS learner_notice_calls (
 request uuid PRIMARY KEY, space uuid, student uuid, local_date date, personal boolean NOT NULL, created bigint NOT NULL,
 FOREIGN KEY(space,student,local_date) REFERENCES learner_notices ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS learner_schedule_events (
 space uuid,student uuid,version int,enabled boolean NOT NULL,personal boolean NOT NULL,
 edition text NOT NULL,at_ms bigint NOT NULL,action text NOT NULL,
 PRIMARY KEY(space,student,version),FOREIGN KEY(space,student) REFERENCES learner_preferences
);
