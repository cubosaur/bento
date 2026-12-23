-- The plugin Canvas (src/plugins/canvas, worker/index.ts "canvas"): open spaces for sketches, notes
-- and pictures, one for each project, and the tray where things wait for a place on one of them.
--
-- A canvas is a row here and a row for each thing on it (canvas_items), so a save sends only what
-- changed. `rev` counts the saves of a canvas, and each thing has the number of the save that
-- changed it last: a page asks for what is newer than the save it knows. A deleted thing stays as
-- `deleted` for a while, so the other pages hear of it.
CREATE TABLE canvases (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  group_id TEXT,
  tag_id TEXT,
  -- Behind the PIN of the plugin (meta, key 'canvas'): only its name comes without it.
  locked INTEGER NOT NULL DEFAULT 0,
  -- What its card draws (JSON, src/plugins/canvas/coverData.ts), and its texts for the search.
  cover TEXT NOT NULL DEFAULT '',
  words TEXT NOT NULL DEFAULT '',
  rev INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  -- The last change of what is on it (its card: newest first); updated_at also of its name or tag.
  changed_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE canvas_items (
  canvas_id TEXT NOT NULL,
  id TEXT NOT NULL,
  -- The thing as JSON (src/plugins/canvas/model.ts).
  body TEXT NOT NULL,
  rev INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (canvas_id, id)
) WITHOUT ROWID;
CREATE INDEX canvas_items_rev ON canvas_items (canvas_id, rev);

CREATE TABLE canvas_groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort REAL NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

-- The tray, one for all canvases and all devices. `body` is JSON: { asset, w, h } of a picture,
-- { text }, or { url, title }. `device`: which device put it there ('share': "Add to Bento Tray" of
-- the Android app).
CREATE TABLE canvas_tray (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  device TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
