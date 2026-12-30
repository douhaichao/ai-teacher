CREATE TABLE IF NOT EXISTS dt_ops_reason_quota_v1 (
  revision INT UNSIGNED NOT NULL PRIMARY KEY,
  mode VARCHAR(12) CHARACTER SET ascii NOT NULL,
  daily_fen SMALLINT UNSIGNED NULL,
  cycle_fen SMALLINT UNSIGNED NULL,
  saved_ms BIGINT UNSIGNED NOT NULL,
  CHECK (revision > 0),
  CHECK ((mode IN ('family','paused') AND daily_fen IS NULL AND cycle_fen IS NULL)
      OR (mode='limited' AND daily_fen IS NOT NULL AND cycle_fen IS NOT NULL
          AND daily_fen > 0 AND daily_fen <= cycle_fen AND cycle_fen <= 400))
) ENGINE=InnoDB COMMENT='DeepTutor.Ops.ReasonQuota.v1';
