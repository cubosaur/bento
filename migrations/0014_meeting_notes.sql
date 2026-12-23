-- Meeting notes are only what the person writes.

-- A note made from a meeting of the calendar ("Add meeting notes"): the id of that event (an own
-- event: its id; an event of a Google calendar: its id there) and the minute of the day it
-- starts. With the day of the note they say which meeting, also for one that repeats.
ALTER TABLE notes ADD COLUMN event_id TEXT;
ALTER TABLE notes ADD COLUMN start_min INTEGER;

-- What a model wrote goes into the notes of the person, once: its summary
-- as the first point, then its points, then the points the person wrote. (Notes from before 1.43
-- have decisions, tasks with an owner and a day, and open questions: all of them are points.)
-- The column `ai` and the table `transcripts` stay as they are: nothing reads them any more.
UPDATE notes SET
  body = trim(
       coalesce(nullif(trim(replace(json_extract(ai, '$.summary'), char(10), ' ')), '') || char(10), '')
    || coalesce((SELECT group_concat(trim(replace(d.value, char(10), ' ')), char(10)) FROM json_each(notes.ai, '$.decisions') d WHERE trim(d.value) <> '') || char(10), '')
    || coalesce((SELECT group_concat(
            CASE WHEN lower(coalesce(json_extract(t.value, '$.owner'), '')) IN ('', 'me', 'i', 'myself') THEN '' ELSE json_extract(t.value, '$.owner') || ': ' END
         || trim(replace(json_extract(t.value, '$.text'), char(10), ' '))
         || CASE WHEN coalesce(json_extract(t.value, '$.due'), '') = '' THEN '' ELSE ' (' || json_extract(t.value, '$.due') || ')' END,
          char(10)) FROM json_each(notes.ai, '$.todos') t WHERE trim(coalesce(json_extract(t.value, '$.text'), '')) <> '') || char(10), '')
    || coalesce((SELECT group_concat('Open: ' || trim(replace(q.value, char(10), ' ')), char(10)) FROM json_each(notes.ai, '$.questions') q WHERE trim(q.value) <> '') || char(10), '')
    || body,
    char(10)),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE kind = 'meeting' AND ai IS NOT NULL AND json_valid(ai);

-- (Not used any more.)
DELETE FROM meta WHERE key = 'people';
