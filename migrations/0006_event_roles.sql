-- Version 1.24: how the person takes part in an event (Hosting, Active, Passive, Ignore), and
-- the last day of an all-day event that lasts several days.
ALTER TABLE events ADD COLUMN role TEXT;
ALTER TABLE events ADD COLUMN end_day TEXT;
