ALTER TABLE classroom_turns ADD COLUMN IF NOT EXISTS lesson jsonb;
ALTER TABLE classroom_threads ADD COLUMN IF NOT EXISTS origin uuid;
CREATE UNIQUE INDEX IF NOT EXISTS classroom_origin ON classroom_threads(space,student,origin) WHERE origin IS NOT NULL;
