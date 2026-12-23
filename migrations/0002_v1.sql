-- Schema v2 (version 1.0): tags on items, calendar events, meeting notes and achievements.
-- The weekly notes canvas is a JSON document in week_pages.body (src/plugins/notes/canvas/model.ts); its
-- images are objects in the bucket MEDIA (key img/<id>).

ALTER TABLE items ADD COLUMN tag_id TEXT;

-- Tags are a tree: a tag with no parent is an umbrella (Personal, Work, Home), the others sit
-- under one (Gym under Personal, Project Alpha under Work). A tag without a colour shows the colour
-- of the nearest tag above it that has one.
CREATE TABLE tags (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  parent_id  TEXT,
  color      TEXT,                      -- a key of the tag palette (src/lib/tags.ts), or NULL
  sort       REAL NOT NULL DEFAULT 0,   -- order among the tags with the same parent
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE events (
  id         TEXT PRIMARY KEY,
  day        TEXT NOT NULL,             -- the (first) day, YYYY-MM-DD
  start_min  INTEGER,                   -- minutes from midnight; NULL: all day
  end_min    INTEGER,
  title      TEXT NOT NULL,
  location   TEXT NOT NULL DEFAULT '',
  tag_id     TEXT,
  repeat     TEXT NOT NULL DEFAULT 'none' CHECK (repeat IN ('none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly')),
  until      TEXT,                      -- last day of a repeating event, or NULL
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX events_day ON events (day);

CREATE TABLE notes (
  id         TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('meeting', 'achievement')),
  day        TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  body       TEXT NOT NULL DEFAULT '',
  tag_id     TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX notes_kind_day ON notes (kind, day);

-- The tags to start with (examples). They can be renamed, moved and deleted.
INSERT INTO tags (id, name, parent_id, color, sort, created_at, updated_at) VALUES
  ('tag-personal', 'Personal', NULL, 'green', 1, '2026-11-18T00:00:00.000Z', '2026-11-18T00:00:00.000Z'),
  ('tag-gym', 'Gym', 'tag-personal', NULL, 1, '2026-11-18T00:00:00.000Z', '2026-11-18T00:00:00.000Z'),
  ('tag-walk', 'Walk', 'tag-personal', NULL, 2, '2026-11-18T00:00:00.000Z', '2026-11-18T00:00:00.000Z'),
  ('tag-work', 'Work', NULL, 'violet', 2, '2026-11-18T00:00:00.000Z', '2026-11-18T00:00:00.000Z'),
  ('tag-alpha', 'Project Alpha', 'tag-work', NULL, 1, '2026-11-18T00:00:00.000Z', '2026-11-18T00:00:00.000Z'),
  ('tag-home', 'Home', NULL, 'blue', 3, '2026-11-18T00:00:00.000Z', '2026-11-18T00:00:00.000Z'),
  ('tag-errands', 'Errands', 'tag-home', NULL, 1, '2026-11-18T00:00:00.000Z', '2026-11-18T00:00:00.000Z');
