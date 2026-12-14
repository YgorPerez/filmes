-- What a watch given in the app says besides its Nota and its day (#1742,
-- map #1740), from the `## Já vistos` lines of people/<slug>.md: "já tinha
-- visto", "só eu", the spoiler mark and "o que achou". One row per Fato
-- (the `vistos:` fato_id of its notas or ja_visto row), only when one of
-- them holds. The day is the Fato's `assistida`.

CREATE TABLE watch_notes (
    fato_id    TEXT PRIMARY KEY,
    person     TEXT NOT NULL,
    rewatched  INTEGER NOT NULL CHECK (rewatched IN (0, 1)),  -- já tinha visto
    writeup    TEXT,                                          -- o que achou
    spoiler    INTEGER NOT NULL CHECK (spoiler IN (0, 1)),
    visibility TEXT NOT NULL CHECK (visibility IN ('public', 'private'))
);
CREATE INDEX watch_notes_by_person ON watch_notes(person);
