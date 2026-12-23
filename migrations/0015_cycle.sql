-- Health (the plugin src/plugins/cycle): for each day whether it was a period day and whether it
-- had a migraine, nothing else. A day with neither has no row. Its lock (a PIN of its own, as the
-- journal has one) and its settings are one value in meta, key 'cycle' (worker/index.ts).
CREATE TABLE cycle_days (
  day TEXT PRIMARY KEY,
  period INTEGER NOT NULL DEFAULT 0,
  migraine INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
