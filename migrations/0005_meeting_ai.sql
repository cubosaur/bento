-- Meeting notes written by a local model, and the text they come from. (0014: not used any more.)

-- The notes: JSON { summary, decisions, questions, todos, model, at, seconds }.
ALTER TABLE notes ADD COLUMN ai TEXT;

-- The text: a JSON list of { s: "me" | "others", t: seconds from the start, x: text }.
-- In its own table: the list of notes does not carry it.
CREATE TABLE transcripts (
  note_id    TEXT PRIMARY KEY,
  body       TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
