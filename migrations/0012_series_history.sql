-- Version 1.76: the rules a repeating task had before its rule was changed on a later task of
-- it, as a JSON list of {upto, anchor, unit, every, weekdays, until}, oldest first. Each one
-- makes the tasks of its days: after first_day (the first) or after the upto of the one before,
-- up to and with its own upto. The rule of the row makes the tasks after its anchor (the task
-- it was set on). NULL: the rule never changed on a later task.
--
-- Until 1.76 a new rule counted from first_day, so it also filled the weeks before the change
-- with tasks of the new rule. A series changed before 1.76 has no history: nothing is made
-- between its first day and its anchor any more (the tasks already there stay).
ALTER TABLE series ADD COLUMN history TEXT;
