-- The journal (the plugin src/plugins/journal): a free text for each day. A day without a text
-- has no row. The lock of the journal (its PIN as a salted hash, the open doors, the devices that
-- open it by fingerprint) is one value in meta, key 'journal' (worker/index.ts).
CREATE TABLE journal (
  day TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
