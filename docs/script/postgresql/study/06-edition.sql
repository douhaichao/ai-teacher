CREATE SCHEMA IF NOT EXISTS edition;
CREATE TABLE IF NOT EXISTS edition.watermark(domain text PRIMARY KEY,generation int,digest text);
CREATE TABLE IF NOT EXISTS edition.applied(event uuid PRIMARY KEY,signature text,impact jsonb);
CREATE TABLE IF NOT EXISTS edition.excluded(domain text,proof text,PRIMARY KEY(domain,proof));
CREATE TABLE IF NOT EXISTS edition.fact(domain text,ref uuid,proof text,incorrect boolean,assisted boolean,
        reward uuid, PRIMARY KEY(domain,ref));
CREATE TABLE IF NOT EXISTS edition.correction(domain text,ref uuid,incorrect boolean,PRIMARY KEY(domain,ref));
