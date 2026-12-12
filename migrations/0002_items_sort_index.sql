-- The News list pages through Articles newest first by this exact expression (see GET /api/items).
CREATE INDEX IF NOT EXISTS idx_items_sort ON items (COALESCE(published, fetched_at) DESC, id DESC);
