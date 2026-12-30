CREATE TABLE IF NOT EXISTS classroom_assists (
    space uuid,student uuid,task uuid,idx integer,repeat boolean,due bigint,created bigint NOT NULL,
    PRIMARY KEY(space,student,task,idx,repeat),FOREIGN KEY(space,student) REFERENCES members(space,actor));
