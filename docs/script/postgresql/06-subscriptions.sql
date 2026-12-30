-- Only install with the individual monthly subscription service.
DO $$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='orders'::regclass AND conname='orders_sku_check' AND position('solo' in pg_get_constraintdef(oid))=0) THEN
   ALTER TABLE orders DROP CONSTRAINT orders_sku_check;
   ALTER TABLE orders ADD CONSTRAINT orders_sku_check CHECK(sku IN ('legacy','family','extra','school','sample','solo'));
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS solo_policy(
  singleton boolean PRIMARY KEY CHECK(singleton), revision int NOT NULL,
  enabled boolean NOT NULL, cycle int NOT NULL CHECK(cycle BETWEEN 1 AND 400),
  daily int NOT NULL CHECK(daily BETWEEN 1 AND cycle),
  platform int NOT NULL CHECK(platform BETWEEN daily AND 1000000)
);
INSERT INTO solo_policy VALUES(true,1,true,300,30,3000) ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS solo_recent ON usage(created) WHERE purpose LIKE 'solo/%';
CREATE INDEX IF NOT EXISTS solo_cycle ON usage(space,ordered);
CREATE TABLE IF NOT EXISTS solo_turns(
  space uuid,student uuid,grade int,chat uuid NOT NULL,turn uuid NOT NULL,
  submission text NOT NULL,question text NOT NULL,reply text,created bigint NOT NULL,
  PRIMARY KEY(space,student,grade,turn),UNIQUE(space,student,submission),
  FOREIGN KEY(space,student) REFERENCES members
);
ALTER TABLE solo_turns ADD COLUMN IF NOT EXISTS reading_start boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS solo_history ON solo_turns(space,student,grade,chat,created);

-- Personal model usage is separate from the official order ledger.
CREATE TABLE IF NOT EXISTS solo_model_access(
  space uuid, student uuid, revision integer NOT NULL CHECK(revision>0),
  personal boolean NOT NULL DEFAULT false, encrypted text, hint text,
  changed bigint NOT NULL, PRIMARY KEY(space,student),
  FOREIGN KEY(space,student) REFERENCES members,
  CHECK(NOT personal OR encrypted IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS solo_personal_calls(
  space uuid, student uuid, request uuid, revision integer NOT NULL,
  created bigint NOT NULL, finished bigint, tokens jsonb,
  PRIMARY KEY(space,student,request), FOREIGN KEY(space,student) REFERENCES members
);
CREATE INDEX IF NOT EXISTS solo_personal_calls_time ON solo_personal_calls(space,student,created);

-- The login can exist before there is any grade or learning profile.
CREATE TABLE IF NOT EXISTS solo_enrollments (
  space uuid NOT NULL,student uuid NOT NULL,edition text NOT NULL,
  accepted_at bigint NOT NULL,profile_at bigint,ai_at bigint,
  PRIMARY KEY(space,student),FOREIGN KEY(space,student) REFERENCES members(space,actor),
  CHECK (ai_at IS NULL OR profile_at IS NOT NULL)
);

-- The public tariff is editable. Orders keep a separate, immutable quote.
CREATE TABLE IF NOT EXISTS solo_prices(
 singleton boolean PRIMARY KEY CHECK(singleton), revision int NOT NULL CHECK(revision>0),
 trial int NOT NULL CHECK(trial BETWEEN 1 AND 999999), trial_on boolean NOT NULL,
 month int NOT NULL CHECK(month BETWEEN 1 AND 999999), month_on boolean NOT NULL,
 year int NOT NULL CHECK(year BETWEEN 1 AND 999999), year_on boolean NOT NULL,
 trial_percent int NOT NULL CHECK(trial_percent BETWEEN 1 AND 100)
);
INSERT INTO solo_prices VALUES(true,1,10,false,990,true,9900,true,10) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS solo_quotes(
 ordered uuid PRIMARY KEY REFERENCES orders(id), revision int NOT NULL,
 plan text NOT NULL CHECK(plan IN ('trial','month','year')),
 amount int NOT NULL CHECK(amount BETWEEN 1 AND 999999),
 days int NOT NULL CHECK(days=CASE WHEN plan='year' THEN 365 ELSE 30 END),
 percent int NOT NULL CHECK(percent BETWEEN 1 AND 100 AND (plan='trial' OR percent=100))
);

-- Only new paid passes earn a bonus. A receipt can be delivered to one local wallet.
ALTER TABLE solo_quotes ADD COLUMN IF NOT EXISTS bonus int NOT NULL DEFAULT 0 CHECK(bonus>=0);
ALTER TABLE solo_quotes ADD COLUMN IF NOT EXISTS bonus_claim uuid;

-- Gift rights share the period/usage foreign key. The zero-value anchor never enters payment delivery.
CREATE TABLE IF NOT EXISTS solo_gifts(
 ordered uuid PRIMARY KEY REFERENCES periods(ordered),
 request uuid NOT NULL UNIQUE, operator uuid NOT NULL,
 plan text NOT NULL CHECK(plan IN ('month','year','custom')),
 reason text NOT NULL CHECK(reason IN ('support','campaign','gift')),
 created bigint NOT NULL
);

-- Existing grants and payment quotes stay intact. Extend only the gift check.
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='solo_gifts'::regclass
   AND conname='solo_gifts_plan_check' AND position('custom' in pg_get_constraintdef(oid))=0) THEN
   ALTER TABLE solo_gifts DROP CONSTRAINT solo_gifts_plan_check,
     ADD CONSTRAINT solo_gifts_plan_check CHECK(plan IN ('month','year','custom'));
 END IF;
END $$;
