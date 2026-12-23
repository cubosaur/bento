-- Fitness (the plugin `fitness`): what Garmin Connect has of the person's watch, read with their
-- own key (worker/index.ts, "fitness"). Garmin keeps the original: this is a copy to draw from.

-- A day in parts, each a small JSON: 'sum' (steps, stress, Body Battery and so on), 'sleep',
-- 'hrv', 'age', 'vo2', 'weight', 'food', 'moving'; and the curves of a day, whose names start
-- with 'c.' ('c.heart', 'c.hrv', 'c.batt', 'c.oxygen'), read only when the day is open.
CREATE TABLE fitness_days (
  day TEXT NOT NULL,
  part TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (day, part)
) WITHOUT ROWID;

-- The activities; the id is the one of Garmin.
CREATE TABLE fitness_activities (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  body TEXT NOT NULL,
  updated_at TEXT NOT NULL
) WITHOUT ROWID;

CREATE INDEX fitness_activities_day ON fitness_activities (day);
