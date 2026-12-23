-- Version 1.38: the repeats of an event that are left out (a JSON list of days, "YYYY-MM-DD"):
-- one repeat was changed or deleted on its own. NULL: none.
ALTER TABLE events ADD COLUMN skip TEXT;
