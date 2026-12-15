-- Five pools become three: inbox + grill → now, hot → later, cold + freezer → someday.
-- Now is a hand ranking: grill keeps its order; former inbox tasks have none, so they sort after it.
-- Same column swap as 0003/0004: SQLite cannot edit a CHECK in place, and rebuilding nodes would cascade-delete its children.
ALTER TABLE nodes ADD COLUMN pool_next TEXT NOT NULL DEFAULT 'now' CHECK(pool_next IN ('now','later','someday'));
UPDATE nodes SET pool_next = CASE pool WHEN 'inbox' THEN 'now' WHEN 'grill' THEN 'now' WHEN 'hot' THEN 'later' ELSE 'someday' END;
UPDATE nodes SET sort_order = NULL WHERE pool <> 'grill';
DROP INDEX IF EXISTS idx_nodes_pool;
ALTER TABLE nodes DROP COLUMN pool;
ALTER TABLE nodes RENAME COLUMN pool_next TO pool;
CREATE INDEX IF NOT EXISTS idx_nodes_pool ON nodes(pool);
