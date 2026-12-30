CREATE TABLE IF NOT EXISTS dtl_v1_release (
  release_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  format_version INT UNSIGNED NOT NULL,
  summary JSON NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (release_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='DeepTutor.Library.v1';

CREATE TABLE IF NOT EXISTS dtl_v1_material (
  release_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_no INT UNSIGNED NOT NULL,
  item_id VARCHAR(50) NOT NULL,
  category VARCHAR(16) NOT NULL,
  grade_label VARCHAR(40) NOT NULL,
  subject_name VARCHAR(60) NOT NULL,
  title VARCHAR(512) NOT NULL,
  pdf_key VARCHAR(255) NOT NULL,
  text_key VARCHAR(255),
  metadata JSON NOT NULL,
  PRIMARY KEY (release_id,item_no),
  UNIQUE KEY unique_item (release_id,item_id),
  KEY find_material (release_id,category,grade_label,subject_name),
  FOREIGN KEY (release_id) REFERENCES dtl_v1_release(release_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='DeepTutor.Library.v1';

CREATE TABLE IF NOT EXISTS dtl_v1_pack (
  release_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pack_no INT UNSIGNED NOT NULL,
  pack_id VARCHAR(40) NOT NULL,
  grade_no TINYINT UNSIGNED NOT NULL,
  subject_name VARCHAR(16) NOT NULL,
  title VARCHAR(160) NOT NULL,
  passage TEXT,
  PRIMARY KEY (release_id,pack_no),
  UNIQUE KEY unique_pack (release_id,pack_id),
  KEY find_pack (release_id,grade_no,subject_name),
  FOREIGN KEY (release_id) REFERENCES dtl_v1_release(release_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='DeepTutor.Library.v1';

CREATE TABLE IF NOT EXISTS dtl_v1_question (
  release_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  pack_no INT UNSIGNED NOT NULL,
  question_no INT UNSIGNED NOT NULL,
  is_retest TINYINT UNSIGNED NOT NULL,
  skill VARCHAR(120) NOT NULL,
  prompt TEXT NOT NULL,
  choices JSON,
  answer_rule JSON NOT NULL,
  explanation TEXT NOT NULL,
  PRIMARY KEY (release_id,pack_no,question_no,is_retest),
  KEY find_skill (release_id,skill,is_retest),
  FOREIGN KEY (release_id,pack_no) REFERENCES dtl_v1_pack(release_id,pack_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='DeepTutor.Library.v1';
