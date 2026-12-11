-- Run once on a database created before Topics, then run `npm run db:init`.
-- A fresh database gets these columns from schema.sql and must NOT run this file.
ALTER TABLE items ADD COLUMN topic_id INTEGER;
ALTER TABLE items ADD COLUMN title_key TEXT;
ALTER TABLE items ADD COLUMN also_in TEXT;
ALTER TABLE watch_entries ADD COLUMN topic_id INTEGER;
ALTER TABLE digests ADD COLUMN status TEXT;
