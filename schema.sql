CREATE TABLE IF NOT EXISTS items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  url         TEXT NOT NULL UNIQUE,
  title       TEXT NOT NULL,
  source      TEXT NOT NULL,
  published   TEXT,              -- ISO date from the feed
  fetched_at  TEXT NOT NULL,     -- ISO date we stored it
  raw         TEXT,              -- feed description (trimmed)
  summary     TEXT,              -- AI summary (null until summarized)
  severity    TEXT,              -- the Topic's label: critical..info, or must-read | good-to-know | skip
  tags        TEXT,              -- comma separated
  watch_hit   TEXT,              -- matched Watch entry names, comma separated
  topic_id    INTEGER,           -- the Topic this Article belongs to
  title_key   TEXT,              -- normalized title, for merging the same story from two Sources
  also_in     TEXT               -- other Sources that reported it, comma separated
);
CREATE INDEX IF NOT EXISTS idx_items_fetched ON items(fetched_at DESC);

CREATE TABLE IF NOT EXISTS digests (
  day        TEXT PRIMARY KEY,   -- YYYY-MM-DD (local day)
  body       TEXT NOT NULL,      -- '' for Briefs with sections; the whole Brief for older ones
  item_count INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  status     TEXT                -- e.g. "1 source failed: BleepingComputer"; null when all went well
);

CREATE TABLE IF NOT EXISTS watch_entries (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name     TEXT NOT NULL,        -- shown on chips; this is what items.watch_hit stores
  aliases  TEXT NOT NULL,        -- comma separated match phrases (whole word, case-insensitive)
  position INTEGER NOT NULL,     -- display order
  topic_id INTEGER               -- the Topic whose Watch list this entry belongs to
);

CREATE TABLE IF NOT EXISTS topics (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  slug     TEXT NOT NULL UNIQUE,
  name     TEXT NOT NULL,
  focus    TEXT NOT NULL DEFAULT '',            -- one line: what matters to the owner in this Topic
  scale    TEXT NOT NULL DEFAULT 'importance',  -- 'severity' | 'importance'
  position INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sources (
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

CREATE TABLE IF NOT EXISTS brief_sections (
  day        TEXT NOT NULL,
  topic_id   INTEGER NOT NULL,
  position   INTEGER NOT NULL,
  body       TEXT NOT NULL,
  item_count INTEGER NOT NULL,
  PRIMARY KEY (day, topic_id)
);
