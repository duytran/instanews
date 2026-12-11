-- The tables as they were before Topics. Safe to run on a database that already has them (IF NOT EXISTS).
CREATE TABLE IF NOT EXISTS items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  url         TEXT NOT NULL UNIQUE,
  title       TEXT NOT NULL,
  source      TEXT NOT NULL,
  published   TEXT,              -- ISO date from the feed
  fetched_at  TEXT NOT NULL,     -- ISO date we stored it
  raw         TEXT,              -- feed description (trimmed)
  summary     TEXT,              -- AI summary (null until summarized)
  severity    TEXT,              -- critical | high | medium | low | info
  tags        TEXT,              -- comma separated
  watch_hit   TEXT               -- matched watch keywords, comma separated
);
CREATE INDEX IF NOT EXISTS idx_items_fetched ON items(fetched_at DESC);

CREATE TABLE IF NOT EXISTS digests (
  day        TEXT PRIMARY KEY,   -- YYYY-MM-DD (local day)
  body       TEXT NOT NULL,      -- AI written morning brief (markdown-ish)
  item_count INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watch_entries (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name     TEXT NOT NULL,        -- shown on chips; this is what items.watch_hit stores
  aliases  TEXT NOT NULL,        -- comma separated match phrases (whole word, case-insensitive)
  position INTEGER NOT NULL      -- display order
);
