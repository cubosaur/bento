-- Consistency: a routine that is measured (worker/index.ts: consistency). `measure`: null (a tick),
-- 'count' (a whole number: push-ups) or 'km' (one decimal: running). `value`: what was entered for
-- a day that is done; a day without one is only ticked.
ALTER TABLE routines ADD COLUMN measure TEXT;
ALTER TABLE routine_marks ADD COLUMN value REAL;
