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
