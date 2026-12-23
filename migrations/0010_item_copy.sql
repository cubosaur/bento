-- Version 1.67: a task that Bento made as a copy of another one, to hold a sub-task that was
-- moved to another day (1.66): the id of the task it copies. NULL: a task of its own. A copy
-- goes away when its last sub-task leaves it.
ALTER TABLE items ADD COLUMN copy_of TEXT;
