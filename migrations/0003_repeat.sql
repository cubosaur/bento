-- Bento schema v3 (version 1.7): tasks that repeat.
--
-- A series is the rule of a repeating task ("Walk, every day"). Its tasks are ordinary rows of
-- items: the first one is the task the rule was set on, the others are made by the Worker when a
-- week is opened (worker/index.ts, materialize), with the id "<series id>-<day>". So each one
-- can be ticked, changed, moved and deleted by itself, and a deleted one does not come back.

CREATE TABLE series (
  id         TEXT PRIMARY KEY,
  text       TEXT NOT NULL,             -- the text and the tag new tasks of the series get
  tag_id     TEXT,
  sort       REAL NOT NULL DEFAULT 0,   -- their place in the day
  first_day  TEXT NOT NULL,             -- the day of the first task: nothing is made on or before it
  anchor     TEXT NOT NULL,             -- the day the rule counts from (every 2 weeks, the day of the month)
  unit       TEXT NOT NULL CHECK (unit IN ('day', 'week', 'month')),
  every      INTEGER NOT NULL DEFAULT 1,
  weekdays   TEXT NOT NULL DEFAULT '',  -- unit week: the days, 0 Monday to 6 Sunday, as "0,2,4"
  until      TEXT,                      -- the last day, or NULL
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT                       -- set: the task no longer repeats
);

ALTER TABLE items ADD COLUMN series_id TEXT;
CREATE INDEX items_series ON items (series_id);
