-- 1.69: the weekly notes are cards (src/plugins/notes/weekNotes.ts) instead of a canvas. The page turns
-- the canvas of a week into cards when it reads it, and saves cards from then on. The canvas of
-- each week as it was is kept here for good (nothing written on the canvas is
-- deleted). Nothing writes this column again.
ALTER TABLE week_pages ADD COLUMN canvas TEXT;
UPDATE week_pages SET canvas = body WHERE body <> '';
