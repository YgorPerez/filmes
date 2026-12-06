-- Entradas do Diário (#592, mapa #459), dos documentos diary/<slug>/<id>.md:
-- a cópia que o Feed e "Amigos que viram" leem. Cada entrada é também um Já
-- visto da autora, com a Fonte "diário": a linha em notas (com Nota) ou em
-- ja_visto (sem), com o fato_id da entrada.

CREATE TABLE diary_entries (
    id         TEXT PRIMARY KEY,                -- 2026-11-20-1
    person     TEXT NOT NULL,                   -- a autora
    film_id    TEXT NOT NULL,
    watched    TEXT,                            -- NULL: não lembra
    rating     INTEGER CHECK (rating BETWEEN 1 AND 10),
    rewatched  INTEGER NOT NULL CHECK (rewatched IN (0, 1)),  -- a Revisão
    writeup    TEXT,                            -- a Resenha; não é Evidência
    spoiler    INTEGER NOT NULL CHECK (spoiler IN (0, 1)),
    visibility TEXT NOT NULL CHECK (visibility IN ('public', 'private')),
    created    TEXT NOT NULL,
    edited     TEXT,
    fato_id    TEXT NOT NULL
);
CREATE INDEX diary_entries_by_person ON diary_entries(person, watched);
CREATE INDEX diary_entries_by_film ON diary_entries(film_id);
