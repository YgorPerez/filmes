-- As Listas (#595, mapa #459), dos documentos lists/<dona>/<id>.md, para o Feed
-- (#598). Não são Evidência: nada da recomendação lê estas tabelas.
CREATE TABLE film_lists (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    ranked INTEGER NOT NULL,
    visibility TEXT NOT NULL,
    created_on TEXT NOT NULL,
    edited_on TEXT NOT NULL,
    cloned_from TEXT
);
CREATE INDEX film_lists_by_owner ON film_lists(owner);

CREATE TABLE film_list_items (
    list TEXT NOT NULL,
    position INTEGER NOT NULL,
    film TEXT NOT NULL,
    note TEXT,
    PRIMARY KEY (list, position)
);
CREATE INDEX film_list_items_by_film ON film_list_items(film);
