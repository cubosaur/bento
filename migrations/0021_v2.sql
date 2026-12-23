-- Bento 2.0. Two settings have another value for who had Bento before than on a new one: the
-- sidebar stays pinned open (a new Bento hides it), and every update comes at once (a new Bento
-- gets the weekly release). Both are settings like the others (src/lib/prefs.ts): what the person
-- picks later counts. A Bento without any task is a new one.
INSERT INTO meta (key, value)
SELECT 'prefs', '{}'
WHERE EXISTS (SELECT 1 FROM items) AND NOT EXISTS (SELECT 1 FROM meta WHERE key = 'prefs');

UPDATE meta
SET value = json_insert(value, '$."sidebar.pin"', json('{"v":true,"n":1}'), '$."updates.now"', json('{"v":true,"n":1}'))
WHERE key = 'prefs' AND json_valid(value) AND EXISTS (SELECT 1 FROM items);
