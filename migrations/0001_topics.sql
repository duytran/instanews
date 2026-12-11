-- Topics: new tables, and the columns the older tables gain.
-- Runs once per database; Wrangler records it in the d1_migrations table.
ALTER TABLE items ADD COLUMN topic_id INTEGER;       -- the Topic this Article belongs to
ALTER TABLE items ADD COLUMN title_key TEXT;         -- normalized title, for merging the same story from two Sources
ALTER TABLE items ADD COLUMN also_in TEXT;           -- other Sources that reported it, comma separated
ALTER TABLE watch_entries ADD COLUMN topic_id INTEGER;  -- the Topic whose Watch list this entry belongs to
ALTER TABLE digests ADD COLUMN status TEXT;          -- e.g. "1 source failed: BleepingComputer"; null when all went well

CREATE TABLE topics (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  slug     TEXT NOT NULL UNIQUE,
  name     TEXT NOT NULL,
  focus    TEXT NOT NULL DEFAULT '',            -- one line: what matters to the owner in this Topic
  scale    TEXT NOT NULL DEFAULT 'importance',  -- 'severity' | 'importance'
  position INTEGER NOT NULL
);

CREATE TABLE sources (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  topic_id      INTEGER NOT NULL,
  name          TEXT NOT NULL,
  url           TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'rss',   -- 'rss' | 'cisa'
  position      INTEGER NOT NULL,
  fail_streak   INTEGER NOT NULL DEFAULT 0,    -- failed mornings in a row
  fail_day      TEXT,                          -- last local day counted in fail_streak
  last_ok       TEXT,
  collected_day TEXT                           -- last local day this Source was collected
);

CREATE TABLE brief_sections (
  day        TEXT NOT NULL,
  topic_id   INTEGER NOT NULL,
  position   INTEGER NOT NULL,
  body       TEXT NOT NULL,
  item_count INTEGER NOT NULL,
  PRIMARY KEY (day, topic_id)
);
