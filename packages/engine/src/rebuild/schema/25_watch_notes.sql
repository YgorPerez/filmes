-- What a watch given in the app says besides its Nota and its day (#1742,
-- map #1740), from the `## Já vistos` lines of people/<slug>.md: "já tinha
-- visto", "só eu", the spoiler mark and "o que achou". One row per Fato
-- (the `vistos:` fato_id of its notas or ja_visto row), only when one of
-- them holds. The day is the Fato's `assistida`. A watch that was a Diário
-- entry (#1744) keeps the entry's id in `entry`, its fato_id the entry's
-- (`diario:`) and its target `diary:<entry>`.

CREATE TABLE watch_notes (
    fato_id    TEXT PRIMARY KEY,
    person     TEXT NOT NULL,
    rewatched  INTEGER NOT NULL CHECK (rewatched IN (0, 1)),  -- já tinha visto
    writeup    TEXT,                                          -- o que achou
    spoiler    INTEGER NOT NULL CHECK (spoiler IN (0, 1)),
    visibility TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
    entry      TEXT                                           -- 2026-11-20-1
);
CREATE INDEX watch_notes_by_person ON watch_notes(person);
CREATE INDEX watch_notes_by_entry ON watch_notes(entry);

-- The Sessões whose watch a Presente marked "só eu" (map #1740), from
-- `hidden_sessions:` in her people/<slug>.md, never in the Sessão's file:
-- her Fatos of that Sessão are private (`private_facts`), and she leaves the
-- others' "com quem" in the Feed.
CREATE TABLE hidden_sessions (
    person  TEXT NOT NULL,
    session TEXT NOT NULL,
    PRIMARY KEY (person, session)
) WITHOUT ROWID;
