// Append-only definitions for newly provisioned schemas. Never ALTER a previous installation.
const child='space_id CHAR(64) NOT NULL,student CHAR(64) NOT NULL'
const parent='FOREIGN KEY(space_id,student) REFERENCES member(space_id,actor_id)'
const obj='space_id CHAR(64) NOT NULL,file_id CHAR(64) NOT NULL,revision CHAR(64) NOT NULL'
const asset='FOREIGN KEY(space_id,file_id,revision) REFERENCES file_object(space_id,file_id,revision)'
export const extension={
  access_session:`digest CHAR(64) PRIMARY KEY,stamp CHAR(64) NOT NULL,expires BIGINT NOT NULL,
    space_id CHAR(64) NOT NULL,actor_id CHAR(64) NOT NULL,member_rev BIGINT NOT NULL,
    FOREIGN KEY(space_id,actor_id) REFERENCES member(space_id,actor_id)`,
  access_seat:`space_id CHAR(64) NOT NULL,actor_id CHAR(64) NOT NULL,member_rev BIGINT NOT NULL,
    valid_from BIGINT NOT NULL,valid_to BIGINT NOT NULL,held BOOLEAN NOT NULL,
    PRIMARY KEY(space_id,actor_id),FOREIGN KEY(space_id,actor_id) REFERENCES member(space_id,actor_id),
    CHECK(valid_to>valid_from AND member_rev>=1 AND held IN (0,1))`,
  command_receipt:`command_id CHAR(64) PRIMARY KEY,body_hash CHAR(64) NOT NULL,result JSON,
    space_id CHAR(64) NOT NULL,actor_id CHAR(64) NOT NULL,
    FOREIGN KEY(space_id,actor_id) REFERENCES member(space_id,actor_id)`,
  effect_queue:`effect_id CHAR(64) PRIMARY KEY,command_id CHAR(64) NOT NULL,kind VARCHAR(32) NOT NULL,
    payload JSON NOT NULL,state ENUM('queued','sending','done','review') NOT NULL,lease_id CHAR(64),lease_until BIGINT,
    UNIQUE(command_id,kind),INDEX dispatch(state,lease_until),FOREIGN KEY(command_id) REFERENCES command_receipt(command_id)`,
  lesson_task:`${child},task_id CHAR(64) NOT NULL,created BIGINT NOT NULL,completed BIGINT,
    subject VARCHAR(24) NOT NULL,title VARCHAR(180) NOT NULL,question TEXT NOT NULL,solution TEXT NOT NULL,
    lock_version INT NOT NULL DEFAULT 1,PRIMARY KEY(space_id,student,task_id),${parent},
    INDEX by_time(space_id,student,created,task_id)`,
  learning_event:`seq BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,${child},task_id CHAR(64) NOT NULL,
    event_id CHAR(64) NOT NULL,entry JSON NOT NULL,source_text MEDIUMTEXT NOT NULL,created BIGINT NOT NULL,
    result_code VARCHAR(32) GENERATED ALWAYS AS (JSON_UNQUOTE(JSON_EXTRACT(entry,'$.result'))) STORED,
    UNIQUE(space_id,student,event_id),INDEX history(space_id,student,created,seq),
    FOREIGN KEY(space_id,student,task_id) REFERENCES lesson_task(space_id,student,task_id)`,
  balance_guard:`${child},PRIMARY KEY(space_id,student),${parent}`,
  bean_entry:`${child},request_id CHAR(64) NOT NULL,delta BIGINT NOT NULL,created BIGINT NOT NULL,
    PRIMARY KEY(space_id,student,request_id),${parent},CHECK(delta<>0)`,
  model_usage:`${child},request_id CHAR(64) NOT NULL,reserved BIGINT UNSIGNED NOT NULL,cost BIGINT UNSIGNED,
    created BIGINT NOT NULL,PRIMARY KEY(space_id,student,request_id),${parent}`,
  tutor_observation:`${child},observation_id CHAR(64) NOT NULL,started BIGINT NOT NULL,ended BIGINT,minutes INT,
    active_slot TINYINT GENERATED ALWAYS AS (IF(ended IS NULL,1,NULL)) STORED,
    PRIMARY KEY(space_id,student,observation_id),UNIQUE(space_id,student,active_slot),${parent},
    CHECK(minutes IS NULL OR minutes>=0)`,
  bos_daily:`day_number INT PRIMARY KEY,students BIGINT UNSIGNED NOT NULL,completed BIGINT UNSIGNED NOT NULL,
    samples BIGINT UNSIGNED NOT NULL,correct BIGINT UNSIGNED NOT NULL,CHECK(correct<=samples)`,
  file_manifest:`${obj},creator CHAR(64) NOT NULL,purpose VARCHAR(24) NOT NULL,media VARCHAR(80) NOT NULL,
    source_id CHAR(64) NOT NULL,source_version CHAR(64) NOT NULL,original_name VARCHAR(255) NOT NULL,
    page_no INT,prior_revision CHAR(64),fingerprint CHAR(64) NOT NULL,part_size INT UNSIGNED NOT NULL,
    PRIMARY KEY(space_id,file_id,revision),UNIQUE(space_id,source_id,source_version),
    ${asset},FOREIGN KEY(space_id,creator) REFERENCES member(space_id,actor_id)`,
  file_head:`space_id CHAR(64) NOT NULL,file_id CHAR(64) NOT NULL,revision CHAR(64) NOT NULL,
    PRIMARY KEY(space_id,file_id),${asset}`,
  file_part:`${obj},part_no INT UNSIGNED NOT NULL,storage_id CHAR(64) NOT NULL,
    version_tag VARBINARY(1024),byte_size INT UNSIGNED NOT NULL,sha256 CHAR(64) NOT NULL,
    PRIMARY KEY(space_id,file_id,revision,part_no),UNIQUE(storage_id),${asset}`,
  file_repair:`${obj},part_no INT UNSIGNED NOT NULL,old_id CHAR(64) NOT NULL,
    old_version VARBINARY(1024),replacement CHAR(64) NOT NULL,restored BIGINT,
    PRIMARY KEY(space_id,file_id,revision,part_no,old_id),UNIQUE(replacement),${asset}`,
  file_grant:`${obj},actor_id CHAR(64) NOT NULL,member_rev BIGINT NOT NULL,
    PRIMARY KEY(space_id,actor_id,file_id,revision),
    FOREIGN KEY(space_id,actor_id,file_id,revision) REFERENCES file_ref(space_id,actor_id,file_id,revision)`,
  file_incident:`${obj},kind VARCHAR(48) NOT NULL,at_ms BIGINT NOT NULL,
    PRIMARY KEY(space_id,file_id,revision,kind),${asset}`,
  file_event:`seq BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,${obj},action VARCHAR(24) NOT NULL,
    actor_id CHAR(64) NOT NULL,at_ms BIGINT NOT NULL,${asset}`
}
const service={
  member:'SELECT',access_session:'SELECT',access_seat:'SELECT',writer_epoch:'SELECT',
  command_receipt:'SELECT,INSERT,UPDATE',effect_queue:'INSERT',lesson_task:'SELECT,INSERT,UPDATE',
  learning_event:'SELECT,INSERT',bean_entry:'SELECT,INSERT',balance_guard:'SELECT,INSERT,UPDATE',model_usage:'SELECT,INSERT,UPDATE',
  tutor_observation:'SELECT,INSERT,UPDATE',file_object:'SELECT,INSERT,UPDATE',file_ref:'SELECT,INSERT,UPDATE',
  file_manifest:'SELECT,INSERT',file_head:'SELECT,INSERT,UPDATE',file_part:'SELECT,INSERT,UPDATE',
  file_grant:'SELECT,INSERT',file_repair:'SELECT,INSERT,UPDATE',file_incident:'SELECT,INSERT',file_event:'SELECT,INSERT'
}
const scopes={service,worker:{effect_queue:'SELECT,UPDATE',writer_epoch:'SELECT'},report:{bos_daily:'SELECT'},
  projector:{bos_daily:'INSERT,SELECT,UPDATE',learning_event:'SELECT(space_id,student,created,result_code)',lesson_task:'SELECT(completed)',writer_epoch:'SELECT'}}
export function rolePlan(database){
  if(!/^dt_(c1|lab_[a-f0-9]{12})_(local|live)$/.test(database))return []
  return Object.entries(scopes).map(([scope,rights])=>{
    const name=scope.slice(0,3)+'_'+database
    return {scope,name,grants:Object.entries(rights).map(([t,r])=>'GRANT '+r+' ON '+database+'.'+t+' TO '+name)}
  })
}
