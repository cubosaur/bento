-- Consistency (the plugin src/plugins/consistency): the routines of the person, each done every day,
-- or so many times a week or a month (`times`; 1 for a day). It counts from `first_day` until the
-- day `until`, when it was deleted (null: it is there): the days before keep what was done then.
CREATE TABLE routines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cadence TEXT NOT NULL,
  times INTEGER NOT NULL DEFAULT 1,
  tag_id TEXT,
  sort REAL NOT NULL DEFAULT 0,
  first_day TEXT NOT NULL,
  until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- What was done: a routine on a day is done (1) or has a rest day (2). Nothing: no row.
-- The share of a day that counts for the streak is in meta, key 'consistency' (worker/index.ts).
CREATE TABLE routine_marks (
  routine_id TEXT NOT NULL,
  day TEXT NOT NULL,
  state INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (routine_id, day)
);
