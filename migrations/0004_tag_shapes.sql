-- Bento schema v4 (version 1.8): a tag can have a shape on top of its colour.
-- (0009: gone again.)

ALTER TABLE tags ADD COLUMN shape TEXT;
