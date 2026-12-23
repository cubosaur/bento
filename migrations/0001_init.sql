-- Schema v1: day-list items and one freeform page per week.
-- Dates are local calendar dates as text (YYYY-MM-DD). A week is keyed by the date of its Monday.

CREATE TABLE items (
  id         TEXT PRIMARY KEY,          -- made by the device that created the item
  day        TEXT NOT NULL,             -- the day the item is written on
  text       TEXT NOT NULL,
  state      TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'dropped')),
  parent_id  TEXT,                      -- one level of sub-items
  sort       REAL NOT NULL DEFAULT 0,   -- order within the day (or within the parent)
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT                       -- deletes are marks, kept for recovery
);
CREATE INDEX items_day ON items (day);

CREATE TABLE week_pages (
  week       TEXT PRIMARY KEY,          -- Monday's date
  body       TEXT NOT NULL DEFAULT '',
  revision   INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

-- Earlier versions of week pages, at most one every 10 minutes per week.
CREATE TABLE page_revisions (
  week     TEXT NOT NULL,
  revision INTEGER NOT NULL,
  body     TEXT NOT NULL,
  saved_at TEXT NOT NULL,
  PRIMARY KEY (week, revision)
);

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
