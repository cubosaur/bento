-- 2.0: changes made without a connection are sent later. When each field of a thing was changed
-- last, and by which device (worker/merge.ts): the later change of a field is kept, whichever
-- arrives first. `times`: { "<field>": [ms, "<device>"] }. Rows older than a year go with the
-- nightly backup.
CREATE TABLE edits (
  kind TEXT NOT NULL,
  id TEXT NOT NULL,
  times TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (kind, id)
) WITHOUT ROWID;
