-- Version 1.28: where an own event came from. NULL: made in Bento; 'teams': imported from a
-- screenshot of Teams. (An event of a Google calendar is not stored here.)
ALTER TABLE events ADD COLUMN origin TEXT;

-- The meetings imported before 1.28 were added many at once: one import, one minute.
UPDATE events SET origin = 'teams'
WHERE substr(created_at, 1, 16) IN (
  SELECT substr(created_at, 1, 16) FROM events GROUP BY substr(created_at, 1, 16) HAVING COUNT(*) >= 3
);
