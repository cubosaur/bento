-- Bento schema v9 (version 1.55): a tag is a name and a colour. The shapes of the categories
-- (0004, version 1.8) are gone, from the app and from the server.

ALTER TABLE tags DROP COLUMN shape;
