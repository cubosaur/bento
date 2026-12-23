-- The points of the meeting notes so far, as the field keeps them now:
--  no empty point, no bullet that
-- was typed, a capital at the start of each point and a full stop at its end. The rules are those
-- of `polish` in src/plugins/meetings/BulletField.tsx, as they were then. (The capitals here
-- are those of the Latin and the Greek letters: a point that starts with another small letter
-- keeps it, and gets its capital when its note is written in again.)

-- Each point of each meeting note, put right, with its place in the note.
CREATE TABLE tidy_lines AS
WITH RECURSIVE
  split(id, n, line, rest) AS (
    SELECT id, 0, '', replace(body, char(13), '') || char(10) FROM notes WHERE kind = 'meeting' AND deleted_at IS NULL
    UNION ALL
    SELECT id, n + 1, substr(rest, 1, instr(rest, char(10)) - 1), substr(rest, instr(rest, char(10)) + 1) FROM split WHERE rest <> ''
  ),
  trimmed AS (
    SELECT id, n, trim(line, ' ' || char(9) || char(160)) AS l FROM split WHERE n > 0
  ),
  -- A bullet that was typed ("- ", before 1.43) is no part of the point.
  unbulleted AS (
    SELECT id, n,
      CASE WHEN substr(l, 1, 1) IN ('-', '*', '•', '·', '–') AND (length(l) = 1 OR substr(l, 2, 1) IN (' ', char(9), char(160)))
        THEN trim(substr(l, 2), ' ' || char(9) || char(160)) ELSE l END AS l
    FROM trimmed
  ),
  -- The first word, the last word, and the point without the quotes and brackets that close it.
  worded AS (
    SELECT id, n, l,
      substr(l, 1, instr(l || ' ', ' ') - 1) AS first,
      substr(l, length(rtrim(l, replace(l, ' ', ''))) + 1) AS last,
      rtrim(l, '"''”’»)]') AS bare
    FROM unbulleted WHERE l <> ''
  ),
  -- The first letter as a capital: upper() knows only a to z without ICU, so the Greek letters
  -- (with their accents) and those of Latin-1 (à to þ) are written out.
  cased AS (
    SELECT id, n, l, first, last, bare,
      CASE
        WHEN unicode(l) BETWEEN 945 AND 969 AND unicode(l) <> 962 THEN char(unicode(l) - 32)
        WHEN unicode(l) = 940 THEN char(902)
        WHEN unicode(l) BETWEEN 941 AND 943 THEN char(unicode(l) - 37)
        WHEN unicode(l) = 972 THEN char(908)
        WHEN unicode(l) BETWEEN 973 AND 974 THEN char(unicode(l) - 63)
        WHEN unicode(l) BETWEEN 224 AND 254 AND unicode(l) <> 247 THEN char(unicode(l) - 32)
        ELSE upper(substr(l, 1, 1))
      END AS up
    FROM worded
  ),
  -- A capital, unless the first word has a capital inside ("iPhone") or is a link or an address.
  capital AS (
    SELECT id, n, last, bare,
      CASE WHEN up <> substr(l, 1, 1) AND substr(first, 2) = lower(substr(first, 2))
             AND instr(first, '://') = 0 AND instr(first, '@') = 0 AND substr(first, 1, 4) <> 'www.'
        THEN up || substr(l, 2) ELSE l END AS l
    FROM cased
  ),
  -- A full stop, unless the point ends in a sign, an emoji (from U+2190 on) or a link.
  stopped AS (
    SELECT id, n,
      CASE WHEN bare <> '' AND instr('.!?…:;,', substr(bare, -1)) = 0 AND unicode(substr(bare, -1)) < 8592 AND instr(last, '://') = 0
        THEN l || '.' ELSE l END AS l
    FROM capital
  )
SELECT id, row_number() OVER (PARTITION BY id ORDER BY n) AS k, l FROM stopped;

CREATE INDEX tidy_lines_at ON tidy_lines (id, k);

-- The points of each note joined again, in their order.
CREATE TABLE tidy_notes AS
WITH RECURSIVE
  joined(id, k, body) AS (
    SELECT id, k, l FROM tidy_lines WHERE k = 1
    UNION ALL
    SELECT j.id, t.k, j.body || char(10) || t.l FROM joined j JOIN tidy_lines t ON t.id = j.id AND t.k = j.k + 1
  )
SELECT id, body FROM joined j WHERE NOT EXISTS (SELECT 1 FROM tidy_lines t WHERE t.id = j.id AND t.k = j.k + 1);

-- Only a note that changes is written (a note with no point left is empty).
UPDATE notes SET
  body = coalesce((SELECT t.body FROM tidy_notes t WHERE t.id = notes.id), ''),
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE kind = 'meeting' AND deleted_at IS NULL AND body <> coalesce((SELECT t.body FROM tidy_notes t WHERE t.id = notes.id), '');

DROP TABLE tidy_notes;
DROP TABLE tidy_lines;
